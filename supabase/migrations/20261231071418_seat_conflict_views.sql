-- The newest suggestion for each booking.
create view public.latest_suggestions with (security_invoker = true) as
select distinct on (booking_id) id, booking_id, outcome, status, offered_flights, created_at
from public.rebooking_suggestions
order by booking_id, id desc;

-- Flights offered to more than one booking. Suggestions reserve nothing, so this is a warning only.
create view public.suggestion_seat_conflicts with (security_invoker = true) as
select f.flight_no,
       f.departure_datetime,
       count(*)                                          as bookings_offered,
       sum(f.seats)                                      as seats_offered,
       max(a.open_seats_total)                           as open_seats_total,
       sum(f.seats) > max(a.open_seats_total)            as more_offered_than_open,
       array_agg(s.booking_id order by s.booking_id)     as booking_ids
from public.latest_suggestions s
cross join lateral jsonb_to_recordset(s.offered_flights)
  as f(flight_no text, departure_datetime timestamp, seats integer)
left join public.open_seat_availability a
  on a.flight_no = f.flight_no and a.departure_datetime = f.departure_datetime
where s.outcome = 'suggested' and s.status <> 'declined by agent'
group by f.flight_no, f.departure_datetime
having count(*) > 1;

revoke all on public.latest_suggestions, public.suggestion_seat_conflicts from public, anon, authenticated;
grant select on public.latest_suggestions, public.suggestion_seat_conflicts to service_role;
