import type { Flight, Group, Option, OptionFlight, OptionType, Travellers } from "./types.ts";

export const MAX_PER_TYPE = 10;
const LEAD_PARTY_SIZE = 7;

/** One way to seat a party: flights[i] carries groups of the sizes in sizes[i]. */
interface Plan {
  flights: Flight[];
  sizes: number[][];
}

/** Every way to write n as a sum of parts no larger than max, largest part first. */
function partitions(n: number, max: number): number[][] {
  if (n === 0) return [[]];
  const out: number[][] = [];
  for (let part = Math.min(n, max); part >= 1; part--) {
    for (const rest of partitions(n - part, part)) out.push([part, ...rest]);
  }
  return out;
}

/** Can any subset of sizes add up to between low and high? */
function subsetBetween(sizes: number[], low: number, high: number): boolean {
  let sums = new Set([0]);
  for (const s of sizes) sums = new Set([...sums, ...[...sums].map((x) => x + s)]);
  return [...sums].some((x) => x >= low && x <= high);
}

/**
 * Groupings that could exist on a flight. The file gives the total and the largest block only,
 * so the groups outside that block must fit in the seats outside it.
 */
function groupings(n: number, f: Flight): number[][] {
  const total = f.open_seats_total,
    block = f.open_seats_adjacent_max;
  if (n > total || block < 1) return [];
  return partitions(n, block).filter((sizes) => subsetBetween(sizes, n - (total - block), block));
}

const singles = (p: Plan) => p.sizes.flat().filter((s) => s === 1).length;
const groupCount = (p: Plan) => p.sizes.flat().length;
const spread = (p: Plan) => Math.max(...p.sizes.flat()) - Math.min(...p.sizes.flat());

/** Nobody alone first (S5), then fewer groups, then the most even. */
function better(a: Plan, b: Plan): number {
  return singles(a) - singles(b) || groupCount(a) - groupCount(b) || spread(a) - spread(b);
}

/** S3 and S4: every group needs an adult, so a party cannot have more groups than adults. */
function adultsAllow(p: Plan, partySize: number, t: Travellers | null): boolean {
  if (!t || t.children === 0 || partySize === 1) return true;
  return groupCount(p) <= t.adults;
}

function combinations<T>(items: T[], k: number, from = 0): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  for (let i = from; i <= items.length - k; i++) {
    for (const rest of combinations(items, k - 1, i + 1)) out.push([items[i], ...rest]);
  }
  return out;
}

/** The best way to put n people on exactly these flights, or null. */
function bestPlan(flights: Flight[], n: number, travellers: Travellers | null): Plan | null {
  let best: Plan | null = null;
  const walk = (i: number, left: number, sizes: number[][]) => {
    if (i === flights.length) {
      const plan = { flights, sizes };
      if (left === 0 && adultsAllow(plan, n, travellers) && (!best || better(plan, best) < 0)) best = plan;
      return;
    }
    const others = flights.length - i - 1;
    for (let here = left - others; here >= 1; here--) {
      for (const g of groupings(here, flights[i])) walk(i + 1, left - here, [...sizes, g]);
    }
  };
  walk(0, n, []);
  return best;
}

/**
 * Split party rule from the acceptance criteria (SPEC.md, S9). It replaces S1 step 2 and S5 for a party of
 * four when the largest block is three: three sit together there, and the fourth takes another flight,
 * the one that leaves closest in time.
 */
function threePlusOne(pool: Flight[], travellers: Travellers | null): Plan[] {
  const time = (f: Flight) => Date.parse(`${f.departure_datetime}Z`);
  return pool
    .filter((f) => f.open_seats_adjacent_max === 3)
    .flatMap((three) =>
      pool
        .filter((f) => f !== three && f.open_seats_total >= 1)
        .sort((a, b) => Math.abs(time(a) - time(three)) - Math.abs(time(b) - time(three)))
        .slice(0, 3)
        .map((one): Plan => ({ flights: [three, one], sizes: [[3], [1]] }))
        .filter((p) => adultsAllow(p, 4, travellers)),
    );
}

const firstDeparture = (p: Plan) => p.flights[0].departure_datetime;

function byDeparture(a: Plan, b: Plan): number {
  const key = (p: Plan) => p.flights.map((f) => f.departure_datetime + f.flight_no).join();
  return key(a).localeCompare(key(b));
}

/** S5: drop plans that leave someone alone when another plan of the same type does not. */
function noOneAloneIfAvoidable(plans: Plan[]): Plan[] {
  const even = plans.filter((p) => singles(p) === 0);
  return even.length ? even : plans;
}

