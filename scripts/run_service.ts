// Usage: npm run service. Runs the service locally against Supabase and OpenRouter, using .env.
import { existsSync } from "node:fs";
import { supabaseDb } from "../service/db.ts";
import { DEFAULT_MODEL } from "../service/model.ts";
import { serve } from "./serve.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const env = process.env;
const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "OPENROUTER_API_KEY", "SERVICE_SECRET"].filter(
  (n) => !env[n],
);
if (missing.length) {
  console.error(`Missing in .env: ${missing.join(", ")}`);
  process.exit(1);
}
await serve(
  {
    serviceSecret: env.SERVICE_SECRET,
    asOf: env.AS_OF,
    model: { apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL || DEFAULT_MODEL, fetch },
    db: supabaseDb(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!),
  },
  8787,
);
console.log(
  "Service running at http://127.0.0.1:8787. Set SERVICE_URL=http://127.0.0.1:8787 in .env, then run npm start.",
);
