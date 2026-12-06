-- Loans (realkreditlån and others), with the bank's Danish terms.
--
-- laan:            one row per loan: what does not change (hovedstol, terms, type) and where its
--                  payments show up in the bank (bank_konto, bank_kategori) so they can be matched.
-- laan_satser:     one row each time the interest rate or bidragssats changes (rentetilpasning):
--                  from gaelder_fra on. The app works out a new payment over the terms left, as the
--                  bank does. skoen = a guessed future rate (shown as estimated).
-- laan_betalinger: one row per paid term, as the bank charged it. Filled from the bank's
--                  transactions (bank_konto + bank_noegle point at the bank_transaktioner row);
--                  the plan goes on from the last restgaeld.
--
-- Rates in percent a year (rentesats 3.43292 = 3.43292%). Amounts in DKK.
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.laan (
  id              uuid primary key default gen_random_uuid(),
  navn            text not null,
  laangiver       text,
  laanenummer     text,
  ejer            text not null default 'Fælles' check (ejer in ('Fælles', 'Christian', 'Janne')),
  hovedstol       numeric(14, 2) not null check (hovedstol > 0),
  udbetalt        date not null,
  foerste_termin  date not null,
  sidste_termin   date not null check (sidste_termin >= foerste_termin),
  terminer_pr_aar int not null default 4 check (terminer_pr_aar in (1, 2, 4, 12)),
  laanetype       text not null default 'annuitet' check (laanetype in ('annuitet', 'serie', 'staaende')),
  bank_konto      text,
  bank_kategori   text,
  note            text,
  oprettet        timestamptz not null default now()
);

create table if not exists public.laan_satser (
  id           uuid primary key default gen_random_uuid(),
  laan_id      uuid not null references public.laan (id) on delete cascade,
  gaelder_fra  date not null,
  rentesats    numeric(9, 5) not null,
  bidragssats  numeric(9, 5) not null default 0,
  afdragsfri   boolean not null default false,
  skoen        boolean not null default false,
  kilde        text,
  oprettet     timestamptz not null default now(),
  unique (laan_id, gaelder_fra)
);

create table if not exists public.laan_betalinger (
  id           uuid primary key default gen_random_uuid(),
  laan_id      uuid not null references public.laan (id) on delete cascade,
  termin       date not null,
  ydelse       numeric(14, 2) not null,
  rente        numeric(14, 2) not null,
  bidrag       numeric(14, 2) not null default 0,
  afdrag       numeric(14, 2) not null,
  restgaeld    numeric(14, 2) not null,
  betalt_dato  date,
  bank_konto   text,
  bank_noegle  text,
  kilde        text,
  oprettet     timestamptz not null default now(),
  unique (laan_id, termin)
);

alter table public.laan enable row level security;
alter table public.laan_satser enable row level security;
alter table public.laan_betalinger enable row level security;

drop policy if exists "members only" on public.laan;
create policy "members only" on public.laan
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.laan_satser;
create policy "members only" on public.laan_satser
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.laan_betalinger;
create policy "members only" on public.laan_betalinger
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
