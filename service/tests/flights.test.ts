import assert from "node:assert/strict";
import { test } from "node:test";
import { usableFlights } from "../flights.ts";
import { seatingOptions } from "../seating.ts";
import { booking, flight } from "./helpers.ts";

const ids = (b: ReturnType<typeof booking>, f: ReturnType<typeof flight>[], asOf?: string) =>
  usableFlights(b, f, asOf).map((x) => x.flight_no);

test("F1: destination must match", () => {
  assert.deepEqual(
    ids(booking(), [
      flight("WN1", "18T13:00", 5, 2),
      flight("WN2", "18T13:00", 5, 2, { destination_airport: "LAS" }),
    ]),
    ["WN1"],
  );
});
test("F1: origin must match", () => {
  assert.deepEqual(
    ids(booking(), [
      flight("WN1", "18T13:00", 5, 2),
      flight("WN2", "18T13:00", 5, 2, { origin_airport: "LAS" }),
    ]),
    ["WN1"],
  );
});
test("F2: scheduled and delayed are kept, cancelled and unknown statuses are not", () => {
  const f = ["scheduled", "delayed", "cancelled", "diverted"].map((s, i) =>
    flight(`WN${i}`, "18T13:00", 5, 2, { flight_status: s }),
  );
  assert.deepEqual(ids(booking(), f), ["WN0", "WN1"]);
});
test("F3: a delayed flight is marked", () => {
  const [o] = seatingOptions([flight("WN1", "18T13:00", 5, 2, { flight_status: "delayed" })], 1);
  assert.equal(o.flights[0].delayed, true);
});
test("F4: 11:59 is too early and 12:00 is allowed", () => {
  assert.deepEqual(ids(booking(), [flight("WN1", "18T11:59", 5, 2), flight("WN2", "18T12:00", 5, 2)]), [
    "WN2",
  ]);
});
test("F5: only 18 to 23 November, both dates included, even if the booking allows earlier", () => {
  const f = ["17T23:59", "18T00:00", "23T23:59", "24T00:00"].map((t, i) => flight(`WN${i}`, t, 5, 2));
  assert.deepEqual(ids(booking({ earliest_acceptable_departure: "2026-11-17T00:00:00" }), f), ["WN1", "WN2"]);
});
test("OQ2: the same window applies to a booking outside the waiver", () => {
  const b = booking({ waiver_eligible: false, earliest_acceptable_departure: "2026-11-17T00:00:00" });
  assert.deepEqual(ids(b, [flight("WN1", "17T12:00", 5, 2), flight("WN2", "19T12:00", 5, 2)]), ["WN2"]);
});
test("Seats: a flight is used only if its total covers everyone on it", () => {
  assert.equal(seatingOptions([flight("WN1", "18T13:00", 3, 3)], 4).length, 0);
  assert.equal(seatingOptions([flight("WN1", "18T13:00", 4, 3)], 4).length, 1);
  assert.equal(seatingOptions([flight("WN1", "18T13:00", 0, 0)], 1).length, 0);
});
test("W5: a different open fare class does not remove a flight", () => {
  assert.deepEqual(
    ids(booking({ fare_class: "Business Select" }), [
      flight("WN1", "18T13:00", 5, 2, { fare_class_open: "Wanna Get Away" }),
    ]),
    ["WN1"],
  );
});
test("Flights that have already left are not offered", () => {
  assert.deepEqual(
    ids(booking(), [flight("WN1", "18T13:00", 5, 2), flight("WN2", "19T13:00", 5, 2)], "2026-11-19T08:00:00"),
    ["WN2"],
  );
});
