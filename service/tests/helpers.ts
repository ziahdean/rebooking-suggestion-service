// All test data is invented.
import type { Db, LatestSuggestion } from "../db.ts";
import type { Settings } from "../handler.ts";
import type { Booking, Flight } from "../types.ts";

export const SECRET = "test-only-secret-not-a-real-one";

export function booking(over: Partial<Booking> = {}): Booking {
  return {
    booking_id: "TEST-1",
    party_size: 1,
    cancelled_flight_no: "WN3000",
    origin_airport: "DEN",
    destination_airport: "PHX",
    fare_class: "Wanna Get Away",
    fare_paid_usd: 212,
    waiver_eligible: true,
    onward_connection_flight_no: null,
    has_checked_bags: false,
    needs_wheelchair_assist: false,
    travels_with_infant: false,
    earliest_acceptable_departure: "2026-11-18T12:00:00",
    agent_note: null,
    ...over,
  };
}

/** flight("WN1", "18T18:00", 4, 3) leaves on 18 November at 18:00 with 4 open seats, 3 together. */
export function flight(
  no: string,
  when: string,
  total: number,
  adjacent: number,
  over: Partial<Flight> = {},
): Flight {
  const departure = `2026-11-${when}:00`;
  return {
    flight_no: no,
    origin_airport: "DEN",
    destination_airport: "PHX",
    departure_datetime: departure,
    arrival_datetime: `${departure.slice(0, 11)}23:00:00`,
    open_seats_total: total,
    open_seats_adjacent_max: adjacent,
    fare_class_open: "Anytime",
    base_fare_usd: 340,
    flight_status: "scheduled",
    weather_risk_flag: false,
    ...over,
  };
}

export function fakeDb(b: Booking | null, flights: Flight[], others: LatestSuggestion[] = []) {
  const saved: Record<string, any>[] = [];
  const warnings: unknown[][] = [];
  const db: Db = {
    booking: async (id) => (b?.booking_id === id ? b : null),
    flights: async () => flights,
    waiting: async (id) =>
      b && b.booking_id === id
        ? [
            {
              ...b,
              lead_passenger_name: "T. Tester",
              cancellation_time: "2026-11-16T08:00:00",
              suggestion: null,
            },
          ]
        : [],
    confirmedSeats: async () => [],
    confirm: async () => "confirmed",
    save: async (row) => saved.push(row),
    otherOffers: async () => others,
    saveWarnings: async (_id, w) => void warnings.push(w),
  };
  return { db, saved, warnings };
}

/** A stand-in for OpenRouter. `answer` is the message text, or a function that builds a response. */
export function fakeModel(answer: unknown) {
  const calls: { url: string; body: any }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    if (typeof answer === "function") return answer();
    const content = typeof answer === "string" ? answer : JSON.stringify(answer);
    return Response.json({ choices: [{ message: { content } }] });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

export function settings(db: Db, model: { fetch: typeof fetch }, over: Partial<Settings> = {}): Settings {
  return {
    serviceSecret: SECRET,
    asOf: "2026-11-18T00:00:00",
    db,
    model: { apiKey: "fake", model: "test/model:free", fetch: model.fetch },
    ...over,
  };
}

export function request(body: unknown, secret: string | null = SECRET, method = "POST"): Request {
  return new Request("http://localhost/suggest-rebooking", {
    method,
    headers: secret === null ? {} : { "x-service-secret": secret },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}
