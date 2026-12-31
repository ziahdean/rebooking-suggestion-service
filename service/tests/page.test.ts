// Runs the list and Confirm against a real Postgres built from the migrations. All data is invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import { localDb } from "../../scripts/local_db.ts";
import { handle } from "../handler.ts";
import { fakeModel, flight, request, settings } from "./helpers.ts";

const row = (id: string, over: Record<string, unknown> = {}) => ({
  booking_id: id,
  party_size: 1,
  lead_passenger_name: "Zelda Quill",
  cancelled_flight_no: "WN3000",
  origin_airport: "DEN",
  destination_airport: "PHX",
  scheduled_departure: "2026-11-16T09:00:00",
  cancellation_time: "2026-11-16T05:00:00",
  fare_class: "Wanna Get Away",
  fare_paid_usd: 212,
  waiver_eligible: true,
  onward_connection_flight_no: null,
  has_checked_bags: false,
  needs_wheelchair_assist: false,
  travels_with_infant: false,
  loyalty_tier: "None",
  hotel_voucher_issued: false,
  earliest_acceptable_departure: "2026-11-18T12:00:00",
  agent_note: null,
  ...over,
});
const FAMILY = [flight("WN1", "18T14:00", 6, 2), flight("WN2", "19T07:00", 3, 3)];

async function setup(bookings: Record<string, unknown>[], flights: any[]) {
  const { db, pg } = await localDb(bookings, flights);
  const model = fakeModel({ option_id: "OPT-1", reason: "Best fit." });
  const s = settings(db, model);
  const call = async (body: unknown) => {
    const res = await handle(request(body), s);
    return { status: res.status, body: (await res.json()) as any };
  };
  const list = async () => (await call({ action: "queue" })).body.bookings as any[];
  const suggest = async (id: string) => {
    await call({ booking_id: id });
    return (await list()).find((b) => b.booking_id === id).suggestion;
  };
  const confirm = (id: string, suggestion_id: number, more: object = {}) =>
    call({ action: "confirm", booking_id: id, suggestion_id, ticks: [], ...more });
  return { pg, model, call, list, suggest, confirm };
}

test("The list shows every waiting booking, newest cancellation first, with the row fields", async () => {
  const t = await setup(
    [
      row("A", { cancellation_time: "2026-11-15T05:00:00" }),
      row("B", { cancellation_time: "2026-11-17T05:00:00" }),
    ],
    [flight("WN1", "18T14:00", 6, 2)],
  );
  const list = await t.list();
  assert.deepEqual(
    list.map((b) => b.booking_id),
    ["B", "A"],
  );
  for (const k of [
    "lead_passenger_name",
    "party_size",
    "origin_airport",
    "destination_airport",
    "earliest_acceptable_departure",
    "waiver_eligible",
  ])
    assert.ok(k in list[0], k);
  assert.equal(list[0].suggestion, null);
});

test("Ready to confirm: Confirm saves the decision and the time, and the booking leaves the list", async () => {
  const t = await setup([row("A")], [flight("WN1", "18T14:00", 6, 2)]);
  const s = await t.suggest("A");
  assert.equal(s.suggestion_status, "ready_to_confirm");
  assert.equal(s.reason, "Best fit.");
  assert.equal((await t.confirm("A", s.suggestion_id, { seconds: 95 })).status, 200);
  assert.equal((await t.list()).length, 0);
  const { rows } = await t.pg.query<any>(
    "select status, open_to_confirm_seconds, confirmed_at from rebooking_suggestions",
  );
  assert.equal(rows[0].status, "confirmed by agent");
  assert.equal(rows[0].open_to_confirm_seconds, 95);
  assert.ok(rows[0].confirmed_at);
  assert.equal((await t.confirm("A", s.suggestion_id)).status, 409);
  assert.equal((await t.call({ booking_id: "A" })).status, 409); // No new suggestion once confirmed.
});

test("Split party: three with the lead on one flight, one on another, and it waits for the party's yes", async () => {
  const t = await setup([row("A", { party_size: 4 })], FAMILY);
  const s = await t.suggest("A");
  assert.equal(s.suggestion_status, "split_party_confirm");
  assert.deepEqual(
    s.option.flights.map((f: any) => [f.flight_no, f.seats_needed]),
    [
      ["WN2", 3],
      ["WN1", 1],
    ],
  );
  assert.match(s.option.flights[0].groups[0].who, /including the lead passenger/);
  assert.equal(s.same_flight_alternative.flights[0].flight_no, "WN1");
  const early = await t.confirm("A", s.suggestion_id);
  assert.equal(early.status, 422);
  assert.equal((await t.list()).length, 1);
  assert.equal((await t.confirm("A", s.suggestion_id, { ticks: ["split_agreed"] })).status, 200);
  assert.equal((await t.list()).length, 0);
});

