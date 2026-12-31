// Supabase Edge Function "suggest-rebooking". It suggests and saves. It has no way to book.
import { supabaseDb } from "./db.ts";
import { handle } from "./handler.ts";
import { DEFAULT_MODEL } from "./model.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(h: (r: Request) => Promise<Response>): unknown;
};

const env = (name: string) => Deno.env.get(name);
const newKeys = env("SUPABASE_SECRET_KEYS");
const databaseKey = (newKeys && JSON.parse(newKeys).default) || env("SUPABASE_SERVICE_ROLE_KEY") || "";

Deno.serve((req) =>
  handle(req, {
    serviceSecret: env("SERVICE_SECRET"),
    asOf: env("AS_OF"),
    model: { apiKey: env("OPENROUTER_API_KEY"), model: env("OPENROUTER_MODEL") || DEFAULT_MODEL, fetch },
    db: supabaseDb(env("SUPABASE_URL")!, databaseKey),
  }),
);
