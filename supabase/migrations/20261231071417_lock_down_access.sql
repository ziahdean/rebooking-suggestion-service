-- No policies exist, so anon and authenticated can read and write nothing.
-- Only the server-side service role (load script and Edge Function) has access.
revoke all on public.cancelled_bookings, public.open_seat_availability,
              public.rejected_rows, public.rebooking_suggestions
  from public, anon, authenticated;

grant select, insert, update, delete
  on public.cancelled_bookings, public.open_seat_availability,
     public.rejected_rows, public.rebooking_suggestions
  to service_role;