function toOption(
  plan: Plan,
  type: OptionType,
  partySize: number,
  travellers: Travellers | null,
  id: string,
): Option {
  // Deal one adult to each group, then children, then the remaining adults.
  const count = groupCount(plan);
  let children = travellers?.children ?? 0;
  let adultsToDeal = travellers ? Math.min(count, travellers.adults) : 0;

  const flights: OptionFlight[] = plan.flights.map((f, i) => ({
    flight_no: f.flight_no,
    departure_datetime: f.departure_datetime,
    arrival_datetime: f.arrival_datetime,
    delayed: f.flight_status === "delayed",
    weather_risk: f.weather_risk_flag,
    fare_class_open: f.fare_class_open,
    base_fare_usd: f.base_fare_usd,
    open_seats_total: f.open_seats_total,
    open_seats_adjacent_max: f.open_seats_adjacent_max,
    confirmed_seats: f.confirmed_seats ?? 0,
    seats_needed: plan.sizes[i].reduce((a, b) => a + b, 0),
    groups: plan.sizes[i].map((size, g): Group => {
      const seats =
        g === 0 ? (size === 1 ? "single seat" : "shown together in the file") : "agent must check seat map";
      if (!travellers) {
        const who =
          partySize === 1
            ? "The passenger"
            : `${size} of ${partySize} travellers${i === 0 && g === 0 ? ", including the lead passenger" : ""}. The agent agrees who with the party.`;
        return { size, who, adults: null, children: null, seats };
      }
      let adults = adultsToDeal > 0 ? 1 : 0;
      adultsToDeal -= adults;
      const kids = Math.min(size - adults, children);
      children -= kids;
      adults = size - kids;
      const part = (c: number, one: string, many: string) => (c ? [`${c} ${c === 1 ? one : many}`] : []);
      return {
        size,
        who: [...part(adults, "adult", "adults"), ...part(kids, "child", "children")].join(" and "),
        adults,
        children: kids,
        seats,
      };
    }),
  }));

  return {
    option_id: id,
    type,
    flights,
    needs_lead_approval: flights.length >= 3 || partySize >= LEAD_PARTY_SIZE, // S6, S7
    check_seat_map: flights.some((f) => f.groups.some((g) => g.seats === "agent must check seat map")),
  };
}

/**
 * Seating options in the order of S1. `flights` must already pass the flight rules and be sorted.
 * A later type is built only when the earlier split types do not work. When the whole party can
 * sit together, a split is kept only if it leaves sooner, so the agent can compare both (S2, OQ7).
 */
export function seatingOptions(
  flights: Flight[],
  partySize: number,
  travellers: Travellers | null = null,
): Option[] {
  const single = flights
    .map((f) => bestPlan([f], partySize, travellers))
    .filter((p): p is Plan => p !== null);
  const together = single.filter((p) => groupCount(p) === 1).sort(byDeparture);
  const groups: [OptionType, Plan[]][] = [["all_together", together]];

  if (partySize > 1) {
    // Once everyone fits together, a split is worth showing only if it leaves sooner.
    const isSooner = (departure: string) => !together.length || departure < firstDeparture(together[0]);
    const split =
      partySize === 4
        ? threePlusOne(
            flights.filter((f) => isSooner(f.departure_datetime)),
            travellers,
          )
        : [];
    const separate = split.length
      ? []
      : noOneAloneIfAvoidable(single.filter((p) => groupCount(p) > 1 && isSooner(firstDeparture(p))));
    if (split.length) {
      // Already in S9 order: earliest three-seat flight, then the closest flight for the fourth.
      groups.push(["two_flights", split]);
    } else if (separate.length) {
      groups.push(["same_flight_separate_rows", separate.sort(byDeparture)]);
    } else {
      const pool = flights.filter((f) => isSooner(f.departure_datetime));
      for (let k = 2; k <= Math.min(partySize, pool.length); k++) {
        const plans = combinations(pool, k)
          .map((c) => bestPlan(c, partySize, travellers))
          .filter((p): p is Plan => p !== null);
        if (!plans.length) continue;
        groups.push([
          k === 2 ? "two_flights" : "three_or_more_flights",
          noOneAloneIfAvoidable(plans).sort(byDeparture),
        ]);
        break;
      }
    }
  }

  const options: Option[] = [];
  for (const [type, plans] of groups) {
    for (const plan of plans.slice(0, MAX_PER_TYPE)) {
      options.push(toOption(plan, type, partySize, travellers, `OPT-${options.length + 1}`));
    }
  }
  return options;
}

/** All of the party on one flight in separate rows, soonest first. Shown beside a split over two flights. */
export function sameFlightAlternative(flights: Flight[], partySize: number): Option | null {
  const plans = flights
    .map((f) => bestPlan([f], partySize, null))
    .filter((p): p is Plan => p !== null && groupCount(p) > 1);
  const [plan] = noOneAloneIfAvoidable(plans);
  return plan ? toOption(plan, "same_flight_separate_rows", partySize, null, "ALT") : null;
}

/** What to show next to the chosen option: together beside a split and the reverse, else the next in order. */
export function runnerUp(options: Option[], chosen: Option): Option | null {
  const others = options.filter((o) => o.option_id !== chosen.option_id);
  const isTogether = chosen.type === "all_together";
  return others.find((o) => (o.type === "all_together") !== isTogether) ?? others[0] ?? null;
}
