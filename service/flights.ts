import type { TakenSeats } from "./db.ts";
import type { Booking, Flight, LocalTime } from "./types.ts";

export const WINDOW_START = "2026-11-18T00:00:00";
export const WINDOW_END = "2026-11-23T23:59:59";

/**
 * Flight rules F1 to F5. The window also applies to non-waiver bookings (spec OQ2, until answered).
 * Seat counts are checked in seating.ts, because the seats needed depend on how the party is split.
 */
export function usableFlights(booking: Booking, flights: Flight[], asOf: LocalTime = WINDOW_START): Flight[] {
  return flights
    .filter(
      (f) =>
        f.origin_airport === booking.origin_airport &&
        f.destination_airport === booking.destination_airport &&
        (f.flight_status === "scheduled" || f.flight_status === "delayed") &&
        f.departure_datetime >= booking.earliest_acceptable_departure &&
        f.departure_datetime >= WINDOW_START &&
        f.departure_datetime <= WINDOW_END &&
        f.departure_datetime >= asOf,
    )
    .sort(
      (a, b) =>
        a.departure_datetime.localeCompare(b.departure_datetime) || a.flight_no.localeCompare(b.flight_no),
    );
}

/** Takes seats already given to confirmed bookings off each flight. The largest block can only shrink. */
export function withoutConfirmed(flights: Flight[], taken: TakenSeats[]): Flight[] {
  const seats = new Map(taken.map((t) => [`${t.flight_no}|${t.departure_datetime}`, t.seats]));
  return flights.map((f) => {
    const confirmed = seats.get(`${f.flight_no}|${f.departure_datetime}`) ?? 0;
    const left = Math.max(0, f.open_seats_total - confirmed);
    return {
      ...f,
      confirmed_seats: confirmed,
      open_seats_total: left,
      open_seats_adjacent_max: Math.min(f.open_seats_adjacent_max, left),
    };
  });
}
