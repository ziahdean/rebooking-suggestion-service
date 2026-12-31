import { useState, type RefObject } from "react";
import type { Option, OptionFlight, PageBooking, PageSuggestion } from "./service.ts";
import { clock, people, readable, seating, when } from "./format.ts";
import { Status } from "./Status.tsx";

interface Props {
  booking: PageBooking;
  asking: boolean;
  failure: string | undefined;
  elapsed: number;
  demand: Map<string, { bookings: number; seats: number }>;
  ticks: Set<string>;
  onTick(id: string): void;
  lead: string;
  onLead(v: string): void;
  saving: boolean;
  message: string | null;
  onConfirm(): void;
  onAsk(): void;
  onClose(): void;
  heading: RefObject<HTMLHeadingElement | null>;
}

function CopyText({ title, text, button }: { title: string; text: string; button: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <section>
      <h3>{title}</h3>
      <pre>{text}</pre>
      <button type="button" className="plain" onClick={copy}>
        {copied ? "Copied" : button}
      </button>
    </section>
  );
}

function whoSits(b: PageBooking, o: Option, f: OptionFlight, i: number): string {
  if (b.party_size === 1) return b.lead_passenger_name;
  if (o.type === "all_together") return `All ${b.party_size}, seated together`;
  if (o.flights.length === 1)
    return `All ${b.party_size} on this flight, in rows of ${f.groups.map((g) => g.size).join(" + ")}`;
  const together = f.groups.length === 1 && f.seats_needed > 1 ? ", seated together" : "";
  if (i === 0)
    return `${people(f.seats_needed)}${together}, including ${b.lead_passenger_name} (lead passenger)`;
  return `${f.seats_needed === 1 && b.party_size === 4 ? "The fourth passenger" : people(f.seats_needed)}${together}`;
}

function FlightCard({
  b,
  o,
  f,
  i,
  demand,
}: {
  b: PageBooking;
  o: Option;
  f: OptionFlight;
  i: number;
  demand: Props["demand"];
}) {
  const want = demand.get(`${f.flight_no}|${f.departure_datetime}`);
  return (
    <section className="flight" aria-label={`Flight ${f.flight_no}`}>
      <div className="flight-top">
        <strong className="flight-no">{f.flight_no}</strong>
        <span>
          {b.origin_airport} to {b.destination_airport}
        </span>
        {f.delayed && <span className="tag">Delayed</span>}
        {f.weather_risk && <span className="tag">Weather risk</span>}
      </div>
      <p className="who">{whoSits(b, o, f, i)}</p>
      <dl className="facts">
        <div>
          <dt>Departs</dt>
          <dd>{when(f.departure_datetime)}</dd>
        </div>
        <div>
          <dt>Lands</dt>
          <dd>{when(f.arrival_datetime)}</dd>
        </div>
        <div>
          <dt>Open seats</dt>
          <dd>{f.open_seats_total}</dd>
        </div>
        <div>
          <dt>Most side by side</dt>
          <dd>{f.open_seats_adjacent_max}</dd>
        </div>
      </dl>
      {f.confirmed_seats > 0 && (
        <p className="small">
          {f.confirmed_seats} more already confirmed for other bookings. Check the seat map for seats
          together.
        </p>
      )}
      {want && want.seats > f.open_seats_total && (
        <p className="small">
          {want.bookings} waiting bookings are offered this flight: {want.seats} seats for{" "}
          {f.open_seats_total} open. The first confirmed gets them.
        </p>
      )}
    </section>
  );
}

function Fare({ b, s }: { b: PageBooking; s: PageSuggestion }) {
  const fare = s.fare_result;
  return (
    <section>
      <h3>Waiver and fare</h3>
      <p>
        <span className={`waiver ${b.waiver_eligible ? "on" : "off"}`}>
          waiver_eligible: {String(b.waiver_eligible)}
        </span>
      </p>
      <p>{fare.summary}</p>
      {!b.waiver_eligible && (
        <>
          <p>
            Paid ${b.fare_paid_usd.toFixed(2)}. New fare{" "}
            {(fare.new_flights ?? [])
              .map((n: any) => `$${n.base_fare_usd.toFixed(2)} on ${n.flight_no}`)
              .join(", ") || "not known"}
            . {fare.before_quoting}
          </p>
          <p>{fare.change_fee}</p>
        </>
      )}
    </section>
  );
}

function Reason({ s, onAsk }: { s: PageSuggestion; onAsk(): void }) {
  if (s.chosen_by === "fallback") {
    return (
      <section className="notice">
        <h3>The model did not answer</h3>
        <p>
          This is the first option in the seating rules. {s.fallback_reason && `Cause: ${s.fallback_reason}.`}
        </p>
        <button type="button" className="plain" onClick={onAsk}>
          Ask the model again
        </button>
      </section>
    );
  }
  return (
    <section>
      <h3>Why this suggestion</h3>
      <p className="reason">{s.reason}</p>
      <p className="small">From {s.model_name}</p>
    </section>
  );
}

