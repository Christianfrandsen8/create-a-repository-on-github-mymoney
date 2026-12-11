-- Rental properties (udlejning): facts only, in small dedicated tables, one kind of fact per table.
-- A change is a new row with a later date, never an overwrite. Every estimate and total is worked out
-- in the app (value from the price index, rent in force, deposit held, regulations, the gain on a sale).
--
-- Reused, not repeated here:
--   ejendom            one row per property (koebspris, koebsdato, areal_m2); a rental has type 'udlejning'
--   ejendomsejer       who owns what share from when (supabase/ejendomsskat.sql)
--   ejendomsskat       grundskyld per property, year and document
--   laan, laan_*       the property's loans, rates and paid terms (laan.ejendom, added here)
--   bank_transaktioner the rental account's postings (Jyske export)
--   skatteopgoerelse   what was reported (rubrik 111, 117, 149 for virksomhedsskatteordningen)
--
-- The property
--   ejendom_skatteordning   how the rental income is taxed, from a date ('VSO', 'KAO', 'personlig')
--   ejendom_bankkonto       the bank account the rental runs through, from/to
-- What the property cost (all count toward the purchase price when a gain is taxed, unless noted)
--   ejendom_tinglysning     registration fees: per document (skøde, pantebrev), base, fixed and % fee
--   ejendom_advokat         lawyer's fees
--   ejendom_gebyr           other fees: dokumentgebyr, ejerskiftegebyr, kurtage, ... (from whom, which loan)
--   ejendom_refusion        the refusionsopgørelse at takeover (+ paid, − received)
--   ejendom_forbedring      improvements after purchase (not maintenance)
-- The lease
--   lejemaal                one row per lease: tenants, dates and the contract's terms
--   lejemaal_husleje        the rent itself, kr a month from a date
--   lejemaal_aconto         aconto per type (varme, vand, el), kr a month from a date; 0 stops it
--   lejemaal_aconto_afregning  the yearly heat/water settlement with the tenant
--   lejemaal_depositum      deposit movements: + paid in, − paid back or used; held = the sum
--   lejemaal_forudbetalt    prepaid rent movements, the same way
-- Indices
--   nettoprisindeks         Danmarks Statistik's net price index per month and base (public facts)
--   ejendom_prisindeks      the area's average kr/m² for sold apartments per quarter (Finans Danmark BM011)
-- The rental account
--   udlejning_kategori      a category picked by hand for a posting (the app guesses the rest)
--
-- Amounts in DKK. Rates in percent (sats 0.6 = 0.6 %).
-- Run after supabase/schema.sql, ejendom.sql, ejendomsskat.sql and laan.sql. Safe to run again.

-- ---------------------------------------------------------------------------------------------------
-- The first draft of this file (never filled) was wide; remove its parts while they are empty.
do $$
declare c text; b boolean;
begin
  if to_regclass('public.lejeregulering') is not null then
    if exists (select 1 from public.lejeregulering) then
      raise exception 'lejeregulering has rows: move them to lejemaal_husleje / lejemaal_aconto first';
    end if;
    drop table public.lejeregulering;
  end if;
  foreach c in array array['ejer', 'bank_konto', 'skatteordning', 'koebsomkostninger', 'egenfinansiering'] loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'ejendom' and column_name = c) then
      execute format('select exists (select 1 from public.ejendom where %I is not null)', c) into b;
      if b then raise exception 'ejendom.% has values: move them first', c; end if;
      execute format('alter table public.ejendom drop column %I', c);
    end if;
  end loop;
  foreach c in array array['depositum', 'forudbetalt_leje'] loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'lejemaal' and column_name = c) then
      execute format('select exists (select 1 from public.lejemaal where %I <> 0)', c) into b;
      if b then raise exception 'lejemaal.% has values: move them first', c; end if;
      execute format('alter table public.lejemaal drop column %I', c);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- The property
alter table public.ejendom add column if not exists type text not null default 'hjem';
alter table public.ejendom add column if not exists adresse text;
alter table public.ejendom add column if not exists prisomraade text;   -- key into ejendom_prisindeks
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ejendom_type_check') then
    alter table public.ejendom add constraint ejendom_type_check check (type in ('hjem', 'udlejning'));
  end if;
end $$;

-- A loan's property (null = the home, 'Hjem'): the home's pages use only the home's loans.
alter table public.laan add column if not exists ejendom text references public.ejendom (ejendom) on update cascade on delete set null;

create table if not exists public.ejendom_skatteordning (
  ejendom      text not null references public.ejendom (ejendom) on update cascade on delete cascade,
  gaelder_fra  date not null,
  ordning      text not null check (ordning in ('VSO', 'KAO', 'personlig')),
  kilde        text,
  oprettet     timestamptz not null default now(),
  primary key (ejendom, gaelder_fra)
);

