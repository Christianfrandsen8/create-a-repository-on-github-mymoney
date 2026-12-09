-- The årsopgørelse's rubrikker in long format: one row per person (ejer), income year (aar) and
-- item (post), with the form's rubrik number and the amount. Facts only, as SKAT reports them for a
-- finished year. (The rates the app calculates with, kommuneskat and kirkeskat, stay in tax_rates.)
--
--   ejer     Christian or Janne
--   aar      income year, e.g. 2025
--   rubrik   the field number on the årsopgørelse, e.g. '41'
--   post     the item, e.g. 'Renteudgifter realkredit'
--   beloeb   the amount in kr, with the form's sign (a fradrag such as rubrik 41 is negative)
--   kilde    where it comes from, e.g. 'Årsopgørelse 2025'
--
-- Used by the app: rubrik 41 (Renteudgifter realkredit, rente + bidrag on all realkredit loans as the
-- lenders reported them) is checked against the app's own figure on the Mortgage page.
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.skatteopgoerelse (
  id        uuid primary key default gen_random_uuid(),
  ejer      text not null check (ejer in ('Christian', 'Janne')),
  aar       int not null check (aar between 2000 and 2100),
  rubrik    text not null,
  post      text not null,
  beloeb    numeric(14, 2) not null,
  kilde     text,
  oprettet  timestamptz not null default now(),
  unique (ejer, aar, rubrik)
);

alter table public.skatteopgoerelse enable row level security;

drop policy if exists "members only" on public.skatteopgoerelse;
create policy "members only" on public.skatteopgoerelse
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
