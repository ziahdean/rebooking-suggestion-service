import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRows, localTime, parseCsv } from "../../scripts/rows.ts";

const HEAD =
  "flight_no,origin_airport,destination_airport,departure_datetime,arrival_datetime,aircraft_type,open_seats_total,open_seats_adjacent_max,fare_class_open,base_fare_usd,flight_status,weather_risk_flag";
const row = (total = "4", adjacent = "2", when = "2026-11-18T06:00") =>
  `WN1,DEN,PHX,${when},2026-11-18T08:00,737-800,${total},${adjacent},Anytime,99.50,scheduled,false`;
const load = (...rows: string[]) => checkRows("open_seat_availability", [HEAD, ...rows].join("\n"));

test("Both time formats become the same local time", () => {
  assert.equal(localTime("2026-11-18T06:00"), "2026-11-18T06:00:00");
  assert.equal(localTime("2026-11-18T06:00:00"), "2026-11-18T06:00:00");
});
test("Partial, zoned and impossible times are refused", () => {
  for (const t of [
    "2026",
    "2026-11-18",
    "2026-11-18T06:00Z",
    "2026-11-18T06:00-07:00",
    "2026-02-30T06:00",
    "2026-11-18T25:00",
  ])
    assert.equal(localTime(t), null);
});
test("A blank seat count is rejected, and zero is loaded", () => {
  assert.match(load(row("")).rejected[0].reason, /open_seats_total is blank/);
  assert.equal(load(row("0", "0")).rows[0].open_seats_total, 0);
});
test("A cut-off row is rejected with its line number", () => {
  const r = load(row(), "WN2,LAS,DEN,2026");
  assert.deepEqual([r.read, r.rows.length, r.rejected[0].line_number], [2, 1, 3]);
  assert.match(r.rejected[0].reason, /4 of 12 columns/);
});
test("Duplicates and impossible seat counts are rejected", () => {
  assert.match(load(row(), row()).rejected[0].reason, /duplicate/);
  assert.match(load(row("2", "3")).rejected[0].reason, /more than/);
});
test("Rejected bookings never keep the passenger name", () => {
  const head =
    "booking_id,party_size,lead_passenger_name,cancelled_flight_no,origin_airport,destination_airport,scheduled_departure,cancellation_time,fare_class,fare_paid_usd,waiver_eligible,onward_connection_flight_no,has_checked_bags,needs_wheelchair_assist,travels_with_infant,loyalty_tier,hotel_voucher_issued,earliest_acceptable_departure,agent_note";
  const r = checkRows(
    "cancelled_bookings",
    [
      head,
      "TEST-1,,Zelda Quill,WN1,DEN,PHX,2026-11-16T07:40:00,2026-11-16T04:12:00,Anytime,1.00,true,,true,false,false,None,false,2026-11-18T12:00:00,",
      "TEST-2,1,Zelda Quill",
    ].join("\n"),
  );
  assert.equal(r.rejected.length, 2);
  assert.doesNotMatch(JSON.stringify(r.rejected), /Zelda|Quill/);
});
test("Quoted commas, quotes and line breaks are read correctly", () => {
  assert.deepEqual(
    parseCsv('a,b\r\n"x, ""y""\nz",2\r\n').map((r) => r.cells),
    [
      ["a", "b"],
      ['x, "y"\nz', "2"],
    ],
  );
});
