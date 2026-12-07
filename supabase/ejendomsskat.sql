-- Ejendomsskat on the home, one row per property and year, from the ejendomsskattebillet
-- (TastSelv → Ejendomme → Ejendomsskattebillet). Shown in the Ejendomsskat card under Household
-- spending, and counted in the average monthly husleje (src/ejendomsskat.js).
--
--   ejendom             which home, e.g. 'Hjem' (one name per property)
--   aar                 the year the tax is for, e.g. 2026
--   grundskyld          kr for the year: tax to the kommune on the land value (grundværdi). For an
--                       ejerlejlighed, its share of the land. Billed by the kommune, usually in two
--                       rates (January and July) or monthly.
--   ejendomsvaerdiskat  kr for the year: tax to the state on the property value (ejendomsværdi).
--                       Part of the owners' forskudsopgørelse, so it is paid through their salaries
--                       (A-skat), split between the owners; it never shows on the budget account.
--   ejendomsvaerdi      the valuation's ejendomsværdi the tax is worked out from (optional)
--   grundvaerdi         the valuation's grundværdi (optional)
--   skoen               true for an estimate (shown with ≈)
--   kilde               where the figures come from, e.g. 'Ejendomsskattebillet 2026'
--
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.ejendomsskat (
  id                  uuid primary key default gen_random_uuid(),
  ejendom             text not null default 'Hjem',
  aar                 int not null check (aar between 2000 and 2100),
  grundskyld          numeric(12, 2) not null default 0 check (grundskyld >= 0),
  ejendomsvaerdiskat  numeric(12, 2) not null default 0 check (ejendomsvaerdiskat >= 0),
  ejendomsvaerdi      numeric(14, 0) check (ejendomsvaerdi >= 0),
  grundvaerdi         numeric(14, 0) check (grundvaerdi >= 0),
  skoen               boolean not null default false,
  kilde               text,
  note                text,
  oprettet            timestamptz not null default now(),
  unique (ejendom, aar)
);

alter table public.ejendomsskat enable row level security;

drop policy if exists "members only" on public.ejendomsskat;
create policy "members only" on public.ejendomsskat
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
