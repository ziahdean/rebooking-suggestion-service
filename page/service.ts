import type { PageBooking, SuggestionStatus } from "../service/page_rows.ts";

export type { PageBooking, PageSuggestion, SuggestionStatus } from "../service/page_rows.ts";
export type { Option, OptionFlight } from "../service/types.ts";

export class ServiceError extends Error {
  /** null when no answer came back, so we cannot tell what happened. */
  status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.status = status;
  }
}

/** Every call ends: with an answer, an error, or a timeout. */
async function post<T>(body: unknown, seconds: number): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/rebooking-service", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(seconds * 1000),
    });
  } catch (e) {
    throw new ServiceError(
      (e as Error).name === "TimeoutError"
        ? "The rebooking service took too long to answer."
        : "The rebooking service could not be reached.",
      null,
    );
  }
  const answer = await res.json().catch(() => null);
  if (!res.ok || !answer)
    throw new ServiceError(
      answer?.error ?? `The rebooking service answered with an error (${res.status}).`,
      res.status,
    );
  return answer;
}

export const getQueue = () => post<{ demo: boolean; bookings: PageBooking[] }>({ action: "queue" }, 20);
export const getSuggestion = (booking_id: string) => post<{ page_row: PageBooking }>({ booking_id }, 60);
export const sendConfirm = (c: {
  booking_id: string;
  suggestion_id: number;
  ticks: string[];
  approved_by: string;
  seconds: number;
}) => post<{ suggestion_status: SuggestionStatus }>({ action: "confirm", ...c }, 20);
