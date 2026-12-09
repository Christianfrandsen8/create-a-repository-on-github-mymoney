-- The household's properties as facts: one row per property, its purchase price and size.
-- The estimated sell price is an estimate, so it stays in the app state (household.properties).
-- Safe to re-run. Run after schema.sql.
create table if not exists public.ejendom (
  ejendom    text primary key,                         -- 'Hjem', as in ejendomsskat/ejendomsejer
  koebspris  numeric(14, 0) check (koebspris >= 0),    -- purchase price, kr
  koebsdato  date,                                     -- overtagelsesdag
  areal_m2   numeric(8, 2) check (areal_m2 > 0),       -- size in m² (fixed)
  kilde      text,
  note       text,
  oprettet   timestamptz not null default now()
);

alter table public.ejendom enable row level security;
drop policy if exists "members only" on public.ejendom;
create policy "members only" on public.ejendom
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