create table if not exists public.ejendom_bankkonto (
  ejendom      text not null references public.ejendom (ejendom) on update cascade on delete cascade,
  konto        text not null,                    -- as bank_transaktioner.konto_nummer
  fra          date not null,
  til          date,
  oprettet     timestamptz not null default now(),
  primary key (ejendom, konto, fra),
  check (til is null or til >= fra)
);

-- ---------------------------------------------------------------------------------------------------
-- What the property cost
create table if not exists public.ejendom_tinglysning (
  id              uuid primary key default gen_random_uuid(),
  ejendom         text not null references public.ejendom (ejendom) on update cascade on delete cascade,
  dokument        text not null check (dokument in ('skøde', 'pantebrev', 'ejerpantebrev', 'andet')),
  laan_id         uuid references public.laan (id) on delete set null,   -- a pantebrev's loan
  dato            date,
  grundlag        numeric(14, 2) check (grundlag >= 0),   -- purchase price or the pantebrev's amount
  fast_afgift     numeric(14, 2) not null default 0 check (fast_afgift >= 0),
  sats            numeric(7, 4) check (sats >= 0),        -- percent of grundlag
  variabel_afgift numeric(14, 2) not null default 0 check (variabel_afgift >= 0),  -- as charged
  kilde           text,
  oprettet        timestamptz not null default now()
);

create table if not exists public.ejendom_advokat (
  id        uuid primary key default gen_random_uuid(),
  ejendom   text not null references public.ejendom (ejendom) on update cascade on delete cascade,
  dato      date,
  beloeb    numeric(14, 2) not null check (beloeb >= 0),
  ydelse    text,                                  -- 'Køb', 'Salg', 'Lejekontrakt', ...
  kilde     text,
  oprettet  timestamptz not null default now()
);

create table if not exists public.ejendom_gebyr (
  id               uuid primary key default gen_random_uuid(),
  ejendom          text not null references public.ejendom (ejendom) on update cascade on delete cascade,
  gebyr            text not null,                 -- 'Dokumentgebyr', 'Ejerskiftegebyr', 'Kurtage', ...
  modtager         text,                          -- 'Bank', 'Realkredit', 'Ejerforening', ...
  laan_id          uuid references public.laan (id) on delete set null,
  dato             date,
  beloeb           numeric(14, 2) not null check (beloeb >= 0),
  fradrag_ved_salg boolean not null default true,
  kilde            text,
  oprettet         timestamptz not null default now()
);

create table if not exists public.ejendom_refusion (
  id        uuid primary key default gen_random_uuid(),
  ejendom   text not null references public.ejendom (ejendom) on update cascade on delete cascade,
  dato      date not null,
  beloeb    numeric(14, 2) not null,               -- + paid to the seller, − received
  kilde     text,
  oprettet  timestamptz not null default now()
);

create table if not exists public.ejendom_forbedring (
  id           uuid primary key default gen_random_uuid(),
  ejendom      text not null references public.ejendom (ejendom) on update cascade on delete cascade,
  dato         date not null,
  beskrivelse  text not null,
  beloeb       numeric(14, 2) not null check (beloeb >= 0),
  bank_konto   text,
  bank_noegle  text,
  kilde        text,
  oprettet     timestamptz not null default now(),
  check ((bank_konto is null) = (bank_noegle is null))
);

-- ---------------------------------------------------------------------------------------------------
-- The lease
create table if not exists public.lejemaal (
  id                  uuid primary key default gen_random_uuid(),
  ejendom             text not null references public.ejendom (ejendom) on update cascade on delete restrict,
  lejere              text not null,              -- names as on the contract
  start_dato          date not null,
  slut_dato           date,                       -- empty while the lease runs
  regulering          text not null default 'nettoprisindeks' check (regulering in ('nettoprisindeks', 'ingen', 'andet')),
  regulering_maaned   int check (regulering_maaned between 1 and 12),  -- takes effect on the 1st (5 = May)
  indeks_maaned       int check (indeks_maaned between 1 and 12),      -- index month compared year on year (3 = March)
  foerste_regulering  date,
  opsigelse_mdr       int check (opsigelse_mdr between 0 and 24),      -- the tenant's notice
  varmeregnskab_start date,                       -- first day of the heat/water accounting year
  kontrakt            text,                       -- the signed contract: a path in the storage bucket
  note                text,
  oprettet            timestamptz not null default now(),
  check (slut_dato is null or slut_dato >= start_dato),
  check (regulering <> 'nettoprisindeks' or (regulering_maaned is not null and indeks_maaned is not null))
);
create index if not exists lejemaal_ejendom_idx on public.lejemaal (ejendom, start_dato);

