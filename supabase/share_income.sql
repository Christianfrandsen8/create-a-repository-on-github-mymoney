-- Share income realised outside the accounts the app follows, for the 27% limit on share income.
--
-- The limit (79,400 DKK in 2026, per person) is shared by all of a person's share income in a year.
-- The app adds Demant sales (from demant_transactions) and the accounts' own trades by itself; this
-- table is for everything else: a sale or dividend at another bank, an old fund, and so on.
--
--   owner   Christian or Janne (share income is personal; Joint does not apply)
--   date    the day it was realised; the year it counts in comes from this date
--   amount  share income in DKK: a gain or dividend positive, a loss negative
--
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.share_income (
  id          uuid primary key default gen_random_uuid(),
  owner       text not null check (owner in ('Christian', 'Janne')),
  date        date not null,
  source      text not null check (length(trim(source)) > 0),
  amount      numeric(14, 2) not null,
  note        text,
  created_at  timestamptz not null default now()
);

create index if not exists share_income_owner_date_idx on public.share_income (owner, date);

alter table public.share_income enable row level security;

drop policy if exists "members only" on public.share_income;
create policy "members only" on public.share_income
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
