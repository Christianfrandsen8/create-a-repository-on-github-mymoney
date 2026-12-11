-- Forslag: the weekly review's suggestions, shown under Opgaver → Forslag on the Overview tab.
-- A scheduled Claude task reviews the household once a week (scripts/weekly_review.mjs prints the
-- figures, Claude writes the suggestions) and adds rows here; the app marks them done or dismissed.
-- One row per suggestion and week; the review sets its earlier open ones it no longer stands by to
-- 'udloebet', and reads the dismissed ones so it does not suggest them again.
--
--   uge        ISO week the review ran, e.g. '2026-W50'
--   emne       forbrug, budget, laan, investering, skat or andet
--   titel      what to do, short (bold on the card)
--   detalje    one short line under it: the figure behind it, e.g. '≈ 450 kr/md · Streaming'
--   effekt_md  estimated effect in kr a month (positive = saved or earned), when there is one
--   side       where in the app it is done: '<tab>' or '<tab>:<view>', e.g. 'spending:overview',
--              'spending:mortgage', 'investments:plan', 'tax'
--   goto       optional element id on that page to jump to (as the other Opgaver)
--   status     aaben (shown), udfoert (✓ in the app), afvist (× in the app), udloebet (replaced)
--   besvaret   when it was marked done or dismissed
--
-- Run after supabase/schema.sql (needs public.is_household_member()). Safe to run again.

create table if not exists public.forslag (
  id         uuid primary key default gen_random_uuid(),
  uge        text not null check (uge ~ '^\d{4}-W\d{2}$'),
  emne       text not null default 'andet' check (emne in ('forbrug', 'budget', 'laan', 'investering', 'skat', 'andet')),
  titel      text not null check (length(trim(titel)) > 0),
  detalje    text,
  effekt_md  numeric(12, 2),
  side       text,
  goto       text,
  status     text not null default 'aaben' check (status in ('aaben', 'udfoert', 'afvist', 'udloebet')),
  besvaret   timestamptz,
  oprettet   timestamptz not null default now(),
  unique (uge, titel)
);

alter table public.forslag enable row level security;
drop policy if exists "members only" on public.forslag;
create policy "members only" on public.forslag
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());
