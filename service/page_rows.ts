// Turns a waiting booking and its saved suggestion into one row for the agent page.
import type { WaitingRow } from "./db.ts";
import { usableFlights, WINDOW_END } from "./flights.ts";
import type { Flag } from "./requests.ts";
import { sameFlightAlternative, seatingOptions } from "./seating.ts";
import type { Booking, Flight, LocalTime, Option } from "./types.ts";

export type SuggestionStatus = "ready_to_confirm" | "split_party_confirm" | "no_option_found";
export interface Tick {
  id: string;
  text: string;
}

export interface PageSuggestion {
  suggestion_id: number;
  suggestion_status: SuggestionStatus;
  option: Option | null;
  /** One flight for everyone in separate rows, shown when the suggestion uses two flights. */
  same_flight_alternative: Option | null;
  reason: string;
  chosen_by: "model" | "fallback" | "none";
  model_name: string | null;
  fallback_reason: string | null;
  fare_result: Record<string, any>;
  flags: Flag[];
  agent_must_confirm: string[];
  handoff: { send_to: string; draft: string; closest_options: string[] } | null;
  draft_notes: { flight_no: string; text: string }[];
  ticks: Tick[];
}

export type PageBooking = Omit<WaitingRow, "suggestion"> & { suggestion: PageSuggestion | null };

/** Any suggestion that seats the party apart needs the party's agreement first. */
export function statusOf(option: Option | null): SuggestionStatus {
  if (!option) return "no_option_found";
  return option.type === "all_together" ? "ready_to_confirm" : "split_party_confirm";
}

/** What the agent must tick before Confirm works (R2, N4, S3). */
export function neededTicks(b: Booking, option: Option | null): Tick[] {
  if (!option) return [];
  const ticks: Tick[] = [];
  if (option.type !== "all_together") {
    ticks.push({
      id: "split_agreed",
      text:
        option.flights.length > 1
          ? "The party agrees to separate flights, and every child travels with one of the party's adults."
          : "The party agrees to separate rows, and every child sits with one of the party's adults.",
    });
  }
  if (!b.waiver_eligible)
    ticks.push({ id: "fare_agreed", text: "The passenger has heard any fare difference and said yes." });
  return ticks;
}

const shape = (o: Option) =>
  o.flights
    .map((f) => `${f.flight_no}|${f.departure_datetime}|${f.groups.map((g) => g.size).join("+")}`)
    .join(" ");

/**
 * The saved suggestion is checked against the flights as they are now. If it no longer follows the rules
 * (seats gone, flight cancelled, rules changed) the row has no suggestion, and the page asks for a new one.
 */
export function pageRow(row: WaitingRow, flights: Flight[], asOf: LocalTime): PageBooking {
  const { suggestion: saved, ...booking } = row;
  const none = { ...booking, suggestion: null };
  if (!saved) return none;

  const usable = asOf > WINDOW_END ? [] : usableFlights(row, flights, asOf);
  const options = seatingOptions(usable, row.party_size);
  const option = saved.chosen_option
    ? (options.find((o) => shape(o) === shape(saved.chosen_option)) ?? null)
    : null;
  if (saved.outcome === "suggested" ? !option : options.length > 0) return none;

  return {
    ...booking,
    suggestion: {
      suggestion_id: saved.id,
      suggestion_status: statusOf(option),
      option,
      same_flight_alternative:
        option && option.flights.length > 1 ? sameFlightAlternative(usable, row.party_size) : null,
      reason: saved.reason,
      chosen_by: saved.chosen_by,
      model_name: saved.model_name,
      fallback_reason: saved.fallback_reason,
      fare_result: saved.fare_result,
      flags: saved.flags,
      agent_must_confirm: saved.agent_must_confirm,
      handoff: saved.handoff,
      draft_notes: saved.draft_notes ?? [],
      ticks: neededTicks(row, option),
    },
  };
}
