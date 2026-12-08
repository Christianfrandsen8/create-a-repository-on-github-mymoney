-- The household budget: what we have decided to spend, line by line, kr a month. Facts only:
-- what can be calculated is not stored here (the mortgage's ydelse comes from the payment plan,
-- laan / laan_satser; grundskyld and ejendomsværdiskat from the ejendomsskat tables).
-- A new budget for a line = a new row with a later gaelder_fra; the history is kept.
-- Read by src/budgetBook.js: the Budgetkontoen card and the Spending overview's "Planned".
-- `oprettet` is set again by the app on every save, so it is when the row was last edited.
--
--   post         the item the line belongs to, as the bank postings are grouped
--                (e.g. 'Ejerforening og fællesudgifter', 'El', 'Forsikringer', 'Streaming')
--   linje        the line within the item, e.g. 'Ejerforeningsbidrag', 'A/C varme', 'Spotify'
--   kategori     the Spending overview's category (src/spending.js SPEND_CATEGORIES): housing,
--                insurance, subscriptions, food, transport, car, sports, beauty, clothes, private,
--                holiday or other (the mortgage, loan, is calculated and not stored)
--   konto        which account pays it: 'budget' (the joint budget account), 'food' or 'private'
--   ejer         'Fælles' (split 50/50), 'Christian' or 'Janne'
--   beloeb_md    kr a month (a yearly bill ÷ 12); 0 to stop a line from gaelder_fra
--   gaelder_fra  the first day the amount applies, e.g. 2026-12-01
--   kilde        where it comes from, e.g. 'Økonomi ved lejlighedskøb (regneark)'
--
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.budget_linjer (
  id           uuid primary key default gen_random_uuid(),
  post         text not null check (length(trim(post)) > 0),
  linje        text not null check (length(trim(linje)) > 0),
  kategori     text not null default 'other' check (kategori in ('housing', 'insurance', 'subscriptions', 'food', 'transport', 'car', 'sports', 'beauty', 'clothes', 'private', 'holiday', 'other')),
  konto        text not null default 'budget' check (konto in ('budget', 'food', 'private')),
  ejer         text not null default 'Fælles' check (ejer in ('Fælles', 'Christian', 'Janne')),
  beloeb_md    numeric(12, 2) not null check (beloeb_md >= 0),
  gaelder_fra  date not null,
  kilde        text,
  note         text,
  oprettet     timestamptz not null default now(),
  unique (post, linje, ejer, gaelder_fra)
);

alter table public.budget_linjer enable row level security;
drop policy if exists "members only" on public.budget_linjer;
create policy "members only" on public.budget_linjer
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
