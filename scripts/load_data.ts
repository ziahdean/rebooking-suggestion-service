// Usage: npm run load -- <cancelled bookings.csv> <seat availability.csv> [--dry-run]
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env. Safe to run again.
// Prints counts only: no passenger data and no keys.
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { checkRows, SPECS, type ParseResult, type Source } from "./rows.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const files = args.filter((a) => !a.startsWith("--"));
if (files.length !== 2) {
  console.error("Usage: npm run load -- <cancelled bookings.csv> <seat availability.csv> [--dry-run]");
  process.exit(1);
}
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dryRun && (!url || !key)) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add them to .env in the repo root (never commit it).",
  );
  process.exit(1);
}

async function api(
  path: string,
  method: string,
  body?: unknown,
  prefer = "return=minimal",
): Promise<Response> {
  const headers: Record<string, string> = {
    apikey: key!,
    "Content-Type": "application/json",
    Prefer: prefer,
  };
  if (key!.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    // Error details can quote row values, so print only the code and message.
    const e = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new Error(
      `${method} ${path.split("?")[0]} failed: ${res.status} ${e.code ?? ""} ${e.message ?? ""}`,
    );
  }
  return res;
}

async function countRows(table: string): Promise<number> {
  const res = await api(`${table}?select=loaded_at&limit=1`, "GET", undefined, "count=exact");
  return Number(res.headers.get("content-range")?.split("/")[1]);
}

async function save(source: Source, file: string, r: ParseResult): Promise<void> {
  const loadedAt = new Date().toISOString();
  if (r.rows.length) {
    await api(
      `${source}?on_conflict=${SPECS[source].key.join(",")}`,
      "POST",
      r.rows.map((row) => ({ ...row, loaded_at: loadedAt })),
      "resolution=merge-duplicates,return=minimal",
    );
    // Flights missing from the newest file must not stay on offer.
    if (source === "open_seat_availability") {
      await api(`${source}?loaded_at=lt.${encodeURIComponent(loadedAt)}`, "DELETE");
    }
  }
  await api(`rejected_rows?source_table=eq.${source}`, "DELETE");
  if (r.rejected.length) {
    await api(
      "rejected_rows",
      "POST",
      r.rejected.map((x) => ({ ...x, source_table: source, file_name: basename(file) })),
    );
  }
}

// Check both files before writing anything.
const jobs = (["cancelled_bookings", "open_seat_availability"] as const).map((source, i) => ({
  source,
  file: files[i],
  result: checkRows(source, readFileSync(files[i], "utf8")),
}));

for (const { source, file, result } of jobs) {
  if (!dryRun) await save(source, file, result);
  console.log(`\n${source}${dryRun ? " (dry run, nothing saved)" : ""}`);
  console.log(`  rows read:     ${result.read}`);
  console.log(
    `  rows loaded:   ${dryRun ? 0 : result.rows.length}${dryRun ? ` (${result.rows.length} would load)` : ` (table now holds ${await countRows(source)})`}`,
  );
  console.log(`  rows rejected: ${result.rejected.length}`);
  for (const x of result.rejected) console.log(`    line ${x.line_number}: ${x.reason}`);
  const column = source === "open_seat_availability" ? "departure_datetime" : "scheduled_departure";
  const last = result.rows
    .map((row) => String(row[column]))
    .sort()
    .at(-1);
  console.log(`  last ${column}: ${last ?? "none"}`);
}
