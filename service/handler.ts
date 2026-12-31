import type { Db, LatestSuggestion, OfferedFlight } from "./db.ts";
import { usableFlights, WINDOW_END } from "./flights.ts";
import { pickOption, type ModelSettings } from "./model.ts";
import { flagsFor } from "./requests.ts";
import { agentChecklist, draftNotes, fareResult, handoff } from "./result.ts";
import { runnerUp, seatingOptions } from "./seating.ts";
import type { LocalTime, Option, Travellers } from "./types.ts";

export interface Settings {
  serviceSecret: string | undefined;
  /** Fixed "now" for this dataset. Without it, the real time in Denver is used. */
  asOf: string | undefined;
  model: ModelSettings;
  db: Db;
}

const MIN_SECRET = 24;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function sameSecret(given: string, expected: string): Promise<boolean> {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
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
    throw new RangeError(`adults and children must be whole numbers that add up to the party size (${partySize})`);
  }
  return { adults, children };
}

export function seatWarnings(o: Option, others: LatestSuggestion[]) {
  return o.flights.flatMap((f) => {
    const same = others.flatMap((s) =>
      s.offered_flights
        .filter((x) => x.flight_no === f.flight_no && x.departure_datetime === f.departure_datetime)
        .map((x) => ({ booking_id: s.booking_id, seats: x.seats }))
    );
    if (!same.length) return [];
    const offered = f.seats_needed + same.reduce((n, x) => n + x.seats, 0);
    const over = offered > f.open_seats_total;
    return [{
      flight_no: f.flight_no,
      also_offered_to: same.map((x) => x.booking_id),
      seats_offered: offered,
      open_seats_total: f.open_seats_total,
      more_offered_than_open: over,
      message: `${same.length} other booking(s) are offered seats on ${f.flight_no}. ${offered} seats offered, ${f.open_seats_total} open.` +
        (over ? " Not everyone will fit." : "") + " Check seats before booking.",
    }];
  });
}

export async function handle(req: Request, s: Settings): Promise<Response> {
  if (!s.serviceSecret || s.serviceSecret.length < MIN_SECRET) {
    return json(503, { error: `SERVICE_SECRET is missing or shorter than ${MIN_SECRET} characters` });
  }
  if (!(await sameSecret(req.headers.get("x-service-secret") ?? "", s.serviceSecret))) return json(401, { error: "not allowed" });
  if (s.asOf && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s.asOf)) {
    return json(503, { error: "AS_OF must look like 2026-11-18T00:00:00" });
  }
  if (req.method !== "POST") return json(405, { error: "use POST" });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const id = body?.booking_id;
  if (!body || typeof id !== "string" || !/^[A-Za-z0-9-]{1,40}$/.test(id)) return json(400, { error: "send a booking_id" });

  try {
    const booking = await s.db.booking(id);
    if (!booking) return json(404, { error: "booking not found" });
    const travellers = readTravellers(body, booking.party_size);
    const asOf = s.asOf || denverNow();
    const late = asOf > WINDOW_END;

    const usable = late ? [] : usableFlights(booking, await s.db.flights(booking.origin_airport, booking.destination_airport), asOf);
    const options = seatingOptions(usable, booking.party_size, travellers);

    const shared = { booking_id: booking.booking_id, status: "needs agent confirmation", options };

    if (!options.length) {
      const flags = flagsFor(booking, null);
      const blockedByAdults = !late && travellers !== null && seatingOptions(usable, booking.party_size).length > 0;
      const row = {
        ...shared,
        outcome: "no flight works",
        chosen_by: "none",
        reason: "No flight works.",
        fare_result: fareResult(booking, null),
        flags,
        agent_must_confirm: ["The handoff draft is correct, then send it."],
        handoff: handoff(booking, usable, flags, late ? "deadline" : blockedByAdults ? "one adult" : "no seats"),
      };
      return json(200, { suggestion_id: await s.db.save(row), ...row });
    }

    const pick = await pickOption(s.model, booking, options, travellers);
    const second = runnerUp(options, pick.option);
    const offered: OfferedFlight[] = pick.option.flights
      .map((f) => ({ flight_no: f.flight_no, departure_datetime: f.departure_datetime, seats: f.seats_needed }));
    const row = {
      ...shared,
      outcome: "suggested",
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
    return json(200, { suggestion_id: suggestionId, ...row, seat_warnings: warnings });
  } catch (e) {
    if (e instanceof RangeError) return json(400, { error: e.message });
    console.error((e as Error).message);
    return json(502, { error: "the suggestion could not be created or saved" });
  }
}
