// Invented bookings and flights for the demo. No real passenger data.
type Over = Record<string, unknown>;
let n = 0;
const b = (name: string, party: number, to: string, cancelled: string, from: string, over: Over = {}) => ({
  booking_id: `DEMO-${++n}`,
  party_size: party,
  lead_passenger_name: name,
  cancelled_flight_no: `WN90${10 + n}`,
  origin_airport: "DEN",
  destination_airport: to,
  scheduled_departure: "2026-11-17T09:00:00",
  cancellation_time: `2026-11-${cancelled}:00`,
  fare_class: "Wanna Get Away",
  fare_paid_usd: 180 * party,
  waiver_eligible: true,
  onward_connection_flight_no: null,
  has_checked_bags: false,
  needs_wheelchair_assist: false,
  travels_with_infant: false,
  loyalty_tier: "None",
  hotel_voucher_issued: false,
  earliest_acceptable_departure: `2026-11-${from}:00`,
  agent_note: null,
  ...over,
});
const f = (
  no: string,
  to: string,
  leaves: string,
  lands: string,
  total: number,
  block: number,
  over: Over = {},
) => ({
  flight_no: no,
  origin_airport: "DEN",
  destination_airport: to,
  departure_datetime: `2026-11-${leaves}:00`,
  arrival_datetime: `2026-11-${lands}:00`,
  aircraft_type: "737-800",
  open_seats_total: total,
  open_seats_adjacent_max: block,
  fare_class_open: "Wanna Get Away",
  base_fare_usd: 210,
  flight_status: "scheduled",
  weather_risk_flag: false,
  ...over,
});

export const bookings = [
  b("P. Ashgrove", 1, "PHX", "17T06:10", "18T08:00", { agent_note: "At the gate now." }),
  b("L. Fennimore", 4, "HOU", "17T05:40", "18T10:30", {
    has_checked_bags: true,
    agent_note: "Family of 4 must sit together.",
  }),
  b("R. Castellane", 2, "SAN", "17T04:20", "18T09:00"),
  b("J. Winterbourne", 2, "OAK", "16T18:30", "18T12:00", { agent_note: "No overnight connection." }),
  b("S. Dunmore", 1, "PHX", "16T15:05", "18T12:00", {
    waiver_eligible: false,
    fare_class: "Business Select",
    fare_paid_usd: 640,
  }),
  b("K. Aldaine", 5, "SAN", "16T11:45", "18T08:00", {
    travels_with_infant: true,
    agent_note: "Two children in party of 5.",
  }),
  b("M. Thistlewood", 3, "PHX", "16T09:15", "18T10:00", {
    needs_wheelchair_assist: true,
    agent_note: "Wheelchair assist at DEN.",
  }),
  b("E. Quarrington", 1, "SAN", "16T07:00", "19T07:00", { onward_connection_flight_no: "WN9999" }),
];
export const flights = [
  f("WN8101", "PHX", "18T07:10", "18T09:05", 6, 3),
  f("WN8102", "PHX", "18T12:40", "18T14:35", 5, 3, { flight_status: "delayed", weather_risk_flag: true }),
  f("WN8103", "PHX", "19T10:20", "19T12:15", 9, 3),
  f("WN8201", "HOU", "18T14:15", "18T17:40", 5, 2),
  f("WN8202", "HOU", "18T18:30", "18T21:55", 3, 3),
  f("WN8203", "HOU", "18T16:00", "18T19:25", 8, 4, { flight_status: "cancelled" }),
  f("WN8301", "SAN", "18T11:30", "18T13:05", 7, 3),
  f("WN8302", "SAN", "19T09:45", "19T11:20", 4, 2),
  f("WN8401", "OAK", "18T09:20", "18T11:00", 6, 2),
  f("WN8402", "OAK", "18T17:10", "18T18:50", 1, 1),
];
