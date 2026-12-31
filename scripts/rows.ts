// Reads CSV text and checks every row. A row is loaded whole or rejected with a reason.
// Nothing is guessed: a blank seat count is a missing value, not zero.

export type Kind = "text" | "airport" | "time" | "count" | "money" | "bool" | readonly string[];
export type Source = "cancelled_bookings" | "open_seat_availability";
interface Spec {
  key: string[];
  optional: string[];
  columns: Record<string, Kind>;
}

const FARES = ["Wanna Get Away", "Wanna Get Away Plus", "Anytime", "Business Select"] as const;

export const SPECS: Record<Source, Spec> = {
  cancelled_bookings: {
    key: ["booking_id"],
    optional: ["onward_connection_flight_no", "agent_note"],
    columns: {
      booking_id: "text",
      party_size: "count",
      lead_passenger_name: "text",
      cancelled_flight_no: "text",
      origin_airport: "airport",
      destination_airport: "airport",
      scheduled_departure: "time",
      cancellation_time: "time",
      fare_class: FARES,
      fare_paid_usd: "money",
      waiver_eligible: "bool",
      onward_connection_flight_no: "text",
      has_checked_bags: "bool",
      needs_wheelchair_assist: "bool",
      travels_with_infant: "bool",
      loyalty_tier: "text",
      hotel_voucher_issued: "bool",
      earliest_acceptable_departure: "time",
      agent_note: "text",
    },
  },
  open_seat_availability: {
    key: ["flight_no", "departure_datetime"],
    optional: [],
    columns: {
      flight_no: "text",
      origin_airport: "airport",
      destination_airport: "airport",
      departure_datetime: "time",
      arrival_datetime: "time",
      aircraft_type: "text",
      open_seats_total: "count",
      open_seats_adjacent_max: "count",
      fare_class_open: FARES,
      base_fare_usd: "money",
      flight_status: ["scheduled", "delayed", "cancelled"],
      weather_risk_flag: "bool",
    },
  },
};

export type Value = string | number | boolean | null;
export interface Rejected {
  line_number: number;
  reason: string;
  raw_row: Record<string, unknown>;
}
export interface ParseResult {
  read: number;
  rows: Record<string, Value>[];
  rejected: Rejected[];
}

/** Quoted fields, doubled quotes and line breaks inside quotes are supported. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [],
    cell = "",
    quoted = false,
    line = 1,
    start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.length > 1 || cells[0].trim() !== "") out.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") {
      cells.push(cell);
      cell = "";
    } else if (c === "\n") {
      endRow();
      start = line;
    } else if (c !== "\r") cell += c;
  }
  if (cell !== "" || cells.length) endRow();
  return out;
}

/** Accepts 2026-11-18T06:00 and 2026-11-18T06:00:00. Refuses offsets, partial times and impossible dates. */
export function localTime(v: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/.exec(v);
  if (!m) return null;
  const t = `${m[1]}T${m[2]}:${m[3] ?? "00"}`;
  const d = new Date(`${t}Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 19) === t ? t : null;
}

function convert(v: string, kind: Kind): Value | undefined {
  if (typeof kind !== "string") return kind.includes(v) ? v : undefined;
  switch (kind) {
    case "text":
      return v;
    case "airport":
      return /^[A-Z]{3}$/.test(v) ? v : undefined;
    case "time":
      return localTime(v) ?? undefined;
    case "count":
      return /^\d+$/.test(v) ? Number(v) : undefined;
    // Money stays text so no cents are lost on the way to numeric(10,2).
    case "money":
      return /^\d+(\.\d{1,2})?$/.test(v) ? v : undefined;
    case "bool":
      return v === "true" ? true : v === "false" ? false : undefined;
  }
}

export function checkRows(source: Source, text: string): ParseResult {
  const spec = SPECS[source];
  const names = Object.keys(spec.columns);
  const [header, ...body] = parseCsv(text);
  const found = header?.cells.map((c) => c.trim()) ?? [];
  const missing = names.filter((n) => !found.includes(n));
  if (missing.length) throw new Error(`${source}: missing columns ${missing.join(", ")}`);

  const rows: Record<string, Value>[] = [];
  const rejected: Rejected[] = [];
  const seen = new Set<string>();

  for (const { line, cells } of body) {
    if (cells.length !== found.length) {
      // Columns may have shifted, so a booking row could hold the name anywhere. Keep only the ID.
      const raw =
        source === "cancelled_bookings"
          ? { [found[0]]: cells[0] }
          : Object.fromEntries(cells.map((c, i) => [found[i] ?? `extra_${i}`, c]));
      rejected.push({
        line_number: line,
        reason: `incomplete or malformed row: ${cells.length} of ${found.length} columns`,
        raw_row: raw,
      });
      continue;
    }
    const raw = Object.fromEntries(found.map((n, i) => [n, cells[i].trim()]));
    const row: Record<string, Value> = {};
    const problems: string[] = [];
    for (const n of names) {
      if (raw[n] === "") {
        row[n] = null;
        if (!spec.optional.includes(n)) problems.push(`${n} is blank`);
        continue;
      }
      const value = convert(raw[n], spec.columns[n]);
      if (value === undefined) problems.push(`${n} is not valid`);
      else row[n] = value;
    }
    if (row.party_size === 0) problems.push("party_size is zero");
    if (Number(row.open_seats_adjacent_max ?? 0) > Number(row.open_seats_total ?? Infinity)) {
      problems.push("open_seats_adjacent_max is more than open_seats_total");
    }
    const key = spec.key.map((k) => row[k]).join("|");
    if (!problems.length && seen.has(key)) problems.push(`duplicate ${spec.key.join(" + ")}`);
    if (problems.length) {
      const { lead_passenger_name: _name, ...safe } = raw;
      rejected.push({ line_number: line, reason: problems.join("; "), raw_row: safe });
      continue;
    }
    seen.add(key);
    rows.push(row);
  }
  return { read: body.length, rows, rejected };
}
