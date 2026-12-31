import assert from "node:assert/strict";
import { test } from "node:test";
import { runnerUp, seatingOptions } from "../seating.ts";
import type { Option } from "../types.ts";
import { flight } from "./helpers.ts";

/** "all_together WN1:4" or "two_flights WN1:2+1 WN2:1" */
const show = (o: Option) =>
  `${o.type} ${o.flights.map((f) => `${f.flight_no}:${f.groups.map((g) => g.size).join("+")}`).join(" ")}`;
const shown = (...a: Parameters<typeof seatingOptions>) => seatingOptions(...a).map(show);

test("S1 step 1: all together when the largest block covers the party", () => {
  assert.deepEqual(shown([flight("WN1", "18T13:00", 6, 4)], 4), ["all_together WN1:4"]);
});
test("S1 step 2: same flight in separate rows comes before two flights", () => {
  assert.deepEqual(shown([flight("WN1", "18T13:00", 4, 2), flight("WN2", "18T15:00", 2, 2)], 4), [
    "same_flight_separate_rows WN1:2+2",
  ]);
});
test("S1 step 3: two flights when no single flight has enough seats", () => {
  assert.deepEqual(shown([flight("WN1", "18T18:00", 3, 3), flight("WN2", "19T08:00", 1, 1)], 4), [
    "two_flights WN1:3 WN2:1",
  ]);
});
test("S1 step 4 and S6: three flights are the last resort and need a lead", () => {
  const o = seatingOptions(
    [flight("WN1", "18T13:00", 1, 1), flight("WN2", "18T15:00", 1, 1), flight("WN3", "18T17:00", 1, 1)],
    3,
  );
  assert.deepEqual(o.map(show), ["three_or_more_flights WN1:1 WN2:1 WN3:1"]);
  assert.equal(o[0].needs_lead_approval, true);
});
test("Two flights do not need a lead for a party of four", () => {
  assert.equal(
    seatingOptions([flight("WN1", "18T18:00", 2, 2), flight("WN2", "19T08:00", 2, 2)], 4)[0]
      .needs_lead_approval,
    false,
  );
});
test("Options of one type are sorted by departure", () => {
  const o = shown(
    [flight("WN9", "18T13:00", 5, 2), flight("WN1", "19T13:00", 5, 2), flight("WN5", "20T13:00", 5, 2)],
    2,
  );
  assert.deepEqual(o, ["all_together WN9:2", "all_together WN1:2", "all_together WN5:2"]);
});
test("S2: a sooner split is kept beside a later flight with everyone together", () => {
  const o = seatingOptions([flight("WN1", "18T18:00", 4, 3), flight("WN2", "19T08:00", 4, 4)], 4);
  assert.deepEqual(o.map(show), ["all_together WN2:4", "same_flight_separate_rows WN1:3+1"]);
  assert.equal(runnerUp(o, o[0]), o[1]);
  assert.equal(runnerUp(o, o[1]), o[0]);
});
test("S2: a sooner split over two flights is also kept beside it", () => {
  const o = shown(
    [flight("WN1", "18T13:00", 2, 2), flight("WN2", "18T15:00", 2, 2), flight("WN3", "20T08:00", 4, 4)],
    4,
  );
  assert.deepEqual(o, ["all_together WN3:4", "two_flights WN1:2 WN2:2"]);
});
test("S1: a split that leaves after an all-together flight is not offered", () => {
  assert.deepEqual(shown([flight("WN1", "18T13:00", 4, 4), flight("WN2", "19T13:00", 9, 2)], 4), [
    "all_together WN1:4",
  ]);
});
test("S3: with two adults and two children, every group has an adult", () => {
  for (const f of [flight("WN1", "18T18:00", 4, 3), flight("WN1", "18T18:00", 8, 2)]) {
    const groups = seatingOptions([f], 4, { adults: 2, children: 2 })[0].flights[0].groups;
    assert.ok(groups.every((g) => g.adults! >= 1));
    assert.equal(
      groups.reduce((n, g) => n + g.children!, 0),
      2,
    );
    assert.equal(
      groups.reduce((n, g) => n + g.adults!, 0),
      2,
    );
  }
});
test("S3: a split with more groups than adults is refused", () => {
  assert.deepEqual(shown([flight("WN1", "18T18:00", 9, 1)], 4, { adults: 2, children: 2 }), []);
});
test("S4: one adult with children is never split", () => {
  const f = [flight("WN1", "18T18:00", 9, 3), flight("WN2", "19T18:00", 9, 2)];
  assert.deepEqual(shown(f, 4, { adults: 1, children: 3 }), []);
  assert.deepEqual(shown([...f, flight("WN3", "20T18:00", 4, 4)], 4, { adults: 1, children: 3 }), [
    "all_together WN3:4",
  ]);
});
test("S5: three and two beats four and one across two flights", () => {
  assert.deepEqual(shown([flight("WN1", "18T18:00", 4, 4), flight("WN2", "19T08:00", 2, 2)], 5), [
    "two_flights WN1:3 WN2:2",
  ]);
});
test("S9: a party of four with a best block of three is split three and one over two flights", () => {
  const o = seatingOptions(
    [flight("WN1", "18T14:00", 6, 2), flight("WN2", "19T07:00", 3, 3), flight("WN3", "20T07:00", 9, 2)],
    4,
  );
  assert.deepEqual(o.map(show), ["two_flights WN2:3 WN1:1", "two_flights WN2:3 WN3:1"]);
  assert.match(o[0].flights[0].groups[0].who, /3 of 4 .*including the lead passenger/);
});
test("S9: the rule covers a flight with many seats too, and only a party of four", () => {
  const f = [flight("WN1", "18T14:00", 9, 3), flight("WN2", "18T18:00", 2, 1)];
  assert.deepEqual(shown(f, 4), ["two_flights WN1:3 WN2:1"]);
  assert.deepEqual(shown(f, 5), ["same_flight_separate_rows WN1:3+2"]);
});
test("S9: one adult with three children is still never split", () => {
  assert.deepEqual(
    shown([flight("WN1", "18T14:00", 3, 3), flight("WN2", "18T18:00", 2, 1)], 4, { adults: 1, children: 3 }),
    [],
  );
});
test("S5: with no second flight, two and two beats three and one on the same flight", () => {
  assert.deepEqual(shown([flight("WN1", "18T18:00", 7, 3)], 4), ["same_flight_separate_rows WN1:2+2"]);
});
test("S5: three and one is used when only one seat is left outside the block", () => {
  assert.deepEqual(shown([flight("WN1", "18T18:00", 4, 3)], 4), ["same_flight_separate_rows WN1:3+1"]);
});
test("S7: a party of seven needs a lead even on one flight", () => {
  assert.equal(seatingOptions([flight("WN1", "18T18:00", 9, 7)], 7)[0].needs_lead_approval, true);
  assert.equal(seatingOptions([flight("WN1", "18T18:00", 9, 6)], 6)[0].needs_lead_approval, false);
});
test("Only the largest block is known: every other group says to check the seat map", () => {
  const [o] = seatingOptions([flight("WN1", "18T18:00", 9, 2)], 4);
  assert.deepEqual(
    o.flights[0].groups.map((g) => g.seats),
    ["shown together in the file", "agent must check seat map"],
  );
  assert.equal(o.check_seat_map, true);
  assert.equal(seatingOptions([flight("WN1", "18T18:00", 9, 4)], 4)[0].check_seat_map, false);
});
test("Groups never exceed the largest block, and every option seats the whole party", () => {
  for (let n = 1; n <= 7; n++)
    for (let t1 = 1; t1 <= 8; t1++)
      for (let m1 = 1; m1 <= t1; m1++)
        for (const [t2, m2] of [
          [0, 0],
          [2, 1],
          [5, 3],
        ]) {
          for (const o of seatingOptions(
            [flight("WN1", "18T13:00", t1, m1), flight("WN2", "19T13:00", t2, m2)],
            n,
          )) {
            assert.equal(
              o.flights.reduce((s, f) => s + f.seats_needed, 0),
              n,
            );
            for (const f of o.flights) {
              assert.ok(f.seats_needed <= f.open_seats_total);
              assert.ok(f.groups.every((g) => g.size <= f.open_seats_adjacent_max));
            }
          }
        }
});
