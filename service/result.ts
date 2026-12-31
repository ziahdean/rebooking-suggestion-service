import { hasInfant, needsWheelchair, type Flag } from "./requests.ts";
import type { Booking, Flight, Option, Travellers } from "./types.ts";

const REFUND_WORDING: Record<string, string> = {
  "Wanna Get Away": "Per standard fare rules",
  "Wanna Get Away Plus": "Per standard fare rules",
  Anytime: "Refundable per standard rules",
  "Business Select": "Refundable per standard rules",
};

/** Rules W2 to W6 and N1 to N5. No difference is worked out, because the fare basis is not confirmed. */
export function fareResult(b: Booking, chosen: Option | null) {
  if (b.waiver_eligible) {
    return {
      waiver_eligible: true,
      summary: "No fare difference and no change fee.",
      fare_difference: "none",
      change_fee: "none",
      fare_paid_usd: b.fare_paid_usd,
      fare_class: b.fare_class,
      note: "Applies to every traveller. The original fare and fare class benefits carry over.",
      rule: "B 3.1 to 3.5",
    };
  }
  return {
    waiver_eligible: false,
    summary: `Not covered by the waiver. Use the original ${b.fare_class} fare rules.`,
    fare_class: b.fare_class,
    fare_paid_usd: b.fare_paid_usd,
    new_flights: (chosen?.flights ?? []).map((f) => ({
      flight_no: f.flight_no,
      base_fare_usd: f.base_fare_usd,
    })),
    before_quoting: "Check whether base_fare_usd and fare_paid_usd are each per person or per booking.",
    if_new_fare_is_higher: "The difference is collected.",
    if_new_fare_is_lower: REFUND_WORDING[b.fare_class] ?? "Check the original fare rules.",
    change_fee: "Change fee not confirmed. Check before quoting.",
    rule: "B 4.1",
  };
}

export function agentChecklist(b: Booking, o: Option, travellers: Travellers | null): string[] {
  const split = o.type !== "all_together";
  const list = [
    `The right booking is open: ${b.booking_id}.`,
    ...o.flights.map((f) => `${f.seats_needed} seat(s) are still open on ${f.flight_no}. Nothing is held.`),
    "The passenger accepts the flight or flights.",
  ];
  for (const f of o.flights) {
    if (f.delayed) list.push(`${f.flight_no} is delayed. Tell the passenger and check the latest times.`);
    if (f.confirmed_seats)
      list.push(
        `${f.flight_no} already has ${f.confirmed_seats} seat(s) confirmed for other bookings. Check the seat map for seats together.`,
      );
    if (f.weather_risk) list.push(`${f.flight_no} has a weather risk flag. Tell the passenger.`);
    if (f.groups.some((g) => g.seats === "agent must check seat map")) {
      list.push(
        `${f.flight_no}: agent must check seat map. The file shows ${f.open_seats_total} open seats and at most ${f.open_seats_adjacent_max} together.`,
      );
    }
  }
  if (split) list.push("The party agrees to the split and to who sits in each group.");
  if (b.party_size > 1 && !travellers) {
    list.push("Mark each traveller as an adult or a child. Seating is provisional until then.");
    if (split) {
      list.push(
        "If there are children, every group with a child has one of the party's adults. If there is only one adult, do not split the party. Hand off to a lead.",
      );
    }
  }
  if (o.needs_lead_approval) list.push("A lead has approved this before booking.");
  if (b.waiver_eligible) list.push("The passenger has heard there is no fare difference and no change fee.");
  else {
    list.push(
      "Check whether base_fare_usd and fare_paid_usd are each per person or per booking before quoting.",
      "Check whether a change fee applies before quoting.",
      "The passenger has heard any fare difference and said yes.",
    );
  }
  if (hasInfant(b)) list.push("Whether the infant needs a seat, and is counted in the party size.");
  if (needsWheelchair(b)) list.push("Wheelchair assistance is requested on every new flight.");
  if (b.onward_connection_flight_no)
    list.push(`The passenger can still make onward flight ${b.onward_connection_flight_no}.`);
  if (b.has_checked_bags) list.push("Checked bags are moved to the new flight.");
  list.push("The final booking.", "The saved note is correct.");
  return list;
}

/** One draft note per flight (D1, D2, W7, N6). Blanks are for the agent. */
export function draftNotes(b: Booking, o: Option) {
  return o.flights.map((f) => ({
    flight_no: f.flight_no,
    text: [
      ...(b.waiver_eligible ? [`STORM WAIVER DEN NOV26 ${b.booking_id}`] : []),
      `Old flight: ${b.cancelled_flight_no}. New flight: ${f.flight_no}, departs ${f.departure_datetime} local time.`,
      "Time of rebooking: ____",
      `Waiver used: ${b.waiver_eligible ? "yes" : "no"}.`,
      ...(o.flights.length > 1
        ? [
            "Party split because no single flight could seat the party together. Approved by: ____. Other booking number: ____",
          ]
        : []),
      "Promised to the passenger: ____",
    ].join("\n"),
  }));
}

/** H5 and H3. A draft only: the agent checks it and sends it (H7, H8). */
export function handoff(
  b: Booking,
  usable: Flight[],
  flags: Flag[],
  cause: "no seats" | "deadline" | "one adult",
) {
  const toLead = cause !== "deadline";
  const blocked = {
    "no seats": usable.length
      ? "Flights fit the route, date and status rules, but none has enough suitable seats for the party."
      : "No flight fits the route, date, status and earliest departure rules. There are no close options.",
    "one adult":
      "The party has children and too few adults for a split, and no flight seats everyone together (rules S3 and S4).",
    deadline: "The request was made after 23 November 2026 (B 2.5).",
  }[cause];
  const closest = usable
    .slice(0, 5)
    .map(
      (f) =>
        `${f.flight_no}, departs ${f.departure_datetime}, ${f.open_seats_total} open seats, at most ${f.open_seats_adjacent_max} together${f.flight_status === "delayed" ? ", delayed" : ""}`,
    );
  return {
    send_to: toLead ? "Lead" : "Revenue Management",
    status: "draft, not sent",
    closest_options: closest,
    draft: [
      `Booking: ${b.booking_id}`,
      `Covered by the waiver: ${b.waiver_eligible ? "yes" : "no"}`,
      `Wants: ${b.origin_airport} to ${b.destination_airport}, party of ${b.party_size}, leaving at or after ${b.earliest_acceptable_departure} local time`,
      `Blocked by: ${blocked}`,
      `Closest options: ${closest.join("; ") || "none"}`,
      ...flags.map((f) => `Note (${f.type}): ${f.detail}`),
    ].join("\n"),
  };
}
