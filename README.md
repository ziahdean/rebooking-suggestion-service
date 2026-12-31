# Agent Rebooking Assistant

Helps contact center agents rebook passengers whose flights were cancelled by the November 2026 Denver storm. Agents get a waiting list with a suggested rebooking for each party, based on open seats and the waiver rules.

It suggests and the agent decides. **Confirm** records the decision; nothing here books a flight.

![The waiting list, with a party of four just confirmed](docs/family-of-four-confirmed.png)

*The local demo, with invented passengers. See also [an opened booking](docs/family-of-four-opened.png).*

**Built with** TypeScript, React, a Supabase Edge Function, Postgres, and free models through OpenRouter.

## Try it

You need Node 22.18 or later. The demo needs no keys: it runs the real service code against an in-memory Postgres, with a stand-in for the model.

```bash
npm install
npm run demo
```

Then open http://127.0.0.1:5173.

`npm test` runs the tests, and `npm run check` checks the types.

## How it works

1. **Code finds the options.** It filters flights by route, date and status, then works out every allowed way to seat the party.
2. **A model picks one.** It chooses from that list and gives a reason. It never sees the passenger name field, and names are removed from agent notes.
3. **Code checks the answer.** If the model fails, or names a flight that isn't on the list, the first option is used and the page says so.
4. **The agent confirms.** The database checks the seats again under a lock, so two agents can't confirm the last seat twice.

If no flight fits, the model isn't called. The agent gets a draft message to hand the booking to a lead.

| Status | Meaning | Before Confirm works |
|---|---|---|
| `ready_to_confirm` | Everyone sits together on one flight | |
| `split_party_confirm` | The party is split across flights or rows | The party agrees to the split |
| `no_option_found` | No flight fits the rules | |

Bookings outside the waiver also need the passenger's yes to any fare difference. Very large parties and splits over three or more flights need the name of a lead.

The rules come from the [Rebooking Assistant Spec](https://github.com/ziahdean/rebooking-assistant-spec/blob/main/REBOOKING_SPEC.md) and [SPEC.md](SPEC.md). Codes such as `S5` in the code and tests refer to them.

## Code

| Folder | Contents |
|---|---|
| `page/` | The agent page |
| `service/` | The `suggest-rebooking` Edge Function and its tests |
| `scripts/` | The demo, the CSV loader, and ways to run or call the service |
| `supabase/` | Database migrations and function settings |

## Design choices

- **Seats together:** the source file gives only the largest block of adjacent seats. Any other group is marked "agent must check seat map."
- **Fares outside the waiver:** both fares are shown without a difference, because the source files don't say whether they are per person or per booking.
- **Incomplete data:** a CSV row is loaded whole or rejected with a reason. A blank seat count is never read as zero.
- **Overlapping offers:** a suggestion doesn't hold seats, so the page warns when waiting bookings are offered more seats than a flight has.
- **Time to confirm:** the page times each booking from first opening it to Confirm. See the [agent minutes readout](https://docs.google.com/document/d/1MVnVt-6KOC3Okwf8SSGRY-3kEd0Pz7Zk3AAMaVl-zEU/edit?usp=drivesdk).

## Limits

- There is no agent login. The page server runs on your own computer and adds the service secret there, so don't put it on a public address.
- Free models may keep what they are sent, including agent notes.
- Confirmed seats are taken off the counts in the loaded file. Loading a newer file that already allows for them counts them twice.

## Run it live

<details>
<summary>Set up Supabase, load the data and deploy</summary>

1. Create the tables:

   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```

2. Copy `.env.example` to `.env` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SERVICE_SECRET`.

3. Load the two CSV files. Add `--dry-run` to check them without saving.

   ```bash
   npm run load -- path/to/cancelled_bookings.csv path/to/seat_availability.csv
   ```

4. In Supabase, under **Edge Functions > Secrets**, add:

   | Name | Value |
   |---|---|
   | `SERVICE_SECRET` | A long random value of at least 24 characters, the same as in `.env` |
   | `OPENROUTER_API_KEY` | Your OpenRouter key |
   | `AS_OF` | `2026-11-18T00:00:00`, the date to treat as now. Without it the real date is used, and suggestions stop after 23 November 2026. |
   | `OPENROUTER_MODEL` | Optional. Up to three model names ending in `:free`, separated by commas |

5. Deploy the function, then start the page:

   ```bash
   npx supabase functions deploy suggest-rebooking
   npm start
   ```

Opening the page asks for a suggestion for every waiting booking that has none, and saves each one.

To run the service locally too, fill in every value in `.env`, set `SERVICE_URL=http://127.0.0.1:8787`, and run `npm run service` in a second terminal.

</details>

<details>
<summary>Call the service directly</summary>

Send a `POST` to `/functions/v1/suggest-rebooking` with the header `x-service-secret`. Supabase's own login check is off for this function, so the secret is the only gate.

```json
{ "booking_id": "BKG-10023", "adults": 2, "children": 2 }
```

`adults` and `children` are optional and must add up to the party size. Without them, seating is marked provisional and the agent checks that every child sits with an adult.

`npm run try -- BKG-10023` does the same from the command line. The page also uses `{ "action": "queue" }` and `{ "action": "confirm", ... }`.

</details>

## Working with Claude Code

This project was built with Claude Code. The key instruction for the page was:

> Build the React page and run it. You will have to handle (ready_to_confirm, split_party_confirm, no_option_found) and you should know where the opened booking's details show up.

The first version seated a party of four as 2 + 2 in separate rows on one flight. That was rejected, because the acceptance criteria put three together on the three-seat flight and the fourth on another. That became rule S9 in [SPEC.md](SPEC.md).
