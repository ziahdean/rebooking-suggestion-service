# Rules

The suggestions follow the [Rebooking Assistant Spec](https://github.com/ziahdean/rebooking-assistant-spec/blob/main/REBOOKING_SPEC.md). Codes in the code and tests, such as F4 or S5, refer to it.

This file adds what the Agent Rebooking Page acceptance criteria changed. Where the two differ, this file wins.

## S9: a party of four when the largest block is three

- It applies when no flight can seat all four together, and at least one flight that passes F1 to F5 has a largest block of exactly three.
- Three passengers, including the lead passenger, sit together on that flight. If several flights qualify, the earliest comes first.
- The fourth passenger takes a different flight that also passes F1 to F5 and has an open seat. The one closest in time comes first.
- It replaces step 2 of S1 and S5 for this case only. S3 and S4 still apply: a child never travels without one of the party's adults.
- If all four could share another flight in separate rows, the page shows that flight for a lead to decide.
- If no second flight exists, the usual order in S1 applies.

## Suggestion status

| Status | When |
|---|---|
| `ready_to_confirm` | Everyone sits together on one flight |
| `split_party_confirm` | The party is split, over flights or over rows on one flight |
| `no_option_found` | No flight that passes the rules has enough suitable seats |

## Confirm

- Confirm records the agent's decision. It does not book.
- A split needs the party's yes. A booking outside the waiver needs the passenger's yes to any fare difference. Three or more flights, or seven or more people, need the name of a lead.
- The service checks status, departure, route and seats again before it saves.
- A booking can be confirmed once.
