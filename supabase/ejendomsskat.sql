-- Ejendomsskat on the home, per property, year and owner. Since 2024 both taxes on an owner-occupied
-- home are collected through each owner's forskudsopgørelse, i.e. deducted from the wages (A-skat),
-- each owner paying their share; the ejendomsskattebillet only bills the kommune's remaining fees
-- (e.g. rottebekæmpelse), which the budget account pays. Shown in the Ejendomsskat card under
-- Household spending, and counted in the average monthly husleje (src/ejendomsskat.js).
--
--   ejendom             which home, e.g. 'Hjem' (one name per property)
--   aar                 the year the tax is for, e.g. 2026
--   ejer                'Christian' or 'Janne' for one owner's share from their forskudsopgørelse
--                       (or årsopgørelse); 'Fælles' for the whole home (e.g. from the
--                       ejendomsskattebillet). A year with owner rows uses those, else its Fælles row.
--   start_periode       the first day the figures cover, when not the whole year: e.g. 2025-11-01 in the
--                       year the home was taken over (the årsopgørelse then has the tax from that day).
--                       Empty = 1 January.
--   slut_periode        the last day the figures cover, e.g. when the home is sold. Empty = 31 December.
--   grundskyld          kr for the year: tax to the kommune on the land value (grundværdi)
--   ejendomsvaerdiskat  kr for the year: tax to the state on the property value (ejendomsværdi)
--   ejendomsvaerdi      the valuation's ejendomsværdi the tax is worked out from (optional)
--   grundvaerdi         the valuation's grundværdi (optional)
--   skoen               true for an estimate (shown with ≈)
--   kilde               where the figures come from, e.g. 'Forskudsopgørelse 2026'
--
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.ejendomsskat (
  id                  uuid primary key default gen_random_uuid(),
  ejendom             text not null default 'Hjem',
  aar                 int not null check (aar between 2000 and 2100),
  ejer                text not null default 'Fælles' check (ejer in ('Fælles', 'Christian', 'Janne')),
  start_periode       date,
  slut_periode        date,
  grundskyld          numeric(12, 2) not null default 0 check (grundskyld >= 0),
  ejendomsvaerdiskat  numeric(12, 2) not null default 0 check (ejendomsvaerdiskat >= 0),
  ejendomsvaerdi      numeric(14, 0) check (ejendomsvaerdi >= 0),
  grundvaerdi         numeric(14, 0) check (grundvaerdi >= 0),
  skoen               boolean not null default false,
  kilde               text,
  note                text,
  oprettet            timestamptz not null default now(),
  unique (ejendom, aar, ejer)
);

-- Added after the first version: the owner, part of the key.
alter table public.ejendomsskat add column if not exists ejer text not null default 'Fælles';
alter table public.ejendomsskat drop constraint if exists ejendomsskat_ejer_check;
alter table public.ejendomsskat add constraint ejendomsskat_ejer_check check (ejer in ('Fælles', 'Christian', 'Janne'));
alter table public.ejendomsskat drop constraint if exists ejendomsskat_ejendom_aar_key;
create unique index if not exists ejendomsskat_ejendom_aar_ejer_key on public.ejendomsskat (ejendom, aar, ejer);
-- Added after: the period covered (part of a year). An earlier version had only `fra`.
alter table public.ejendomsskat add column if not exists start_periode date;
alter table public.ejendomsskat add column if not exists slut_periode date;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ejendomsskat' and column_name = 'fra') then
    update public.ejendomsskat set start_periode = fra where start_periode is null and fra is not null;
    alter table public.ejendomsskat drop column fra;
  end if;
end $$;
alter table public.ejendomsskat drop constraint if exists ejendomsskat_periode_check;
alter table public.ejendomsskat add constraint ejendomsskat_periode_check check (
  (start_periode is null or extract(year from start_periode) = aar)
  and (slut_periode is null or extract(year from slut_periode) = aar)
  and (start_periode is null or slut_periode is null or start_periode <= slut_periode));

alter table public.ejendomsskat enable row level security;

drop policy if exists "members only" on public.ejendomsskat;
create policy "members only" on public.ejendomsskat
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
