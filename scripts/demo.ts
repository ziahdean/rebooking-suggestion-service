// Usage: npm run demo [-- <cancelled bookings.csv> <seat availability.csv>]
// Runs the page and the real service with no keys. The database is in memory, and a stand-in replaces the
// OpenRouter model. Without files it uses invented bookings. For looking at the page, not for the acceptance run.
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { bookings, flights } from "./demo_data.ts";
import { localDb } from "./local_db.ts";
import { checkRows } from "./rows.ts";
import { serve } from "./serve.ts";

const files = process.argv.slice(2);
const read = (i: number, table: "cancelled_bookings" | "open_seat_availability") =>
  checkRows(table, readFileSync(files[i], "utf8")).rows;
const { db } =
  files.length === 2
    ? await localDb(read(0, "cancelled_bookings"), read(1, "open_seat_availability"))
    : await localDb(bookings, flights);

const standIn = (async (_url: string, init: RequestInit) => {
  await new Promise((r) => setTimeout(r, Number(process.env.DEMO_DELAY_MS ?? 400)));
  const { options } = JSON.parse(JSON.parse(String(init.body)).messages[1].content);
  const parts = options[0].flights.map(
    (f: any) => `${f.group_sizes.reduce((a: number, b: number) => a + b, 0)} on ${f.flight_no}`,
  );
  const content = JSON.stringify({
    option_id: options[0].option_id,
    reason: `Demo stand-in, not a model answer: first option in the seating order, ${parts.join(" and ")}.`,
  });
  return Response.json({ model: "demo stand-in", choices: [{ message: { content } }] });
}) as unknown as typeof fetch;

const secret = crypto.randomUUID();
await serve(
  {
    serviceSecret: secret,
    asOf: "2026-11-18T00:00:00",
    db,
    demo: true,
    model: { apiKey: "demo", model: "demo/stand-in:free", fetch: standIn },
  },
  8787,
);
Object.assign(process.env, { SERVICE_URL: "http://127.0.0.1:8787", SERVICE_SECRET: secret });
const vite = await createServer();
await vite.listen();
console.log("Demo page:");
vite.printUrls();
