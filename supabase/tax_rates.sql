-- Personal tax rates per person and income year, from each person's årsopgørelse.
--
-- Used for the tax deduction on the mortgage (rentefradrag): kommuneskat + kirkeskat of all
-- interest and contribution, plus 8% on the first 50,000 kr of negative kapitalindkomst per person
-- (both worked out in src/mortgage.js). A year with no row uses that person's latest earlier year.
--
--   owner           Christian or Janne
--   year            income year, e.g. 2025
--   kommuneskat_pct e.g. 23.39 (Copenhagen)
--   kirkeskat_pct   e.g. 0.80; 0 for someone outside the church
--
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.tax_rates (
  id               uuid primary key default gen_random_uuid(),
  owner            text not null check (owner in ('Christian', 'Janne')),
  year             int not null check (year between 2000 and 2100),
  kommuneskat_pct  numeric(6, 3) not null check (kommuneskat_pct between 0 and 100),
  kirkeskat_pct    numeric(6, 3) not null default 0 check (kirkeskat_pct between 0 and 100),
  note             text,
  created_at       timestamptz not null default now(),
  unique (owner, year)
);

alter table public.tax_rates enable row level security;

drop policy if exists "members only" on public.tax_rates;
create policy "members only" on public.tax_rates
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- Renteudgifter til realkreditinstitutter (rubrik 41) on the same årsopgørelse: the rente and
-- bidrag the lenders reported to SKAT for the year, all realkredit loans together. Facts only: the
-- Mortgage page checks the app's own rente + bidrag per person against it.
alter table public.tax_rates add column if not exists renteudgifter numeric(14, 2) check (renteudgifter >= 0);
