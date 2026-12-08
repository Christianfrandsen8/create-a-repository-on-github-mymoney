-- Figures from each person's årsopgørelse, in long format: one row per person (ejer), income year
-- (aar) and item (post), with the form's rubrik where it has one. Facts only.
--
--   ejer     Christian or Janne
--   aar      income year, e.g. 2025
--   rubrik   the årsopgørelse's field number, e.g. '41'; empty for items without one (the rates)
--   post     the item, e.g. 'Kommuneskat', 'Kirkeskat', 'Renteudgifter realkredit'
--   vaerdi   the value
--   enhed    '%' for a rate, 'kr' for an amount
--   kilde    where it comes from, e.g. 'Årsopgørelse 2025'
--
-- Used by the app (src/tradeBook.js turns the rows into one record per person and year):
--   Kommuneskat + Kirkeskat (%): the rentefradrag on the mortgage; a year without them uses that
--     person's latest earlier year.
--   Renteudgifter realkredit (rubrik 41, kr): rente + bidrag on all realkredit loans as the lenders
--     reported them; the Mortgage page checks the app's own figure against it.
--
-- Replaces the old wide table tax_rates: its rows are copied here and the table is dropped.
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.aarsopgoerelse (
  id        uuid primary key default gen_random_uuid(),
  ejer      text not null check (ejer in ('Christian', 'Janne')),
  aar       int not null check (aar between 2000 and 2100),
  rubrik    text,
  post      text not null,
  vaerdi    numeric(14, 3) not null,
  enhed     text not null default 'kr' check (enhed in ('kr', '%')),
  kilde     text,
  oprettet  timestamptz not null default now(),
  unique (ejer, aar, post)
);

alter table public.aarsopgoerelse enable row level security;

drop policy if exists "members only" on public.aarsopgoerelse;
create policy "members only" on public.aarsopgoerelse
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- Move the old wide table over (once), then drop it.
do $$
begin
  if to_regclass('public.tax_rates') is not null then
    insert into public.aarsopgoerelse (ejer, aar, rubrik, post, vaerdi, enhed, kilde)
    select owner, year, null, 'Kommuneskat', kommuneskat_pct, '%', coalesce(note, 'Årsopgørelse ' || year) from public.tax_rates
    union all
    select owner, year, null, 'Kirkeskat', kirkeskat_pct, '%', coalesce(note, 'Årsopgørelse ' || year) from public.tax_rates
    on conflict (ejer, aar, post) do nothing;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tax_rates' and column_name = 'renteudgifter') then
      insert into public.aarsopgoerelse (ejer, aar, rubrik, post, vaerdi, enhed, kilde)
      select owner, year, '41', 'Renteudgifter realkredit', renteudgifter, 'kr', 'Årsopgørelse ' || year
      from public.tax_rates where renteudgifter is not null
      on conflict (ejer, aar, post) do nothing;
    end if;
    drop table public.tax_rates;
  end if;
end $$;
