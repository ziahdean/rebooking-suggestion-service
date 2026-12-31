# Agent Rebooking Assistant

Helps a contact center agent rebook passengers whose flights were cancelled by the November 2026 Denver storm. The repo has the rebooking service and the page agents use. **The assistant only suggests. Confirm records the agent's decision. Nothing here books a flight.**

![The family of four confirmed, labelled split_party_confirm](docs/family-of-four-confirmed.png)

*The family of four's suggestion, confirmed. This is the local demo with invented passengers. See also [the same booking opened](docs/family-of-four-opened.png).*

| Item | Where |
|---|---|
| Minutes readout | [Agent minutes readout](https://docs.google.com/document/d/1MVnVt-6KOC3Okwf8SSGRY-3kEd0Pz7Zk3AAMaVl-zEU/edit?usp=drivesdk) (Google Doc, anyone with the link) |
| Rules the suggestions follow | [SPEC.md](SPEC.md) |
| Run it on your computer | [Run the page](#run-the-page) |
| Values you need | [Environment values](#environment-values) |

## The agent page

One screen: the waiting list on the left, the opened booking on the right.

| Status | What the agent sees | What Confirm does |
|---|---|---|
| `ready_to_confirm` | One flight, everyone seated together | Records the decision |
| `split_party_confirm` | Who sits on which flight or in which rows | Works only after the agent ticks that the party agrees |
| `no_option_found` | "No flight met the rules," the closest flights, and a draft message for a lead | Records the handoff to a lead |

- **On load:** one call reads every waiting booking, newest cancellation first. Rows without a suggestion then ask the model, two at a time. The opened booking goes first.
- **Confirm in a row** opens the booking first. Once it is open, either Confirm button records it.
- **Before saving**, the service checks the flights again. If the seats are gone, nothing is saved and the row gets a new suggestion.
- **Outside the waiver**, the agent must also tick that the passenger agreed to any fare difference.
- **If the model does not answer**, the row shows the first option in the rules, says so, and offers to ask again.
- **The clock** starts when a booking is first opened and stops at Confirm. The page lists each time, and the database keeps it in `open_to_confirm_seconds`.

## Run the page

You need Node 22.18 or later. Run `npm install` first.

**Demo, no keys:** real service code, an in-memory database, invented passengers and a stand-in for the model.

```bash
npm run demo
```

**Live, using the deployed service:** put `SUPABASE_URL` and `SERVICE_SECRET` in `.env`, then:

```bash
npm start
```

**Live, with the service on your computer too:** fill in every value in `.env`, including `SERVICE_URL=http://127.0.0.1:8787`, then run these in two terminals:

```bash
npm run service
npm start
```

Open http://127.0.0.1:5173. The page server adds the service secret, so it never reaches the browser. It answers only this computer. There is no agent login yet, so do not put the page on a public address.

## Environment values

Names only. Real values go in `.env` or Supabase secrets, never in the repo.

| Name | For |
|---|---|
| `SUPABASE_URL` | The Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | Loading data, and running the service locally |
| `SERVICE_SECRET` | Letting the page call the service |
| `SERVICE_URL` | Optional. A local service instead of the deployed one |
| `OPENROUTER_API_KEY` | The model |
| `OPENROUTER_MODEL` | Optional. The model id or ids |
| `AS_OF` | The date the service treats as now: `2026-11-18T00:00:00` for this data |

## Working with Claude Code

**The key instruction for the page:**

> Build the React page and run it. You will have to handle (ready_to_confirm, split_party_confirm, no_option_found) and you should know where the opened booking's details show up.

**What was changed:** the first version of the service seated a party of four 2 + 2 in separate rows on one flight. That was rejected because the acceptance criteria say three sit together on the three-seat flight and the fourth takes another flight. The rule is S9 in [SPEC.md](SPEC.md).

## How the service works

1. Code finds the usable flights and builds the seating options (`service/flights.ts`, `service/seating.ts`).
2. A free OpenRouter model picks one option from that list (`service/model.ts`). It never sees passenger names.
3. Code checks the answer. If it is invalid or the call fails, the first option is used and the result says so.
4. The suggestion is saved with the status "needs agent confirmation."

If nothing fits, the model is not called. The result is "no flight works" with a draft summary for a lead.

| Folder | Contents |
|---|---|
| `page/` | The agent page (React) |
| `service/` | The Supabase Edge Function `suggest-rebooking` (TypeScript) |
| `service/tests/` | Tests, using invented data only |
| `scripts/` | The CSV load script, the demo, and ways to run or call the service |
| `supabase/` | Database migrations and function settings. `config.toml` points to `service/index.ts`. |

## Set up the live service

Keys never go in this repo, and CSV files are ignored by Git.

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

3. Copy `.env.example` to `.env` and fill in `SUPABASE_SERVICE_ROLE_KEY` and `SERVICE_SECRET`.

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

## Requests

`POST /functions/v1/suggest-rebooking` with the header `x-service-secret`.

```json
{ "booking_id": "BKG-10023", "adults": 2, "children": 2 }
```

`adults` and `children` are optional and must add up to the party size. The data files do not say who is a child, so without them seating is marked provisional and the child rules (S3, S4) are left for the agent to check.

The page uses two more, on the same address: `{ "action": "queue" }` for the waiting list, and `{ "action": "confirm", ... }` to record a decision.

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
- **Seats already confirmed:** seats given to confirmed bookings are taken off the counts in the file. If you load a newer file that already allows for them, they are counted twice.
- **Same seats offered twice:** each result warns about other bookings. The view `suggestion_seat_conflicts` shows the current picture for all bookings.
- **Privacy:** agent notes go to the model with the passenger's name removed. Free models may keep what they are sent.
- **Access:** Supabase's login check is off for this function. The `x-service-secret` header is the only gate.
