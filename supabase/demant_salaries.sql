-- Salary history for the Demant employee-share plan: one row per salary change.
--
-- Creates:
--   table    public.demant_salaries                gross monthly salary and contribution % from a month on
--   view     public.demant_salaries_monthly        every month with the salary and contribution that applied
--   function public.demant_contribution_for(date)  the salary row and contribution for a date; used by the
--                                                    website and scripts/demant_transactions.py for the
--                                                    automatic monthly purchase
--
-- The monthly contribution is gross_salary x contribution_pct / 100, rounded to whole kroner (as the plan pays it:
-- 60,585 x 15.068% = 9,128.95 -> 9,129).
-- Run after supabase/schema.sql (it uses public.is_household_member()).
-- Safe to run again: everything is created only if missing, or replaced in place.

create table if not exists public.demant_salaries (
  id               uuid primary key default gen_random_uuid(),
  valid_from       date not null unique check (extract(day from valid_from) = 1), -- first month it applies
  gross_salary     numeric(14, 2) not null check (gross_salary > 0),
  contribution_pct numeric(6, 3) not null check (contribution_pct > 0 and contribution_pct <= 100),
  currency         text not null default 'DKK' check (currency ~ '^[A-Z]{3}$'),
  created_at       timestamptz not null default now()
);

-- Only the household can read or change it.
alter table public.demant_salaries enable row level security;

drop policy if exists "members only" on public.demant_salaries;
create policy "members only" on public.demant_salaries
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- The salary that applies on a date (latest change on or before it) and its monthly contribution.
-- Returns null when there is no salary yet for that date.
create or replace function public.demant_contribution_for(p_date date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'valid_from', s.valid_from,
    'gross_salary', s.gross_salary,
    'contribution_pct', s.contribution_pct,
    'contribution', round(s.gross_salary * s.contribution_pct / 100),
    'currency', s.currency
  )
  from demant_salaries s
  where s.valid_from <= p_date
  order by s.valid_from desc
  limit 1;
$$;

revoke all on function public.demant_contribution_for(date) from public, anon;
grant execute on function public.demant_contribution_for(date) to authenticated;

-- Every month from the first salary up to next month, with the salary that applied.
-- security_invoker makes the view obey the table's access rules.
create or replace view public.demant_salaries_monthly
with (security_invoker = true) as
select
  m.month::date as month,
  s.gross_salary,
  s.contribution_pct,
  round(s.gross_salary * s.contribution_pct / 100) as contribution,
  s.currency,
  s.valid_from
from generate_series(
  (select min(valid_from) from public.demant_salaries),
  date_trunc('month', current_date) + interval '1 month',
  interval '1 month'
) as m(month)
cross join lateral (
  select * from public.demant_salaries s
  where s.valid_from <= m.month
  order by s.valid_from desc
  limit 1
) s;

grant select on public.demant_salaries_monthly to authenticated;
