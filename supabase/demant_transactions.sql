-- Demant employee shares (EquatePlus, § 7 P): one row per purchase or sale.
--
-- Run after supabase/schema.sql (it uses public.is_household_member()).
-- Safe to run again: everything is created only if missing, or replaced in place.
--
-- Spreadsheet column      -> here
--   Date                  -> date
--   Contribution          -> amount on a buy row
--   Shares bought         -> shares on a buy row
--   Shares sold           -> shares on a sell row
--   Value sold            -> amount on a sell row
-- Calculated, not stored: Year (from date), buy/sell price (amount / shares),
-- net cost (contribution x (1 - salary tax %), set in the app's plan settings).
-- Gross salary is not kept: the salary and contribution % live in the app's plan settings.

create table if not exists public.demant_transactions (
  id           uuid primary key default gen_random_uuid(),
  date         date not null,
  type         text not null check (type in ('buy', 'sell')),
  shares       numeric(18, 5) not null check (shares > 0),    -- fractional monthly buys
  amount       numeric(14, 2) not null check (amount >= 0),   -- buy: contribution, sell: value sold
  currency     text not null default 'DKK' check (currency ~ '^[A-Z]{3}$'),
  created_at   timestamptz not null default now(),

  -- The same trade can't be stored twice (e.g. importing the spreadsheet again).
  constraint demant_transactions_no_duplicates unique (date, type, shares, amount)
);

-- Earlier versions of this script had a gross_salary column; remove it if present.
drop view if exists public.demant_transactions_running;
alter table public.demant_transactions drop column if exists gross_salary;

create index if not exists demant_transactions_date_idx on public.demant_transactions (date);

-- Only the household can read or change it.
alter table public.demant_transactions enable row level security;

drop policy if exists "members only" on public.demant_transactions;
create policy "members only" on public.demant_transactions
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- Every transaction with its price and running totals, oldest first.
-- security_invoker makes the view obey the table's access rules.
create or replace view public.demant_transactions_running
with (security_invoker = true) as
select
  t.id,
  t.date,
  extract(year from t.date)::int as year,
  t.type,
  t.shares,
  t.amount,
  t.currency,
  round(t.amount / t.shares, 4) as price,
  sum(case when t.type = 'buy' then t.shares else -t.shares end) over w as shares_held,
  sum(case when t.type = 'buy' then t.amount else 0 end) over w as total_contributed,
  sum(case when t.type = 'sell' then t.amount else 0 end) over w as total_sold
from public.demant_transactions t
window w as (order by t.date, t.type, t.created_at rows between unbounded preceding and current row);

grant select on public.demant_transactions_running to authenticated;
