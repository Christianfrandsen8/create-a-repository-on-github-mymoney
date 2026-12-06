-- Bank transactions from Jyske Bank exports (CSV), uploaded once a month in the app.
--
-- bank_importer: one row per uploaded file: the period it covers (from the file name) and the
--   accounts in it. Together they say how far each account is covered; the app refuses a file
--   that would leave days out.
-- bank_transaktioner: one row per posting, as in the export. `noegle` identifies a posting within
--   its account (date | text | amount | balance after, plus #2, #3 for identical rows), so the same
--   posting in two overlapping exports is stored once (unique konto_nummer + noegle).
--
-- Amounts in DKK: beloeb negative for money out, positive for money in; saldo is the balance after.
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.bank_importer (
  id            uuid primary key default gen_random_uuid(),
  filnavn       text not null,
  storage_sti   text,
  fra           date not null,
  til           date not null check (til >= fra),
  konti         text[] not null default '{}',
  antal_raekker int not null default 0,
  nye           int not null default 0,
  dubletter     int not null default 0,
  uploadet_af   uuid default auth.uid(),
  oprettet      timestamptz not null default now()
);

create table if not exists public.bank_transaktioner (
  id             uuid primary key default gen_random_uuid(),
  import_id      uuid references public.bank_importer (id) on delete set null,
  konto_nummer   text not null,
  konto_navn     text,
  dato           date not null,
  tekst          text not null default '',
  beloeb         numeric(14, 2) not null,
  saldo          numeric(14, 2),
  afstemt        text,
  hovedkategori  text,
  kategori       text,
  kommentar      text,
  noegle         text not null,
  oprettet       timestamptz not null default now(),
  unique (konto_nummer, noegle)
);

create index if not exists bank_transaktioner_dato_idx on public.bank_transaktioner (konto_nummer, dato);
create index if not exists bank_transaktioner_kategori_idx on public.bank_transaktioner (kategori);

alter table public.bank_importer enable row level security;
alter table public.bank_transaktioner enable row level security;

drop policy if exists "members only" on public.bank_importer;
create policy "members only" on public.bank_importer
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.bank_transaktioner;
create policy "members only" on public.bank_transaktioner
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
