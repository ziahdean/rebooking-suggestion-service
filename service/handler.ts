import type { Db, LatestSuggestion, OfferedFlight } from "./db.ts";
import { usableFlights, WINDOW_END, withoutConfirmed } from "./flights.ts";
import { pickOption, type ModelSettings } from "./model.ts";
import { flagsFor } from "./requests.ts";
import { neededTicks, pageRow, statusOf } from "./page_rows.ts";
import { agentChecklist, draftNotes, fareResult, handoff } from "./result.ts";
import { runnerUp, seatingOptions } from "./seating.ts";
import type { LocalTime, Option, Travellers } from "./types.ts";

export interface Settings {
  serviceSecret: string | undefined;
  /** Fixed "now" for this dataset. Without it, the real time in Denver is used. */
  asOf: string | undefined;
  model: ModelSettings;
  db: Db;
  /** True only for the local demo, so the page can say so. */
  demo?: boolean;
}

const MIN_SECRET = 24;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

async function sameSecret(given: string, expected: string): Promise<boolean> {
  const hash = async (s: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0;
}

function denverNow(): LocalTime {
  return new Date().toLocaleString("sv-SE", { timeZone: "America/Denver" }).replace(" ", "T");
}

function readTravellers(body: Record<string, unknown>, partySize: number): Travellers | null {
  const { adults, children } = body;
  if (adults === undefined && children === undefined) return null;
  const ok = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
  if (!ok(adults) || !ok(children) || adults + children !== partySize) {
    throw new RangeError(
      `adults and children must be whole numbers that add up to the party size (${partySize})`,
    );
  }
  return { adults, children };
}

export function seatWarnings(o: Option, others: LatestSuggestion[]) {
  return o.flights.flatMap((f) => {
    const same = others.flatMap((s) =>
      s.offered_flights
        .filter((x) => x.flight_no === f.flight_no && x.departure_datetime === f.departure_datetime)
        .map((x) => ({ booking_id: s.booking_id, seats: x.seats })),
    );
    if (!same.length) return [];
    const offered = f.seats_needed + same.reduce((n, x) => n + x.seats, 0);
    const over = offered > f.open_seats_total;
    return [
      {
        flight_no: f.flight_no,
        also_offered_to: same.map((x) => x.booking_id),
        seats_offered: offered,
        open_seats_total: f.open_seats_total,
        more_offered_than_open: over,
        message:
          `${same.length} other booking(s) are offered seats on ${f.flight_no}. ${offered} seats offered, ${f.open_seats_total} open.` +
          (over ? " Not everyone will fit." : "") +
          " Check seats before booking.",
      },
    ];
  });
}

const unavailable = "That flight no longer has the seats, or it has changed. A new suggestion is needed.";

/** The waiting list for the agent page, with the current state of every suggestion. */
async function queue(s: Settings): Promise<Response> {
  try {
    const [rows, flights, taken] = await Promise.all([s.db.waiting(), s.db.flights(), s.db.confirmedSeats()]);
    const left = withoutConfirmed(flights, taken);
    const asOf = s.asOf || denverNow();
    return json(200, { demo: s.demo === true, bookings: rows.map((r) => pageRow(r, left, asOf)) });
  } catch (e) {
    console.error((e as Error).message);
    return json(502, { error: "the waiting list could not be read" });
  }
}

/** Records the agent's decision. Nothing is booked here. */
async function confirm(body: Record<string, unknown>, s: Settings): Promise<Response> {
  const { booking_id: id, suggestion_id, ticks, approved_by, seconds } = body;
  if (typeof id !== "string" || !Number.isInteger(suggestion_id) || !Array.isArray(ticks)) {
    return json(400, { error: "send a booking_id, a suggestion_id and ticks" });
  }
  const approvedBy =
    typeof approved_by === "string" && approved_by.trim() ? approved_by.trim().slice(0, 80) : null;
  try {
    const [row] = await s.db.waiting(id);
    if (!row)
      return json(409, {
        result: "already_confirmed",
        error: "This booking is not on the waiting list. It may already be confirmed.",
      });
    const flights = withoutConfirmed(
      await s.db.flights(row.origin_airport, row.destination_airport),
      await s.db.confirmedSeats(),
    );
    const current = pageRow(row, flights, s.asOf || denverNow()).suggestion;
    if (!current) return json(409, { result: "unavailable", error: unavailable });
    if (current.suggestion_id !== suggestion_id)
      return json(409, {
        result: "changed",
        error: "The suggestion has changed. Check the new one before you confirm.",
      });

    const needed = neededTicks(row, current.option);
    const missing = needed.filter((t) => !ticks.includes(t.id));
    if (missing.length)
      return json(422, {
        result: "not_ticked",
        error: `Tick first: ${missing.map((t) => t.text).join(" ")}`,
      });
    if (current.option?.needs_lead_approval && !approvedBy)
      return json(422, { result: "no_lead", error: "Enter the lead who approved this." });

    const result = await s.db.confirm({
      bookingId: id,
      suggestionId: suggestion_id as number,
      ticks: needed,
      approvedBy,
      seconds: typeof seconds === "number" && seconds >= 0 && seconds < 86400 ? Math.round(seconds) : null,
    });
    if (result === "confirmed")
      return json(200, { result, booking_id: id, suggestion_status: current.suggestion_status });
    const why = {
      already_confirmed: "This booking is already confirmed.",
      changed: "The suggestion has changed. Check the new one before you confirm.",
      unavailable,
      not_found: "booking not found",
    }[result];
    return json(409, { result, error: why });
  } catch (e) {
    console.error((e as Error).message);
    return json(502, { error: "The confirmation could not be saved. Nothing was recorded. Try again." });
  }
}

export async function handle(req: Request, s: Settings): Promise<Response> {
  if (!s.serviceSecret || s.serviceSecret.length < MIN_SECRET) {
    return json(503, { error: `SERVICE_SECRET is missing or shorter than ${MIN_SECRET} characters` });
  }
  if (!(await sameSecret(req.headers.get("x-service-secret") ?? "", s.serviceSecret)))
    return json(401, { error: "not allowed" });
  if (s.asOf && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s.asOf)) {
    return json(503, { error: "AS_OF must look like 2026-11-18T00:00:00" });
  }
  if (req.method !== "POST") return json(405, { error: "use POST" });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.action === "queue") return queue(s);
  if (body?.action === "confirm") return confirm(body, s);
  if (body?.action !== undefined) return json(400, { error: "unknown action" });

  const id = body?.booking_id;
  if (!body || typeof id !== "string" || !/^[A-Za-z0-9-]{1,40}$/.test(id))
    return json(400, { error: "send a booking_id" });

  try {
    const booking = await s.db.booking(id);
    if (!booking) return json(404, { error: "booking not found" });
    const [waiting] = await s.db.waiting(id);
    if (!waiting) return json(409, { error: "This booking is already confirmed." });
    const travellers = readTravellers(body, booking.party_size);
    const asOf = s.asOf || denverNow();
    const late = asOf > WINDOW_END;

    const flights = withoutConfirmed(
      await s.db.flights(booking.origin_airport, booking.destination_airport),
      await s.db.confirmedSeats(),
    );
    const usable = late ? [] : usableFlights(booking, flights, asOf);
    const options = seatingOptions(usable, booking.party_size, travellers);

    const shared = { booking_id: booking.booking_id, status: "needs agent confirmation", options };

    if (!options.length) {
      const flags = flagsFor(booking, null);
      const blockedByAdults =
        !late && travellers !== null && seatingOptions(usable, booking.party_size).length > 0;
      const row = {
        ...shared,
        outcome: "no flight works",
        suggestion_status: statusOf(null),
        chosen_by: "none",
        reason: "No flight works.",
        fare_result: fareResult(booking, null),
        flags,
        agent_must_confirm: ["The handoff draft is correct, then send it."],
        handoff: handoff(
          booking,
          usable,
          flags,
          late ? "deadline" : blockedByAdults ? "one adult" : "no seats",
        ),
      };
      const id = await s.db.save(row);
      return json(200, {
        suggestion_id: id,
        ...row,
        page_row: pageRow({ ...waiting, suggestion: { id, ...row } }, flights, asOf),
      });
    }

    const pick = await pickOption(s.model, booking, options, travellers);
    const second = runnerUp(options, pick.option);
    const offered: OfferedFlight[] = pick.option.flights.map((f) => ({
      flight_no: f.flight_no,
      departure_datetime: f.departure_datetime,
      seats: f.seats_needed,
    }));
    const row = {
      ...shared,
      outcome: "suggested",
      suggestion_status: statusOf(pick.option),
      chosen_option_id: pick.option.option_id,
      chosen_option: pick.option,
      runner_up_option_id: second?.option_id ?? null,
      runner_up_option: second,
      offered_flights: offered,
      seating_provisional: booking.party_size > 1 && !travellers,
      needs_lead_approval: pick.option.needs_lead_approval,
      chosen_by: pick.chosen_by,
      model_name: pick.model_name,
      fallback_reason: pick.fallback_reason,
      reason: pick.reason,
      fare_result: fareResult(booking, pick.option),
      flags: flagsFor(booking, pick.option),
      agent_must_confirm: agentChecklist(booking, pick.option, travellers),
      draft_notes: draftNotes(booking, pick.option),
    };
    // Save before looking for clashes, so two requests at the same moment can see each other.
    const suggestionId = await s.db.save(row);
    const warnings = seatWarnings(pick.option, await s.db.otherOffers(booking.booking_id));
    if (warnings.length) await s.db.saveWarnings(suggestionId, warnings);
    return json(200, {
      suggestion_id: suggestionId,
      ...row,
      seat_warnings: warnings,
      page_row: pageRow({ ...waiting, suggestion: { id: suggestionId, ...row } }, flights, asOf),
    });
  } catch (e) {
    if (e instanceof RangeError) return json(400, { error: e.message });
    console.error((e as Error).message);
    return json(502, { error: "the suggestion could not be created or saved" });
  }
}
