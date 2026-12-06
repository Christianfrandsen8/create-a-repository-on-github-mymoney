-- Airbnb: bookings, the monthly earnings report and the listing's reviews.
--
-- Creates or changes:
--   table  public.airbnb_bookings   one row per reservation (or adjustment) from Airbnb's CSV export
--   table  public.airbnb_months     Airbnb's earnings report per month and listing (older years
--                                   without booking details); months with bookings use those instead
--   table  public.airbnb_reviews    the listing's rating and number of reviews, typed in now and then
--   check  public.csv_imports.kind  also allows 'airbnb', so the original CSV is kept like other imports
--
-- Listings (the app's ids):
--   norrebro  Janne's flat on Nørrebro, 2022–2025, owned 100% by Janne
--   home      Our Home ♥️ on Østerbro, from 2026, owned 50/50
-- Ownership splits the income and the yearly deduction in the Tax tab (src/airbnb.js).
--
-- Amounts are DKK and follow Airbnb's own columns:
--   gross     what the guest paid for the stay (Bruttoindtjening), cleaning fee included
--   fee       Airbnb's service fee taken from it (Servicegebyr), positive
--   cleaning  the cleaning fee part of gross (Rengøringsgebyr)
--   payout    what Airbnb pays out (Beløb) = gross − fee
-- Guest names are not stored.
--
-- Run after supabase/schema.sql (needs public.is_household_member() and csv_imports). Safe to run again.

create table if not exists public.airbnb_bookings (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,               -- Airbnb's confirmation code; adjustments: code-type-date
  kind          text not null default 'booking' check (kind in ('booking', 'adjustment')),
  listing       text not null check (listing in ('norrebro', 'home')),
  listing_name  text,                               -- as Airbnb calls the listing
  payout_date   date not null,                      -- the month it counts in comes from this date
  booked_on     date,
  check_in      date,
  check_out     date,
  nights        integer not null default 0 check (nights >= 0),
  gross         numeric(12, 2) not null default 0,
  fee           numeric(12, 2) not null default 0 check (fee >= 0),
  cleaning      numeric(12, 2) not null default 0 check (cleaning >= 0),
  payout        numeric(12, 2) not null default 0,
  currency      text not null default 'DKK' check (currency ~ '^[A-Z]{3}$'),
  source        text not null default 'csv' check (source in ('csv', 'manual')),
  import_id     uuid references public.csv_imports (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists airbnb_bookings_listing_date_idx on public.airbnb_bookings (listing, payout_date);

create table if not exists public.airbnb_months (
  id          uuid primary key default gen_random_uuid(),
  listing     text not null check (listing in ('norrebro', 'home')),
  month       date not null check (extract(day from month) = 1),   -- first day of the month
  gross       numeric(12, 2) not null default 0,
  fees        numeric(12, 2) not null default 0 check (fees >= 0),
  payout      numeric(12, 2) not null default 0,
  created_at  timestamptz not null default now(),
  constraint airbnb_months_unique unique (listing, month)
);

create table if not exists public.airbnb_reviews (
  id          uuid primary key default gen_random_uuid(),
  listing     text not null default 'home' check (listing in ('norrebro', 'home')),
  date        date not null,
  rating      numeric(3, 2) not null check (rating between 1 and 5),
  count       integer not null check (count >= 0),
  created_at  timestamptz not null default now(),
  constraint airbnb_reviews_unique unique (listing, date)
);

alter table public.airbnb_bookings enable row level security;
alter table public.airbnb_months   enable row level security;
alter table public.airbnb_reviews  enable row level security;

drop policy if exists "members only" on public.airbnb_bookings;
create policy "members only" on public.airbnb_bookings
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.airbnb_months;
create policy "members only" on public.airbnb_months
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.airbnb_reviews;
create policy "members only" on public.airbnb_reviews
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- Keep the original Airbnb CSV with the other imports (storage bucket csv-imports).
alter table public.csv_imports drop constraint if exists csv_imports_kind_check;
alter table public.csv_imports add constraint csv_imports_kind_check
  check (kind in ('transactions', 'holdings', 'airbnb'));
