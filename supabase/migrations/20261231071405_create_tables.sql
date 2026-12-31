-- Departure and arrival times are airport-local, so they use timestamp WITHOUT time zone.

create table public.cancelled_bookings (
  booking_id                    text primary key,
  party_size                    integer not null check (party_size > 0),
  lead_passenger_name           text not null,
  cancelled_flight_no           text not null,
  origin_airport                text not null check (origin_airport ~ '^[A-Z]{3}$'),
  destination_airport           text not null check (destination_airport ~ '^[A-Z]{3}$'),
  scheduled_departure           timestamp without time zone not null,
  cancellation_time             timestamp without time zone not null,
  fare_class                    text not null check (fare_class in ('Wanna Get Away', 'Wanna Get Away Plus', 'Anytime', 'Business Select')),
  fare_paid_usd                 numeric(10,2) not null check (fare_paid_usd >= 0),
  waiver_eligible               boolean not null,
  onward_connection_flight_no   text,
  has_checked_bags              boolean not null,
  needs_wheelchair_assist       boolean not null,
  travels_with_infant           boolean not null,
  loyalty_tier                  text not null,
  hotel_voucher_issued          boolean not null,
  earliest_acceptable_departure timestamp without time zone not null,
  agent_note                    text,
  loaded_at                     timestamptz not null default now()
);
comment on column public.cancelled_bookings.lead_passenger_name is 'Personal data. Never sent to the model or returned by the service.';
comment on column public.cancelled_bookings.fare_paid_usd is 'Per person or per booking is not confirmed (spec OQ3).';

create table public.open_seat_availability (
  flight_no               text not null,
  origin_airport          text not null check (origin_airport ~ '^[A-Z]{3}$'),
  destination_airport     text not null check (destination_airport ~ '^[A-Z]{3}$'),
  departure_datetime      timestamp without time zone not null,
  arrival_datetime        timestamp without time zone not null,
  aircraft_type           text not null,
  open_seats_total        integer not null check (open_seats_total >= 0),
  open_seats_adjacent_max integer not null check (open_seats_adjacent_max >= 0),
  fare_class_open         text not null,
  base_fare_usd           numeric(10,2) not null check (base_fare_usd >= 0),
  flight_status           text not null check (flight_status in ('scheduled', 'delayed', 'cancelled')),
  weather_risk_flag       boolean not null,
  loaded_at               timestamptz not null default now(),
  primary key (flight_no, departure_datetime),
  check (open_seats_adjacent_max <= open_seats_total)
);
create index open_seat_availability_route_idx
  on public.open_seat_availability (origin_airport, destination_airport, departure_datetime);

create table public.rejected_rows (
  id           bigint generated always as identity primary key,
  source_table text not null check (source_table in ('cancelled_bookings', 'open_seat_availability')),
  file_name    text not null,
  line_number  integer not null,
  reason       text not null,
  raw_row      jsonb not null,
  loaded_at    timestamptz not null default now(),
  unique (source_table, line_number)
);
comment on column public.rejected_rows.raw_row is 'The row as read, without the passenger name.';

-- One row per run, so history is kept. The newest row per booking is the live one.
create table public.rebooking_suggestions (
  id                  bigint generated always as identity primary key,
  booking_id          text not null references public.cancelled_bookings (booking_id),
  outcome             text not null check (outcome in ('suggested', 'no flight works')),
  status              text not null default 'needs agent confirmation'
                      check (status in ('needs agent confirmation', 'confirmed by agent', 'declined by agent')),
  chosen_option_id    text,
  chosen_option       jsonb,
  runner_up_option_id text,
  runner_up_option    jsonb,
  options             jsonb not null default '[]',
  offered_flights     jsonb not null default '[]',
  seating_provisional boolean not null default false,
  needs_lead_approval boolean not null default false,
  chosen_by           text not null check (chosen_by in ('model', 'fallback', 'none')),
  model_name          text,
  fallback_reason     text,
  reason              text not null,
  fare_result         jsonb not null,
  flags               jsonb not null default '[]',
  agent_must_confirm  jsonb not null default '[]',
  seat_warnings       jsonb not null default '[]',
  draft_notes         jsonb not null default '[]',
  handoff             jsonb,
  created_at          timestamptz not null default now(),
  check ((outcome = 'suggested') = (chosen_option_id is not null)),
  check ((chosen_by = 'fallback') = (fallback_reason is not null))
);
create index rebooking_suggestions_latest_idx on public.rebooking_suggestions (booking_id, id desc);

-- Locked from the start; the next migration sets the grants.
alter table public.cancelled_bookings     enable row level security;
alter table public.open_seat_availability enable row level security;
alter table public.rejected_rows          enable row level security;
alter table public.rebooking_suggestions  enable row level security;
