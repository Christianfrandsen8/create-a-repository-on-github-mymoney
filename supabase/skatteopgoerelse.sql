-- The rubrikker from SKAT's documents in long format: one row per person, income year (aar),
-- rubrik and document (kilde_type: the årsopgørelse, final, or the forskudsopgørelse, planned),
-- with the item's name (post) and its value. Facts only, as SKAT reports them for a
-- finished year. (The rates the app calculates with, kommuneskat and kirkeskat, stay in tax_rates.)
--
--   person   Christian or Janne
--   aar      income year, e.g. 2025
--   rubrik   the field number on the årsopgørelse, e.g. '41'
--   post     the item, e.g. 'Renteudgifter realkredit'
--   vaerdi   the value, with the form's sign (a fradrag such as rubrik 41 is negative)
--   enhed    'kr' (default) or '%'
--   kilde_type 'årsopgørelse' (default) or 'forskudsopgørelse'
--   kilde    where it comes from, e.g. 'Årsopgørelse 2025'
--
-- Used by the app: rubrik 41 (the årsopgørelse's, else the forskudsopgørelse's) (Renteudgifter realkredit, rente + bidrag on all realkredit loans as the
-- lenders reported them) is checked against the app's own figure on the Mortgage page.
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.skatteopgoerelse (
  id        uuid primary key default gen_random_uuid(),
  person    text not null check (person in ('Christian', 'Janne')),
  aar       int not null check (aar between 2000 and 2100),
  rubrik    text not null,
  post      text not null,
  vaerdi    numeric(14, 3) not null,
  enhed     text not null default 'kr' check (enhed in ('kr', '%')),
  kilde_type text not null default 'årsopgørelse' check (kilde_type in ('årsopgørelse', 'forskudsopgørelse')),
  kilde     text,
  oprettet  timestamptz not null default now(),
  unique (person, aar, rubrik, kilde_type)
);

alter table public.skatteopgoerelse enable row level security;

drop policy if exists "members only" on public.skatteopgoerelse;
create policy "members only" on public.skatteopgoerelse
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