test("No option found: it says so, and Confirm records the handoff to a lead", async () => {
  const t = await setup(
    [row("A", { party_size: 2 })],
    [flight("WN1", "18T09:00", 6, 2), flight("WN2", "19T09:00", 1, 1)],
  );
  const s = await t.suggest("A");
  assert.equal(s.suggestion_status, "no_option_found");
  assert.equal(s.option, null);
  assert.equal(s.handoff.send_to, "Lead");
  assert.equal(t.model.calls.length, 0);
  assert.equal((await t.confirm("A", s.suggestion_id)).status, 200);
  assert.equal((await t.list()).length, 0);
});

test("Outside the waiver: Confirm needs the passenger's yes to the fare", async () => {
  const t = await setup([row("A", { waiver_eligible: false })], [flight("WN1", "18T14:00", 6, 2)]);
  const s = await t.suggest("A");
  assert.match((await t.confirm("A", s.suggestion_id)).body.error, /fare difference/);
  assert.equal((await t.confirm("A", s.suggestion_id, { ticks: ["fare_agreed"] })).status, 200);
});

test("Three flights: Confirm needs the name of the lead", async () => {
  const one = (no: string, when: string) => flight(no, when, 1, 1);
  const t = await setup(
    [row("A", { party_size: 3 })],
    [one("WN1", "18T13:00"), one("WN2", "18T15:00"), one("WN3", "18T17:00")],
  );
  const s = await t.suggest("A");
  assert.match((await t.confirm("A", s.suggestion_id, { ticks: ["split_agreed"] })).body.error, /lead/);
  assert.equal(
    (await t.confirm("A", s.suggestion_id, { ticks: ["split_agreed"], approved_by: "Test Lead" })).status,
    200,
  );
});

test("Seats run out: the second booking loses its suggestion and gets a new one", async () => {
  const t = await setup(
    [row("A", { party_size: 2 }), row("B", { party_size: 2 })],
    [flight("WN1", "18T14:00", 3, 2), flight("WN2", "19T14:00", 2, 2)],
  );
  const a = await t.suggest("A"),
    b = await t.suggest("B");
  assert.equal(b.option.flights[0].flight_no, "WN1");
  assert.equal((await t.confirm("A", a.suggestion_id)).status, 200);
  assert.equal((await t.list())[0].suggestion, null);
  assert.equal((await t.confirm("B", b.suggestion_id)).status, 409);
  assert.equal((await t.suggest("B")).option.flights[0].flight_no, "WN2");
});

test("Two confirms at once for the last seats: the database lets one through", async () => {
  const { db } = await localDb([row("A"), row("B")], [flight("WN1", "18T14:00", 1, 1)]);
  const s = settings(db, fakeModel({ option_id: "OPT-1", reason: "Only one." }));
  const id: Record<string, number> = {};
  for (const b of ["A", "B"])
    id[b] = ((await (await handle(request({ booking_id: b }), s)).json()) as any).suggestion_id;
  const c = (b: string) =>
    db.confirm({ bookingId: b, suggestionId: id[b], ticks: [], approvedBy: null, seconds: 1 });
  assert.deepEqual((await Promise.all([c("A"), c("B")])).sort(), ["confirmed", "unavailable"]);
});

test("A flight cancelled after the suggestion can no longer be confirmed", async () => {
  const t = await setup([row("A")], [flight("WN1", "18T14:00", 6, 2)]);
  const s = await t.suggest("A");
  await t.pg.query("update open_seat_availability set flight_status = 'cancelled'");
  assert.equal((await t.confirm("A", s.suggestion_id)).status, 409);
  assert.equal((await t.list())[0].suggestion, null);
});

test("An old suggestion cannot be confirmed after a newer one", async () => {
  const t = await setup([row("A")], [flight("WN1", "18T14:00", 6, 2)]);
  const first = await t.suggest("A");
  await t.suggest("A");
  assert.equal((await t.confirm("A", first.suggestion_id)).body.result, "changed");
});

test("The page actions need the secret, and the model never sees the name", async () => {
  const { db } = await localDb(
    [row("A", { agent_note: "Quill is at the gate." })],
    [flight("WN1", "18T14:00", 6, 2)],
  );
  const m = fakeModel({ option_id: "OPT-1", reason: "Best." }),
    s = settings(db, m);
  for (const action of ["queue", "confirm"])
    assert.equal((await handle(request({ action }, "wrong"), s)).status, 401);
  await handle(request({ booking_id: "A" }), s);
  assert.doesNotMatch(JSON.stringify(m.calls), /Zelda|Quill/);
});

test("Only the service role can read the new views or call Confirm", async () => {
  const { pg } = await localDb([row("A")], [flight("WN1", "18T14:00", 6, 2)]);
  for (const role of ["anon", "authenticated"]) {
    for (const v of ["waiting_bookings", "confirmed_seats"]) {
      assert.equal(
        (await pg.query<any>("select has_table_privilege($1, $2, 'select') as ok", [role, `public.${v}`]))
          .rows[0].ok,
        false,
      );
    }
    assert.equal(
      (
        await pg.query<any>(
          "select has_function_privilege($1, 'public.confirm_suggestion(text,bigint,jsonb,text,integer)', 'execute') as ok",
          [role],
        )
      ).rows[0].ok,
      false,
    );
  }
});
