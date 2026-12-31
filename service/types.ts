/** Airport-local time without a zone: "2026-11-18T06:00:00". Compared as text. */
export type LocalTime = string;

/** Has no passenger name: db.ts drops it before a booking reaches the rest of the service. */
export interface Booking {
  booking_id: string;
  party_size: number;
  cancelled_flight_no: string;
  origin_airport: string;
  destination_airport: string;
  fare_class: string;
  fare_paid_usd: number;
  waiver_eligible: boolean;
  onward_connection_flight_no: string | null;
  has_checked_bags: boolean;
  needs_wheelchair_assist: boolean;
  travels_with_infant: boolean;
  earliest_acceptable_departure: LocalTime;
  agent_note: string | null;
}

export interface Flight {
  flight_no: string;
  origin_airport: string;
  destination_airport: string;
  departure_datetime: LocalTime;
  arrival_datetime: LocalTime;
  open_seats_total: number;
  open_seats_adjacent_max: number;
  fare_class_open: string;
  base_fare_usd: number;
  flight_status: string;
  weather_risk_flag: boolean;
  /** Seats already given to confirmed bookings. open_seats_total is what is left after them. */
  confirmed_seats?: number;
}

/** Marked by the agent. The files do not say who is a child (spec OQ6). */
export interface Travellers {
  adults: number;
  children: number;
}

export type OptionType =
  "all_together" | "same_flight_separate_rows" | "two_flights" | "three_or_more_flights";

export interface Group {
  size: number;
  who: string;
  adults: number | null;
  children: number | null;
  seats: "shown together in the file" | "single seat" | "agent must check seat map";
}

export interface OptionFlight {
  flight_no: string;
  departure_datetime: LocalTime;
  arrival_datetime: LocalTime;
  delayed: boolean;
  weather_risk: boolean;
  fare_class_open: string;
  base_fare_usd: number;
  open_seats_total: number;
  open_seats_adjacent_max: number;
  confirmed_seats: number;
  seats_needed: number;
  groups: Group[];
}

export interface Option {
  option_id: string;
  type: OptionType;
  flights: OptionFlight[];
  needs_lead_approval: boolean;
  check_seat_map: boolean;
}

export interface Pick {
  option: Option;
  chosen_by: "model" | "fallback";
  model_name: string | null;
  fallback_reason: string | null;
  reason: string;
}
