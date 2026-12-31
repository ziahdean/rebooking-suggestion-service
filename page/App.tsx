import { useEffect, useMemo, useRef, useState } from "react";
import {
  sendConfirm,
  ServiceError,
  type OptionFlight,
  type PageBooking,
  type SuggestionStatus,
} from "./service.ts";
import { Details } from "./Details.tsx";
import { clock, seatDemand, seating, when } from "./format.ts";
import { Status, STATUSES } from "./Status.tsx";
import { useWaitingList } from "./useWaitingList.ts";

interface Done {
  id: string;
  name: string;
  party: number;
  status: SuggestionStatus;
  flights: string[];
  seconds: number;
}

const flightLine = (f: OptionFlight, party: number) =>
  `${f.flight_no}, ${when(f.departure_datetime)}, ${f.seats_needed} of ${party}`;

function SuggestedCell({ b, asking, failed }: { b: PageBooking; asking: boolean; failed: boolean }) {
  const s = b.suggestion;
  if (!s)
    return (
      <span className="muted">
        {asking ? "Asking the model" : failed ? "Could not get a suggestion" : "Waiting for a suggestion"}
      </span>
    );
  if (!s.option) return <span>No flight met the rules</span>;
  const split = s.option.flights.length > 1;
  return (
    <>
      {s.option.flights.map((f) => (
        <div key={f.flight_no + f.departure_datetime}>
          <span className="nowrap">
            <strong className="flight-no">{f.flight_no}</strong> {when(f.departure_datetime)}
          </span>
          {split && (
            <span className="nowrap">
              {" "}
              ({f.seats_needed} of {b.party_size})
            </span>
          )}
          {f.delayed && (
            <>
              {" "}
              <span className="tag">Delayed</span>
            </>
          )}
        </div>
      ))}
      {seating(s.option) && <div className="small">{seating(s.option)}</div>}
    </>
  );
}

