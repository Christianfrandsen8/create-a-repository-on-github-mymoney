-- Ejendomsskat on the home: facts only, every estimate is worked out in the app (src/ejendomsskat.js).
-- Since 2024 grundskyld and ejendomsværdiskat on an owner-occupied home are collected through each
-- owner's forskudsopgørelse, i.e. deducted from the wages (A-skat), each owner paying their share;
-- the rest (e.g. rottebekæmpelse) is still charged through the kommune's ejendomsskattebillet,
-- which the budget account pays. Shown in the Ejendomsskat card under Household spending, and
-- counted in the average monthly husleje.
--
-- ejendomsskat: what a document says is owed, one row per property, year, owner, post and document
--   ejendom             which home, e.g. 'Hjem' (one name per property)
--   aar                 the year the tax is for, e.g. 2025
--   ejer                'Christian' or 'Janne' for one owner's share; 'Fælles' for the whole home
--   post                the line: 'Grundskyld', 'Ejendomsværdiskat', 'Rottebekæmpelse', ...
--   kilde_type          'årsopgørelse' (final, over the wages), 'forskudsopgørelse' (planned, over the
--                       wages) or 'billet' (the ejendomsskattebillet, paid from the budget account)
--   start_periode       the first day the amount covers, e.g. 2025-11-01 in the takeover year. Empty = 1 January.
--   slut_periode        the last day the amount covers, e.g. when the home is sold. Empty = 31 December.
--   beloeb              kr for the period
--   grundlag            the tax base on the document (beskatningsgrundlag), optional
--   kilde               the document, e.g. 'Årsopgørelse 2025'
--
-- ejendomsvurdering: the valuations. A valuation has 2 values that are not added together:
--   ejendomsvaerdi gives ejendomsværdiskat, grundvaerdi gives grundskyld.
--   vurderingsaar       the valuation's year, e.g. 2022
--   status              'foreløbig' or 'endelig' (a year can have both)
--   skatteaar           the tax year it is used for (optional), e.g. 2024
--
-- ejendomsejer: who owns what share from when (the calculation: base × promille × days ÷ 360 × share).
--   ejer, andel (0–1), fra (takeover day), til (optional, e.g. a sale)
--
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

-- The first version had one row per year and owner with a column per tax; it was never filled.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ejendomsskat' and column_name = 'ejendomsvaerdiskat') then
    if exists (select 1 from public.ejendomsskat) then
      raise exception 'ejendomsskat still has rows in the old format: move them to the long format first';
    end if;
    drop table public.ejendomsskat;
  end if;
end $$;

create table if not exists public.ejendomsskat (
  id             uuid primary key default gen_random_uuid(),
  ejendom        text not null default 'Hjem',
  aar            int not null check (aar between 2000 and 2100),
  ejer           text not null default 'Fælles' check (ejer in ('Fælles', 'Christian', 'Janne')),
  post           text not null check (length(trim(post)) > 0),
  kilde_type     text not null default 'årsopgørelse' check (kilde_type in ('årsopgørelse', 'forskudsopgørelse', 'billet')),
  start_periode  date,
  slut_periode   date,
  beloeb         numeric(12, 2) not null check (beloeb >= 0),
  grundlag       numeric(14, 0) check (grundlag >= 0),
  kilde          text,
  note           text,
  oprettet       timestamptz not null default now(),
  check (start_periode is null or extract(year from start_periode) = aar),
  check (slut_periode is null or extract(year from slut_periode) = aar),
  check (start_periode is null or slut_periode is null or start_periode <= slut_periode)
);

-- The second version had `opkraeves` (loen/billet) and `skoen` (estimates stored): now the kind of
-- document, and no estimates in the database.
alter table public.ejendomsskat add column if not exists kilde_type text not null default 'årsopgørelse';
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ejendomsskat' and column_name = 'opkraeves') then
    update public.ejendomsskat set kilde_type = case
      when opkraeves = 'billet' then 'billet'
      when kilde ilike 'forskud%' then 'forskudsopgørelse'
      else 'årsopgørelse' end;
    alter table public.ejendomsskat drop column opkraeves;
  end if;
end $$;
alter table public.ejendomsskat drop column if exists skoen;
alter table public.ejendomsskat drop constraint if exists ejendomsskat_kilde_type_check;
alter table public.ejendomsskat add constraint ejendomsskat_kilde_type_check check (kilde_type in ('årsopgørelse', 'forskudsopgørelse', 'billet'));
alter table public.ejendomsskat drop constraint if exists ejendomsskat_ejendom_aar_ejer_post_key;
create unique index if not exists ejendomsskat_ejendom_aar_ejer_post_kilde_key on public.ejendomsskat (ejendom, aar, ejer, post, kilde_type);

alter table public.ejendomsskat enable row level security;
drop policy if exists "members only" on public.ejendomsskat;
create policy "members only" on public.ejendomsskat
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

create table if not exists public.ejendomsvurdering (
  id              uuid primary key default gen_random_uuid(),
  ejendom         text not null default 'Hjem',
  vurderingsaar   int not null check (vurderingsaar between 2000 and 2100),
  status          text not null default 'endelig' check (status in ('foreløbig', 'endelig')),
  ejendomsvaerdi  numeric(14, 0) check (ejendomsvaerdi >= 0),
  grundvaerdi     numeric(14, 0) check (grundvaerdi >= 0),
  skatteaar       int check (skatteaar between 2000 and 2100),
  kilde           text,
  note            text,
  oprettet        timestamptz not null default now(),
  unique (ejendom, vurderingsaar, status)
);

alter table public.ejendomsvurdering drop column if exists skoen;

alter table public.ejendomsvurdering enable row level security;
drop policy if exists "members only" on public.ejendomsvurdering;
create policy "members only" on public.ejendomsvurdering
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

create table if not exists public.ejendomsejer (
  id        uuid primary key default gen_random_uuid(),
  ejendom   text not null default 'Hjem',
  ejer      text not null check (ejer in ('Christian', 'Janne')),
  andel     numeric(6, 4) not null check (andel > 0 and andel <= 1),
  fra       date not null,
  til       date,
  oprettet  timestamptz not null default now(),
  unique (ejendom, ejer, fra),
  check (til is null or til >= fra)
);

alter table public.ejendomsejer enable row level security;
drop policy if exists "members only" on public.ejendomsejer;
create policy "members only" on public.ejendomsejer
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
