// A real Postgres that runs in memory (PGlite), built from the same migrations as Supabase.
// Used by the tests and the demo only. Nothing here touches the live project.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { redactName, type Db } from "../service/db.ts";

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);

export async function localDb(bookings: object[], flights: object[]) {
  const pg = new PGlite();
  await pg.exec("create role anon; create role authenticated; create role service_role;");
  for (const f of readdirSync(MIGRATIONS)
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    await pg.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
  }
  const load = (table: string, rows: object[]) => {
    const columns = Object.keys(rows[0]).join(",");
    return pg.query(
      `insert into public.${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,
      [JSON.stringify(rows)],
    );
  };
  await load("cancelled_bookings", bookings);
  await load(
    "open_seat_availability",
    flights.map((f) => ({ aircraft_type: "737-800", ...f })),
  );

  // to_jsonb gives the same value formats as the Supabase REST API.
  const rows = async (sql: string, args: unknown[] = []) =>
    (await pg.query<{ r: any }>(`select to_jsonb(t) as r from (${sql}) t`, args)).rows.map((x) => x.r);

  const db: Db = {
    async booking(id) {
      const [row] = await rows("select * from public.cancelled_bookings where booking_id = $1", [id]);
      if (!row) return null;
      const { lead_passenger_name, loyalty_tier: _l, ...b } = row;
      return { ...b, agent_note: redactName(b.agent_note, lead_passenger_name) };
    },
    flights: (o, d) =>
      o && d
        ? rows(
            "select * from public.open_seat_availability where origin_airport = $1 and destination_airport = $2",
            [o, d],
          )
        : rows("select * from public.open_seat_availability"),
    waiting: (id) =>
      rows(
        "select * from public.waiting_bookings where $1::text is null or booking_id = $1 order by cancellation_time desc, booking_id",
        [id ?? null],
      ),
    confirmedSeats: () => rows("select * from public.confirmed_seats"),
    async save(row) {
      const keys = Object.keys(row);
      const r = await pg.query<{ id: number }>(
        `insert into public.rebooking_suggestions (${keys.join(",")}) select ${keys.join(",")} from jsonb_populate_record(null::public.rebooking_suggestions, $1::jsonb) returning id`,
        [JSON.stringify(row)],
      );
      return Number(r.rows[0].id);
    },
    otherOffers: (id) =>
      rows(
        "select booking_id, offered_flights from public.latest_suggestions where booking_id <> $1 and outcome = 'suggested' and status = 'needs agent confirmation'",
        [id],
      ),
    async saveWarnings(id, w) {
      await pg.query("update public.rebooking_suggestions set seat_warnings = $2::jsonb where id = $1", [
        id,
        JSON.stringify(w),
      ]);
    },
    async confirm(c) {
      const r = await pg.query<{ r: any }>(
        "select public.confirm_suggestion($1, $2, $3::jsonb, $4, $5) as r",
        [c.bookingId, c.suggestionId, JSON.stringify(c.ticks), c.approvedBy, c.seconds],
      );
      return r.rows[0].r;
    },
  };
  return { db, pg };
}