create table if not exists public.lejemaal_husleje (
  lejemaal_id  uuid not null references public.lejemaal (id) on delete cascade,
  gaelder_fra  date not null,
  beloeb_md    numeric(14, 2) not null check (beloeb_md >= 0),
  kilde        text,                              -- 'Lejekontrakt', 'Varsel 2026', ...
  oprettet     timestamptz not null default now(),
  primary key (lejemaal_id, gaelder_fra)
);

create table if not exists public.lejemaal_aconto (
  lejemaal_id  uuid not null references public.lejemaal (id) on delete cascade,
  type         text not null check (type in ('varme', 'vand', 'el', 'koeling')),
  gaelder_fra  date not null,
  beloeb_md    numeric(14, 2) not null check (beloeb_md >= 0),   -- 0 stops it
  kilde        text,
  oprettet     timestamptz not null default now(),
  primary key (lejemaal_id, type, gaelder_fra)
);

create table if not exists public.lejemaal_aconto_afregning (
  id            uuid primary key default gen_random_uuid(),
  lejemaal_id   uuid not null references public.lejemaal (id) on delete cascade,
  type          text not null check (type in ('varme', 'vand', 'el', 'koeling')),
  periode_fra   date not null,
  periode_til   date not null,
  forbrug_kr    numeric(14, 2) not null,           -- the tenant's share of the real cost
  aconto_betalt numeric(14, 2) not null,
  sendt         date,                              -- when the settlement reached the tenant
  afregnet      date,                              -- when the difference was paid
  kilde         text,
  oprettet      timestamptz not null default now(),
  unique (lejemaal_id, type, periode_fra),
  check (periode_til >= periode_fra)
);

create table if not exists public.lejemaal_depositum (
  id           uuid primary key default gen_random_uuid(),
  lejemaal_id  uuid not null references public.lejemaal (id) on delete cascade,
  dato         date not null,
  beloeb       numeric(14, 2) not null check (beloeb <> 0),     -- + paid in, − paid back or used
  bank_konto   text,
  bank_noegle  text,
  note         text,
  oprettet     timestamptz not null default now(),
  check ((bank_konto is null) = (bank_noegle is null))
);

create table if not exists public.lejemaal_forudbetalt (
  id           uuid primary key default gen_random_uuid(),
  lejemaal_id  uuid not null references public.lejemaal (id) on delete cascade,
  dato         date not null,
  beloeb       numeric(14, 2) not null check (beloeb <> 0),     -- + paid in, − paid back or used as rent
  bank_konto   text,
  bank_noegle  text,
  note         text,
  oprettet     timestamptz not null default now(),
  check ((bank_konto is null) = (bank_noegle is null))
);

-- ---------------------------------------------------------------------------------------------------
-- Indices
create table if not exists public.nettoprisindeks (
  basis     text not null default '2015=100',     -- Danmarks Statistik rebases now and then; never mix bases
  maaned    date not null check (extract(day from maaned) = 1),
  vaerdi    numeric(8, 2) not null check (vaerdi > 0),
  kilde     text default 'Danmarks Statistik NPI',
  oprettet  timestamptz not null default now(),
  primary key (basis, maaned)
);

create table if not exists public.ejendom_prisindeks (
  omraade   text not null,                         -- as ejendom.prisomraade
  kvartal   date not null,                         -- the quarter's first day
  kr_m2     numeric(10, 0) not null check (kr_m2 > 0),
  handler   int check (handler >= 0),
  kilde     text,                                  -- 'Finans Danmark BM011'
  oprettet  timestamptz not null default now(),
  primary key (omraade, kvartal),
  check (extract(day from kvartal) = 1 and extract(month from kvartal) in (1, 4, 7, 10))
);

-- ---------------------------------------------------------------------------------------------------
-- The rental account
create table if not exists public.udlejning_kategori (
  bank_konto   text not null,
  bank_noegle  text not null,
  kategori     text not null,
  note         text,
  oprettet     timestamptz not null default now(),
  primary key (bank_konto, bank_noegle)
);

-- ---------------------------------------------------------------------------------------------------
-- Row-level security: household members only, as every other table.
do $$
declare t text;
begin
  foreach t in array array[
    'ejendom_skatteordning', 'ejendom_bankkonto',
    'ejendom_tinglysning', 'ejendom_advokat', 'ejendom_gebyr', 'ejendom_refusion', 'ejendom_forbedring',
    'lejemaal', 'lejemaal_husleje', 'lejemaal_aconto', 'lejemaal_aconto_afregning',
    'lejemaal_depositum', 'lejemaal_forudbetalt',
    'nettoprisindeks', 'ejendom_prisindeks', 'udlejning_kategori'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "members only" on public.%I', t);
    execute format('create policy "members only" on public.%I for all to authenticated
                    using (public.is_household_member()) with check (public.is_household_member())', t);
  end loop;
end $$;
