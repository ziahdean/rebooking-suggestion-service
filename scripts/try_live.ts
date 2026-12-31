// Usage: npm run try -- BKG-10023 [BKG-10050 ...]   Add --full for the whole answer.
// Calls the deployed function. Needs SUPABASE_URL and SERVICE_SECRET in .env.
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
const args = process.argv.slice(2);
const ids = args.filter((a) => !a.startsWith("--"));
const { SUPABASE_URL: url, SERVICE_SECRET: secret } = process.env;
if (!ids.length) throw new Error("Give at least one booking ID.");
if (!url || !secret) throw new Error("Missing SUPABASE_URL or SERVICE_SECRET in .env.");

for (const booking_id of ids) {
  const res = await fetch(`${url}/functions/v1/suggest-rebooking`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-service-secret": secret },
    body: JSON.stringify({ booking_id }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  if (!args.includes("--full")) delete body.options;
  console.log(`\n=== ${booking_id} (HTTP ${res.status})\n${JSON.stringify(body, null, 2)}`);
}
