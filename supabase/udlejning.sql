-- Rental properties (udlejning): facts only, every estimate is worked out in the app.
--
-- What already has a home elsewhere and is NOT repeated here:
--   ejendom            purchase price, overtagelsesdag (koebsdato) and size; a rental is one more row,
--                      e.g. 'Østerbro'. Columns for rentals are added below.
--   laan, laan_*       the rental's loans (ejer 'Christian'), matched to their payments as for the home.
--   bank_transaktioner the rental account's postings (Jyske export).
--   ejendomsskat       the rental's grundskyld (ejendom 'Østerbro').
--   skatteopgoerelse   what was reported: rubrik 111, 117, 149 (virksomhedsskatteordningen).
--
-- New here:
--   lejemaal               one row per lease (tenants, start/end, deposit, prepaid rent, regulation terms)
--   lejeregulering         one row per rent amount from a date (the first rent and each regulation),
--                          with the nettoprisindeks used, so the next regulation can be checked
--   ejendom_prisindeks     the area's average kr/m² for sold apartments per quarter (Finans Danmark,
--                          Boligmarkedsstatistikken BM011); the app estimates the value as
--                          koebspris × latest quarter ÷ the takeover quarter
--   udlejning_kategori     a category picked by hand for a rental account posting (the app guesses
--                          the rest from the text): bank_konto + bank_noegle point at bank_transaktioner
--
-- Amounts in DKK. Run after supabase/schema.sql and supabase/ejendom.sql. Safe to run again.

-- ejendom: what a rental needs on top of the home's facts.
alter table public.ejendom add column if not exists type text not null default 'hjem';
alter table public.ejendom add column if not exists adresse text;
alter table public.ejendom add column if not exists ejer text;               -- 'Christian', 'Janne' or 'Fælles'
alter table public.ejendom add column if not exists prisomraade text;        -- e.g. '2100 København Ø', the key into ejendom_prisindeks
alter table public.ejendom add column if not exists bank_konto text;         -- the rental account's number, as in bank_transaktioner.konto_nummer
alter table public.ejendom add column if not exists skatteordning text;      -- e.g. 'VSO' (virksomhedsskatteordningen)
alter table public.ejendom add column if not exists koebsomkostninger numeric(14, 0);  -- tinglysning, advokat, gebyrer
alter table public.ejendom add column if not exists egenfinansiering numeric(14, 0);   -- own money put in at purchase
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ejendom_type_check') then
    alter table public.ejendom add constraint ejendom_type_check check (type in ('hjem', 'udlejning'));
  end if;
end $$;

create table if not exists public.lejemaal (
  id                  uuid primary key default gen_random_uuid(),
  ejendom             text not null references public.ejendom (ejendom) on update cascade,
  lejere              text not null,                     -- names as on the contract
  start_dato          date not null,
  slut_dato           date,                              -- empty while it runs
  depositum           numeric(14, 2) not null default 0,
  forudbetalt_leje    numeric(14, 2) not null default 0,
  regulering          text not null default 'nettoprisindeks' check (regulering in ('nettoprisindeks', 'ingen', 'andet')),
  regulering_maaned   int check (regulering_maaned between 1 and 12),   -- the month a regulation takes effect (5 = 1 May)
  indeks_maaned       int check (indeks_maaned between 1 and 12),       -- the index month compared (3 = March to March)
  foerste_regulering  date,
  opsigelse_mdr       int,                               -- tenant's notice in months
  varmeregnskab_start date,                              -- first day of the heat/water accounting year
  kontrakt            text,                              -- the signed contract, a path in the csv-imports bucket
  note                text,
  oprettet            timestamptz not null default now(),
  check (slut_dato is null or slut_dato >= start_dato)
);

create table if not exists public.lejeregulering (
  id            uuid primary key default gen_random_uuid(),
  lejemaal_id   uuid not null references public.lejemaal (id) on delete cascade,
  gaelder_fra   date not null,
  husleje       numeric(14, 2) not null check (husleje >= 0),   -- the rent itself, a month
  aconto_varme  numeric(14, 2) not null default 0,              -- a month
  aconto_vand   numeric(14, 2) not null default 0,              -- a month
  indeks_gammel numeric(9, 2),                                  -- nettoprisindeks the last rent was set from
  indeks_ny     numeric(9, 2),                                  -- nettoprisindeks this rent is set from
  kilde         text,                                           -- e.g. 'Lejekontrakt', 'Varsel 2026'
  oprettet      timestamptz not null default now(),
  unique (lejemaal_id, gaelder_fra)
);

create table if not exists public.ejendom_prisindeks (
  omraade    text not null,                -- '2100 København Ø'
  kvartal    date not null,                -- the quarter's first day, e.g. 2023-04-01 for Q2 2023
  kr_m2      numeric(10, 0) not null check (kr_m2 > 0),
  handler    int,
  kilde      text,                         -- 'Finans Danmark BM011'
  oprettet   timestamptz not null default now(),
  primary key (omraade, kvartal),
  check (extract(day from kvartal) = 1 and extract(month from kvartal) in (1, 4, 7, 10))
);

create table if not exists public.udlejning_kategori (
  bank_konto   text not null,
  bank_noegle  text not null,
  kategori     text not null,              -- the app's rental categories (src/rental.js)
  note         text,
  oprettet     timestamptz not null default now(),
  primary key (bank_konto, bank_noegle)
);

alter table public.lejemaal enable row level security;
alter table public.lejeregulering enable row level security;
alter table public.ejendom_prisindeks enable row level security;
alter table public.udlejning_kategori enable row level security;

drop policy if exists "members only" on public.lejemaal;
create policy "members only" on public.lejemaal
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.lejeregulering;
create policy "members only" on public.lejeregulering
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.ejendom_prisindeks;
create policy "members only" on public.ejendom_prisindeks
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.udlejning_kategori;
create policy "members only" on public.udlejning_kategori
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
