-- What the agent page needs: the waiting list, and a Confirm that is safe when two agents click at once.

alter table public.rebooking_suggestions
  add column suggestion_status text
    check (suggestion_status in ('ready_to_confirm', 'split_party_confirm', 'no_option_found')),
  add column confirmed_at timestamptz,
  add column agent_confirmations jsonb not null default '[]',
  add column approved_by text,
  add column open_to_confirm_seconds integer check (open_to_confirm_seconds >= 0);

-- A booking can be confirmed once.
create unique index rebooking_suggestions_one_confirmed_idx
  on public.rebooking_suggestions (booking_id) where status = 'confirmed by agent';

comment on column public.cancelled_bookings.lead_passenger_name is
  'Personal data. Shown to agents in the waiting list. Never sent to the model.';

-- Every booking that no agent has confirmed, with its newest suggestion.
create view public.waiting_bookings with (security_invoker = true) as
select b.booking_id, b.party_size, b.lead_passenger_name, b.cancelled_flight_no, b.origin_airport,
       b.destination_airport, b.cancellation_time, b.fare_class, b.fare_paid_usd, b.waiver_eligible,
       b.onward_connection_flight_no, b.has_checked_bags, b.needs_wheelchair_assist, b.travels_with_infant,
       b.earliest_acceptable_departure, b.agent_note,
       (select to_jsonb(s) - 'options' from public.rebooking_suggestions s
         where s.booking_id = b.booking_id order by s.id desc limit 1) as suggestion
from public.cancelled_bookings b
where not exists (select 1 from public.rebooking_suggestions c
                   where c.booking_id = b.booking_id and c.status = 'confirmed by agent');

-- Seats already given to confirmed bookings. The seat file does not know about these.
create view public.confirmed_seats with (security_invoker = true) as
select f.flight_no, f.departure_datetime, sum(f.seats)::integer as seats
from public.rebooking_suggestions s
cross join lateral jsonb_to_recordset(s.offered_flights) as f(flight_no text, departure_datetime timestamp, seats integer)
where s.status = 'confirmed by agent'
group by f.flight_no, f.departure_datetime;

-- Records the agent's decision. It rechecks every flight under a lock. It does not book anything.
create function public.confirm_suggestion(
  p_booking_id text, p_suggestion_id bigint, p_confirmations jsonb, p_approved_by text, p_seconds integer
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  b public.cancelled_bookings;
  s public.rebooking_suggestions;
  a public.open_seat_availability;
  f record;
  taken integer;
begin
  select * into b from public.cancelled_bookings where booking_id = p_booking_id for update;
  if not found then return 'not_found'; end if;
  if exists (select 1 from public.rebooking_suggestions where booking_id = p_booking_id and status = 'confirmed by agent') then
    return 'already_confirmed';
  end if;
  select * into s from public.rebooking_suggestions where booking_id = p_booking_id order by id desc limit 1;
  if s.id is distinct from p_suggestion_id then return 'changed'; end if;

  -- Same order every time, so two confirms cannot block each other forever.
  for f in
    select * from jsonb_to_recordset(s.offered_flights) as x(flight_no text, departure_datetime timestamp, seats integer)
    order by x.departure_datetime, x.flight_no
  loop
    select * into a from public.open_seat_availability
      where flight_no = f.flight_no and departure_datetime = f.departure_datetime for update;
    if not found or a.flight_status not in ('scheduled', 'delayed')
       or a.departure_datetime < b.earliest_acceptable_departure
       or a.origin_airport <> b.origin_airport or a.destination_airport <> b.destination_airport then
      return 'unavailable';
    end if;
    select coalesce(sum(c.seats), 0) into taken from public.confirmed_seats c
      where c.flight_no = f.flight_no and c.departure_datetime = f.departure_datetime;
    if a.open_seats_total - taken < f.seats then return 'unavailable'; end if;
  end loop;

  update public.rebooking_suggestions
     set status = 'confirmed by agent', confirmed_at = now(), agent_confirmations = p_confirmations,
         approved_by = p_approved_by, open_to_confirm_seconds = p_seconds
   where id = s.id;
  return 'confirmed';
end $$;

revoke all on public.waiting_bookings, public.confirmed_seats from public, anon, authenticated;
grant select on public.waiting_bookings, public.confirmed_seats to service_role;
revoke all on function public.confirm_suggestion(text, bigint, jsonb, text, integer) from public, anon, authenticated;
grant execute on function public.confirm_suggestion(text, bigint, jsonb, text, integer) to service_role;
