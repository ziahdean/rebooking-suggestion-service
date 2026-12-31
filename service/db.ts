import type { Booking, Flight, LocalTime } from "./types.ts";

export interface OfferedFlight {
  flight_no: string;
  departure_datetime: string;
  seats: number;
}
export interface LatestSuggestion {
  booking_id: string;
  offered_flights: OfferedFlight[];
}

/** One row of the waiting_bookings view. It has the passenger name, so it goes to the agent and never to the model. */
export interface WaitingRow extends Booking {
  lead_passenger_name: string;
  cancellation_time: LocalTime;
  suggestion: Record<string, any> | null;
}
export interface TakenSeats {
  flight_no: string;
  departure_datetime: LocalTime;
  seats: number;
}
export interface Confirmation {
  bookingId: string;
  suggestionId: number;
  ticks: unknown[];
  approvedBy: string | null;
  seconds: number | null;
}
export type ConfirmResult = "confirmed" | "already_confirmed" | "changed" | "unavailable" | "not_found";

export interface Db {
  booking(id: string): Promise<Booking | null>;
  /** Flights for one route, or every flight. */
  flights(origin?: string, destination?: string): Promise<Flight[]>;
  /** Bookings no agent has confirmed, newest cancellation first. */
  waiting(id?: string): Promise<WaitingRow[]>;
  confirmedSeats(): Promise<TakenSeats[]>;
  confirm(c: Confirmation): Promise<ConfirmResult>;
  save(row: Record<string, unknown>): Promise<number>;
  otherOffers(bookingId: string): Promise<LatestSuggestion[]>;
  saveWarnings(id: number, warnings: unknown[]): Promise<void>;
}

const BOOKING_COLUMNS = [
  "booking_id",
  "party_size",
  "cancelled_flight_no",
  "origin_airport",
  "destination_airport",
  "fare_class",
  "fare_paid_usd",
  "waiver_eligible",
  "onward_connection_flight_no",
  "has_checked_bags",
  "needs_wheelchair_assist",
  "travels_with_infant",
  "earliest_acceptable_departure",
  "agent_note",
].join(",");

/** Removes any part of the passenger's name from the free-text note. */
export function redactName(note: string | null, name: string): string | null {
  if (!note) return note;
  const parts = name.split(/[^\p{L}\p{M}'’-]+/u).filter((p) => p.length > 1);
  return parts.reduce((text, p) => {
    const safe = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return text.replace(new RegExp(`(?<![\\p{L}\\p{M}])${safe}(?![\\p{L}\\p{M}])`, "giu"), "[name removed]");
  }, note);
}

/** Talks to the Supabase REST API with the server-side key. It can read the data files and save suggestions. */
export function supabaseDb(url: string, key: string, doFetch: typeof fetch = fetch): Db {
  async function call(path: string, method = "GET", body?: unknown): Promise<any> {
    const headers: Record<string, string> = {
      apikey: key,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    };
    if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`; // older JWT keys only
    const res = await doFetch(`${url}/rest/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      throw new Error(`database ${method} ${path.split("?")[0]} failed: ${res.status} ${e.code ?? ""}`);
    }
    return res.json();
  }
  const q = encodeURIComponent;

  return {
    async booking(id) {
      // The name is read only to take it out of the note, then dropped.
      const [row] = await call(
        `cancelled_bookings?booking_id=eq.${q(id)}&select=${BOOKING_COLUMNS},lead_passenger_name`,
      );
      if (!row) return null;
      const { lead_passenger_name, ...booking } = row;
      return { ...booking, agent_note: redactName(booking.agent_note, lead_passenger_name) };
    },
    flights: (origin, destination) =>
      call(
        `open_seat_availability?select=*${origin && destination ? `&origin_airport=eq.${q(origin)}&destination_airport=eq.${q(destination)}` : ""}`,
      ),
    waiting: (id) =>
      call(
        `waiting_bookings?select=*&order=cancellation_time.desc,booking_id${id ? `&booking_id=eq.${q(id)}` : ""}`,
      ),
    confirmedSeats: () => call("confirmed_seats?select=*"),
    confirm: (c) =>
      call("rpc/confirm_suggestion", "POST", {
        p_booking_id: c.bookingId,
        p_suggestion_id: c.suggestionId,
        p_confirmations: c.ticks,
        p_approved_by: c.approvedBy,
        p_seconds: c.seconds,
      }),
    async save(row) {
      const [saved] = await call("rebooking_suggestions?select=id", "POST", row);
      return saved.id;
    },
    otherOffers: (bookingId) =>
      call(
        `latest_suggestions?booking_id=neq.${q(bookingId)}&outcome=eq.suggested&status=eq.${q("needs agent confirmation")}&select=booking_id,offered_flights`,
      ),
    async saveWarnings(id, warnings) {
      await call(`rebooking_suggestions?id=eq.${id}&select=id`, "PATCH", { seat_warnings: warnings });
    },
  };
}
