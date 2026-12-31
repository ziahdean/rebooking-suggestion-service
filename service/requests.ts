import type { Booking, LocalTime, Option } from "./types.ts";

export interface Flag {
  type: string;
  detail: string;
}

const note = (b: Booking) => b.agent_note ?? "";
export const mustSitTogether = (b: Booking) => /\bsit together\b/i.test(note(b));
export const childInNote = (b: Booking) => /\b(child|children|kids?|minors?)\b/i.test(note(b));
export const hasInfant = (b: Booking) => b.travels_with_infant || /\binfants?\b/i.test(note(b));
export const needsWheelchair = (b: Booking) => b.needs_wheelchair_assist || /\bwheelchair\b/i.test(note(b));

/** "Land before 9pm" becomes "21:00:00". */
export function landBefore(b: Booking): string | null {
  const m = /\bland (?:before|by) (\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(note(b));
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return null;
  const hour = (Number(m[1]) % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${m[2] ?? "00"}:00`;
}

const landsBefore = (departure: LocalTime, arrival: LocalTime, limit: string) =>
  arrival < `${departure.slice(0, 10)}T${limit}`;

/** How an option measures up to requests in the note that code can check. Null means not asked for. */
export function requestCheck(
  b: Booking,
  o: Option,
): { sits_together: boolean | null; lands_in_time: boolean | null } {
  const limit = landBefore(b);
  return {
    sits_together: mustSitTogether(b) ? o.type === "all_together" : null,
    lands_in_time: limit
      ? o.flights.every((f) => landsBefore(f.departure_datetime, f.arrival_datetime, limit))
      : null,
  };
}

/** Things the agent needs to notice. The note is shown as information and is never acted on. */
export function flagsFor(b: Booking, chosen: Option | null): Flag[] {
  const flags: Flag[] = [];
  const add = (type: string, detail: string) => flags.push({ type, detail });
  const check = chosen ? requestCheck(b, chosen) : null;

  if (hasInfant(b))
    add(
      "infant",
      "Travelling with an infant. Check if the infant needs a seat and is counted in the party size.",
    );
  if (childInNote(b))
    add(
      "children",
      `The note mentions children: "${note(b)}" Every group with a child needs one of the party's adults.`,
    );
  if (needsWheelchair(b))
    add("wheelchair", "Wheelchair assistance needed. Request it again on every new flight.");
  if (b.onward_connection_flight_no) {
    add(
      "onward_connection",
      `Onward connection ${b.onward_connection_flight_no}. Check the passenger can still make it.`,
    );
  }
  if (/\bconnection\b/i.test(note(b)))
    add("connection_request", `The note asks about a connection: "${note(b)}"`);
  if (mustSitTogether(b)) {
    add(
      "must_sit_together",
      check?.sits_together === false
        ? "The party asked to sit together. This suggestion does NOT meet that request."
        : check
          ? "The party asked to sit together. This suggestion meets that request."
          : "The party asked to sit together.",
    );
  }
  if (landBefore(b)) {
    add(
      "land_before",
      `The note says: "${note(b)}"` +
        (check?.lands_in_time === false
          ? " This suggestion does NOT meet that request."
          : check
            ? " This suggestion meets that request."
            : ""),
    );
  }
  if (/\b(mon|tues|wednes|thurs|fri|satur|sun)day\b/i.test(note(b)))
    add("travel_day", `The note names a travel day: "${note(b)}"`);
  if (/\bany routing\b/i.test(note(b)))
    add(
      "any_routing",
      "The note accepts any routing, but only the original airports may be offered (B 2.2).",
    );
  if (note(b)) add("agent_note", note(b));
  return flags;
}
