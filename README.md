# Rebooking Suggestion Service

Suggests one new flight option for each booking cancelled by the November 2026 Denver storm. **An agent confirms every suggestion. The service never books, holds seats or sends anything.**

Rules come from the [rebooking-assistant-spec](https://github.com/ziahdean/rebooking-assistant-spec). Codes such as F4 or S5 in the code and tests refer to it.

## How it works

1. Code finds the usable flights and builds the seating options (`service/flights.ts`, `service/seating.ts`).
2. A free OpenRouter model picks one option from that list (`service/model.ts`). It never sees passenger names.
3. Code checks the answer. If it is invalid or the call fails, the first option is used and the result says so.
4. The suggestion is saved with the status "needs agent confirmation."

If nothing fits, the model is not called. The result is "no flight works" with a draft summary for a lead.

| Folder | Contents |
|---|---|
| `service/` | The Supabase Edge Function `suggest-rebooking` (TypeScript) |
| `service/tests/` | Tests, using invented data only |
| `scripts/` | The CSV load script and a script to call the live function |
| `supabase/` | Database migrations and function settings. `config.toml` points to `service/index.ts`. |

## Setup

You need Node 22.18 or later. Keys never go in this repo, and CSV files are ignored by Git.

1. Install and test:

   ```bash
   npm install
   npm test
   ```

2. Create the tables:

   ```bash
   npx supabase login
   npx supabase link --project-ref tmrahqscvqbqqpvkbzrf
   npx supabase db push
   ```

3. Copy `.env.example` to `.env` and fill in the two blank values.

4. Load the files. Add `--dry-run` to check them without saving.

   ```bash
   npm run load -- path/to/cancelled_bookings.csv path/to/seat_availability.csv
   ```

5. In the Supabase dashboard, open **Edge Functions > Secrets** and add:

   | Name | Value |
   |---|---|
   | `OPENROUTER_API_KEY` | Your OpenRouter key |
   | `SERVICE_SECRET` | A long random value, at least 24 characters. The function refuses all requests without it. |
   | `AS_OF` | `2026-11-18T00:00:00` for this dataset. Without it the real date is used, and rule H3 stops all suggestions after 23 November 2026. |
   | `OPENROUTER_MODEL` | Optional. One to three model names separated by commas, each ending in `:free`. OpenRouter tries the next when one is busy. The defaults are in `service/model.ts`. |

6. Deploy:

   ```bash
   npx supabase functions deploy suggest-rebooking
   ```

7. Try it:

   ```bash
   npm run try -- BKG-10023
   ```

## Request

`POST /functions/v1/suggest-rebooking` with the header `x-service-secret`.

```json
{ "booking_id": "BKG-10023", "adults": 2, "children": 2 }
```

`adults` and `children` are optional and must add up to the party size. The data files do not say who is a child, so without them seating is marked provisional and the child rules (S3, S4) are left for the agent to check.

## Data loading

- Rows are loaded whole or put in `rejected_rows` with a reason. A blank seat count is rejected, not read as zero.
- Times are stored as airport-local times without a time zone.
- Loading again replaces the flights and updates the bookings.
- All tables have Row Level Security on and no public access.

## Choices to know about

- **Splits:** when the whole party can sit together, a split is listed only if it leaves sooner (S1, S2).
- **Nobody alone (S5):** a split that leaves one person alone is dropped if another flight allows a more even split, even if that flight is later.
- **Seat map:** the file gives only the largest block of seats. Any other group is marked "agent must check seat map."
- **Fares outside the waiver:** both fares are shown but no difference is worked out, because the files do not say if they are per person or per booking (OQ3).
- **Waiver line in notes:** uses the booking ID, because the files have no separate confirmation number (OQ9).
- **Same seats offered twice:** each result warns about other bookings. The view `suggestion_seat_conflicts` shows the current picture for all bookings.
- **Privacy:** agent notes go to the model with the passenger's name removed. Free models may keep what they are sent.
- **Access:** Supabase's login check is off for this function. The `x-service-secret` header is the only gate.
