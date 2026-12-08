-- What each owner's årsopgørelse says about a loan: renteudgifter til realkreditinstitutter
-- (rubrik 41), i.e. the rente and bidrag the lender reported to SKAT for the year. Facts only: the
-- app compares them with its own rente + bidrag per year and person (Household spending → Mortgage).
-- Run after supabase/laan.sql. Safe to run again.

create table if not exists public.laan_skat (
  id             uuid primary key default gen_random_uuid(),
  laan_id        uuid not null references public.laan (id) on delete cascade,
  aar            int not null check (aar between 2000 and 2100),
  ejer           text not null check (ejer in ('Christian', 'Janne')),
  renteudgifter  numeric(14, 2) not null check (renteudgifter >= 0),
  kilde          text,
  oprettet       timestamptz not null default now(),
  unique (laan_id, aar, ejer)
);

alter table public.laan_skat enable row level security;

drop policy if exists "members only" on public.laan_skat;
create policy "members only" on public.laan_skat
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