function Suggestion(p: Props & { s: PageSuggestion }) {
  const { booking: b, s } = p;
  // These are shown in their own place on this page, so they are not repeated in the checks.
  const checks = s.agent_must_confirm.filter(
    (t) =>
      !/^(The right booking|The party agrees|The passenger|The final booking|The saved note|Mark each|\d+ seat)/.test(
        t,
      ),
  );
  const flags = s.flags.filter((f) => f.type !== "agent_note");

  if (!s.option) {
    return (
      <>
        <section className="notice">
          <h3>No flight met the rules for this booking</h3>
          <p>
            No open flight from {b.origin_airport} to {b.destination_airport} on or after{" "}
            {when(b.earliest_acceptable_departure)} has enough suitable seats for {people(b.party_size)}.
          </p>
          {s.handoff?.closest_options.length ? (
            <>
              <p>Closest flights that meet every rule except seats:</p>
              <ul>
                {s.handoff.closest_options.map((c) => (
                  <li key={c}>{readable(c)}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>There are no close options either.</p>
          )}
          <p>
            Send this booking to a {s.handoff?.send_to ?? "Lead"}. Confirm records that you are handing it
            over. It does not send the message.
          </p>
        </section>
        <Fare b={b} s={s} />
        {s.handoff && (
          <CopyText
            title={`Draft message for the ${s.handoff.send_to}`}
            text={readable(s.handoff.draft)}
            button="Copy message"
          />
        )}
      </>
    );
  }

  const alt = s.same_flight_alternative;
  return (
    <>
      {s.option.flights.map((f, i) => (
        <FlightCard
          key={f.flight_no + f.departure_datetime}
          b={b}
          o={s.option!}
          f={f}
          i={i}
          demand={p.demand}
        />
      ))}
      <Reason s={s} onAsk={p.onAsk} />
      <Fare b={b} s={s} />
      {(flags.length > 0 || b.agent_note) && (
        <section>
          <h3>About this party</h3>
          {b.agent_note && <p>Note: {b.agent_note}</p>}
          <ul>
            {flags.map((f) => (
              <li key={f.type}>{f.detail}</li>
            ))}
          </ul>
        </section>
      )}
      {alt && (
        <section>
          <h3>If they want to share a flight</h3>
          <p>
            {alt.flights[0].flight_no}, {when(alt.flights[0].departure_datetime)}, could take all{" "}
            {b.party_size} in {seating(alt)}. This page cannot confirm it. Ask a lead.
          </p>
        </section>
      )}
      {checks.length > 0 && (
        <section>
          <h3>Check before you confirm</h3>
          <ul>
            {checks.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      )}
      {s.draft_notes.map((n) => (
        <CopyText
          key={n.flight_no}
          title={`Draft booking note, ${n.flight_no}`}
          text={readable(n.text)}
          button="Copy note"
        />
      ))}
    </>
  );
}

export function Details(p: Props) {
  const { booking: b } = p;
  const s = b.suggestion;
  return (
    <div className="details">
      <header>
        <div>
          <h2 ref={p.heading} tabIndex={-1}>
            {b.booking_id}
          </h2>
          <p>
            {b.lead_passenger_name}, party of {b.party_size}, {b.origin_airport} to {b.destination_airport}
          </p>
          <p className="small">
            Can leave from {when(b.earliest_acceptable_departure)}. Cancelled flight {b.cancelled_flight_no}.
          </p>
        </div>
        <button type="button" className="plain" onClick={p.onClose}>
          Close
        </button>
      </header>
      <div className="details-body">
        {s ? (
          <>
            <p>
              <Status value={s.suggestion_status} />
            </p>
            <Suggestion {...p} s={s} />
          </>
        ) : p.asking ? (
          <p role="status">Asking the model for a suggestion. This can take up to a minute.</p>
        ) : p.failure ? (
          <section className="notice" role="alert">
            <h3>No suggestion yet</h3>
            <p>{p.failure}</p>
            <button type="button" className="plain" onClick={p.onAsk}>
              Try again
            </button>
          </section>
        ) : (
          <p role="status">This booking is next in line for a suggestion.</p>
        )}
      </div>
      <footer>
        {s?.ticks.map((t) => (
          <label key={t.id} className="tick">
            <input type="checkbox" checked={p.ticks.has(t.id)} onChange={() => p.onTick(t.id)} />
            <span>{t.text}</span>
          </label>
        ))}
        {s?.option?.needs_lead_approval && (
          <label className="lead">
            Lead who approved this <input value={p.lead} onChange={(e) => p.onLead(e.target.value)} />
          </label>
        )}
        {p.message && (
          <p className="problem" role="alert">
            {p.message}
          </p>
        )}
        <div className="confirm-line">
          <button type="button" className="confirm" disabled={!s || p.saving} onClick={p.onConfirm}>
            {p.saving ? "Saving" : "Confirm"}
          </button>
          <span className="small">
            Open for <span className="mono">{clock(p.elapsed)}</span>. Confirm records your decision. It does
            not book the flight.
          </span>
        </div>
      </footer>
    </div>
  );
}
