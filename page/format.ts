import type { Option, PageBooking } from "./service.ts";

/** "2026-11-18T14:50:00" becomes "Wed 18 Nov, 14:50". Times are local to the airport and are never shifted. */
export function when(t: string): string {
  const d = new Date(`${t.slice(0, 19)}Z`);
  const day = d
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .replace(",", "");
  return `${day}, ${t.slice(11, 16)}`;
}
/** Puts the same date style into text written by the service. */
export const readable = (text: string) => text.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/g, when);
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const people = (n: number) => `${n} ${n === 1 ? "passenger" : "passengers"}`;

export function seating(o: Option): string {
  if (o.type === "all_together") return o.flights[0].seats_needed === 1 ? "" : "seated together";
  if (o.flights.length === 1) return `separate rows, ${o.flights[0].groups.map((g) => g.size).join(" + ")}`;
  return "";
}

/** How many seats all waiting bookings are being offered on each flight. */
export function seatDemand(rows: PageBooking[]): Map<string, { bookings: number; seats: number }> {
  const m = new Map<string, { bookings: number; seats: number }>();
  for (const f of rows.flatMap((r) => r.suggestion?.option?.flights ?? [])) {
    const k = `${f.flight_no}|${f.departure_datetime}`,
      x = m.get(k) ?? { bookings: 0, seats: 0 };
    m.set(k, { bookings: x.bookings + 1, seats: x.seats + f.seats_needed });
  }
  return m;
}
