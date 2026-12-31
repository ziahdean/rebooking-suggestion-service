import type { Booking, Flight, LocalTime } from "./types.ts";

export const WINDOW_START = "2026-11-18T00:00:00";
export const WINDOW_END = "2026-11-23T23:59:59";

/**
 * Flight rules F1 to F5. The window also applies to non-waiver bookings (spec OQ2, until answered).
 * Seat counts are checked in seating.ts, because the seats needed depend on how the party is split.
 */
export function usableFlights(booking: Booking, flights: Flight[], asOf: LocalTime = WINDOW_START): Flight[] {
  return flights
    .filter((f) =>
      f.origin_airport === booking.origin_airport &&
      f.destination_airport === booking.destination_airport &&
      (f.flight_status === "scheduled" || f.flight_status === "delayed") &&
      f.departure_datetime >= booking.earliest_acceptable_departure &&
      f.departure_datetime >= WINDOW_START &&
      f.departure_datetime <= WINDOW_END &&
      f.departure_datetime >= asOf
    )
    .sort((a, b) => a.departure_datetime.localeCompare(b.departure_datetime) || a.flight_no.localeCompare(b.flight_no));
}