export function App() {
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useWaitingList(openId);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"" | SuggestionStatus>("");
  const [ticks, setTicks] = useState<Set<string>>(new Set());
  const [lead, setLead] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<Done[]>([]);
  const [now, setNow] = useState(Date.now());
  /** The open-to-confirm clock starts the first time a booking is opened and keeps running if it is closed. */
  const openedAt = useRef(new Map<string, number>());
  const heading = useRef<HTMLHeadingElement>(null);
  const receipt = useRef<HTMLHeadingElement>(null);

  const rows = list.rows ?? [];
  const open = rows.find((r) => r.booking_id === openId) ?? null;
  const demand = useMemo(() => seatDemand(rows), [list.rows]);
  const pending = rows.filter((r) => !r.suggestion && !list.failed.has(r.booking_id)).length;
  const fallbacks = rows.filter((r) => r.suggestion?.chosen_by === "fallback").length;
  const words = text.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (!status || r.suggestion?.suggestion_status === status) &&
      (!words ||
        `${r.booking_id} ${r.lead_passenger_name} ${r.origin_airport} ${r.destination_airport}`
          .toLowerCase()
          .includes(words)),
  );

  useEffect(() => {
    if (!openId) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [openId]);
  useEffect(() => heading.current?.focus(), [openId]);

  // A new suggestion on the open booking needs its own yes.
  const suggestionId = open?.suggestion?.suggestion_id;
  useEffect(() => setTicks(new Set()), [openId, suggestionId]);

  const show = (id: string) => {
    if (saving || id === openId) return;
    if (!openedAt.current.has(id)) openedAt.current.set(id, Date.now());
    setNow(Date.now());
    setMessage(null);
    setLead("");
    setOpenId(id);
  };
  const elapsed = open ? Math.max(0, (now - (openedAt.current.get(open.booking_id) ?? now)) / 1000) : 0;

  async function confirm() {
    const s = open?.suggestion;
    if (!open || !s || saving) return;
    const missing = s.ticks.filter((t) => !ticks.has(t.id));
    if (missing.length)
      return setMessage(missing.length === 1 ? "Tick the box above first." : "Tick the boxes above first.");
    if (s.option?.needs_lead_approval && !lead.trim()) return setMessage("Enter the lead who approved this.");
    const seconds = Math.round((Date.now() - openedAt.current.get(open.booking_id)!) / 1000);
    const finish = () => {
      setDone((d) => [
        {
          id: open.booking_id,
          name: open.lead_passenger_name,
          party: open.party_size,
          status: s.suggestion_status,
          flights: s.option?.flights.map((f) => flightLine(f, open.party_size)) ?? [],
          seconds,
        },
        ...d,
      ]);
      setOpenId(null);
      list.drop(open.booking_id);
      setTimeout(() => receipt.current?.focus());
    };
    setSaving(true);
    setMessage(null);
    try {
      await sendConfirm({
        booking_id: open.booking_id,
        suggestion_id: s.suggestion_id,
        ticks: [...ticks],
        approved_by: lead,
        seconds,
      });
      finish();
      void list.refresh();
    } catch (e) {
      const fresh = await list.refresh();
      const lost = (e as ServiceError).status === null;
      // No answer came back, but the booking has left the list: the confirmation was saved.
      if (lost && fresh && !fresh.some((r) => r.booking_id === open.booking_id)) finish();
      else setMessage((e as Error).message + (lost ? " Check the list before you try again." : ""));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="top">
        <h1>Storm rebooking</h1>
        {list.rows && (
          <p>
            <strong>{rows.length}</strong> {rows.length === 1 ? "booking" : "bookings"} waiting
            {pending > 0 && `, ${pending} still getting a suggestion`}
          </p>
        )}
        <div className="filters">
          <label>
            Find{" "}
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Booking, name or airport"
            />
          </label>
          <label>
            Status{" "}
            <select value={status} onChange={(e) => setStatus(e.target.value as SuggestionStatus)}>
              <option value="">All</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="plain" onClick={() => void list.refresh()}>
            Refresh
          </button>
        </div>
      </header>
      {list.demo && (
        <p className="band">
          Demo: the database is in memory and a stand-in replaces the model. Nothing here is live.
        </p>
      )}
      {list.error && (
        <p className="band problem" role="alert">
          {list.error} {list.rows ? "The list below may be out of date." : ""}{" "}
          <button type="button" className="plain" onClick={() => void list.refresh()}>
            Try again
          </button>
        </p>
      )}
      {fallbacks > 0 && (
        <p className="band">
          The model did not answer for {fallbacks} {fallbacks === 1 ? "booking" : "bookings"}, so the first
          option in the rules is shown. Open one to ask again.
        </p>
      )}
      <main>
        <section className="list" aria-label="Waiting bookings">
          {!list.rows ? (
            !list.error && (
              <p className="empty" role="status">
                Loading the waiting list.
              </p>
            )
          ) : !rows.length ? (
            <p className="empty">Every booking has been confirmed.</p>
          ) : !shown.length ? (
            <p className="empty">No waiting booking matches. Clear the filters to see all {rows.length}.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Party</th>
                  <th>Route</th>
                  <th className="nowrap">Can leave from</th>
                  <th>Suggested rebooking</th>
                  <th>Status</th>
                  <th>
                    <span className="hidden">Confirm</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => {
                  const isOpen = b.booking_id === openId;
                  return (
                    <tr
                      key={b.booking_id}
                      className={isOpen ? "open" : undefined}
                      onClick={() => show(b.booking_id)}
                    >
                      <td>
                        <button
                          type="button"
                          className="link"
                          aria-expanded={isOpen}
                          onClick={() => show(b.booking_id)}
                        >
                          {b.booking_id}
                        </button>
                        <div className="nowrap">{b.lead_passenger_name}</div>
                      </td>
                      <td>{b.party_size}</td>
                      <td className="nowrap">
                        {b.origin_airport} to {b.destination_airport}
                      </td>
                      <td className="nowrap">
                        {when(b.earliest_acceptable_departure)
                          .split(", ")
                          .map((t) => (
                            <div key={t}>{t}</div>
                          ))}
                      </td>
                      <td>
                        <SuggestedCell
                          b={b}
                          asking={list.asking.has(b.booking_id)}
                          failed={list.failed.has(b.booking_id)}
                        />
                      </td>
                      <td>{b.suggestion && <Status value={b.suggestion.suggestion_status} />}</td>
                      <td>
                        <button
                          type="button"
                          className="confirm"
                          disabled={!b.suggestion || saving}
                          aria-label={`Confirm ${b.booking_id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isOpen) void confirm();
                            else show(b.booking_id);
                          }}
                        >
                          Confirm
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
        <aside aria-label="Opened booking">
          {open ? (
            <Details
              key={open.booking_id}
              booking={open}
              asking={list.asking.has(open.booking_id)}
              failure={list.failed.get(open.booking_id)}
              elapsed={elapsed}
              demand={demand}
              ticks={ticks}
              heading={heading}
              lead={lead}
              onLead={setLead}
              saving={saving}
              message={message}
              onTick={(id) => {
                setMessage(null);
                setTicks((t) => (t.has(id) ? new Set([...t].filter((x) => x !== id)) : new Set(t).add(id)));
              }}
              onConfirm={() => void confirm()}
              onAsk={() => void list.ask(open.booking_id)}
              onClose={() => !saving && setOpenId(null)}
            />
          ) : openId ? (
            <p className="empty" role="status">
              {openId} is no longer on the waiting list. Another agent may have confirmed it.
            </p>
          ) : done.length ? (
            <div className="receipt" role="status">
              <h2 ref={receipt} tabIndex={-1}>
                {done[0].id} confirmed
              </h2>
              <p>
                {done[0].name}, party of {done[0].party}
              </p>
              <p>
                <Status value={done[0].status} />
              </p>
              {done[0].flights.length ? (
                <ul>
                  {done[0].flights.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              ) : (
                <p>Handed to a lead.</p>
              )}
              <p>
                {done[0].flights.length
                  ? "Your decision is recorded. Make the booking in the reservation system."
                  : "Your decision is recorded. Send the message to the lead yourself."}
              </p>
            </div>
          ) : (
            <p className="empty">
              Open a booking to see its flight, seats, waiver status and the reason for the suggestion.
            </p>
          )}
          {!open && done.length > 0 && (
            <section className="times">
              <h3>Open-to-confirm times</h3>
              <ol>
                {[...done].reverse().map((d) => (
                  <li key={d.id}>
                    <span>{d.id}</span>
                    <Status value={d.status} />
                    <span className="mono">{clock(d.seconds)}</span>
                  </li>
                ))}
              </ol>
              <p>
                Average over {done.length}:{" "}
                <span className="mono">{clock(done.reduce((n, d) => n + d.seconds, 0) / done.length)}</span>
              </p>
            </section>
          )}
        </aside>
      </main>
    </>
  );
}
