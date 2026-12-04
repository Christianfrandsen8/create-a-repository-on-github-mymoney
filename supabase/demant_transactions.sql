-- Demant employee shares (EquatePlus, § 7 P): one row per purchase or sale.
--
-- Run after supabase/schema.sql (it uses public.is_household_member()).
-- Safe to run again: everything is created only if missing, or replaced in place.
--
-- Derived figures (running share count, average cost, value today, profit and tax
-- if sold) are calculated from these rows, not stored. The view
-- public.demant_transactions_running adds the running totals per row.

create table if not exists public.demant_transactions (
  id               uuid primary key default gen_random_uuid(),
  date             date not null,                                   -- trade date
  type             text not null check (type in ('buy', 'sell')),
  shares           numeric(18, 5) not null check (shares > 0),      -- fractional monthly buys
  price            numeric(14, 4) not null check (price >= 0),      -- DKK per share
  amount           numeric(14, 2) not null check (amount >= 0),     -- buy: contribution, sell: proceeds (DKK)
  gross_salary     numeric(14, 2) check (gross_salary >= 0),        -- buys only: the month's gross salary
  contribution_pct numeric(5, 2) check (contribution_pct between 0 and 100), -- buys only
  net_cost         numeric(14, 2) check (net_cost >= 0),            -- buys only: cost after salary tax saved
  fees             numeric(14, 2) not null default 0 check (fees >= 0),
  source           text not null default 'manual' check (source in ('spreadsheet', 'manual', 'auto')),
  note             text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),

  -- Salary, contribution % and net cost only make sense for purchases.
  constraint demant_sell_has_no_buy_fields check (
    type = 'buy' or (gross_salary is null and contribution_pct is null and net_cost is null)
  ),
  -- The same trade can't be stored twice (e.g. importing the spreadsheet again).
  constraint demant_transactions_no_duplicates unique (date, type, shares, price)
);

create index if not exists demant_transactions_date_idx on public.demant_transactions (date);

-- Keep updated_at current on every change.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists demant_transactions_touch on public.demant_transactions;
create trigger demant_transactions_touch
  before update on public.demant_transactions
  for each row execute function public.touch_updated_at();

-- Only the household can read or change it.
alter table public.demant_transactions enable row level security;

drop policy if exists "members only" on public.demant_transactions;
create policy "members only" on public.demant_transactions
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- Every transaction with running totals, oldest first.
-- security_invoker makes the view obey the table's access rules.
create or replace view public.demant_transactions_running
with (security_invoker = true) as
select
  t.*,
  sum(case when t.type = 'buy' then t.shares else -t.shares end)
    over w as shares_held,
  sum(case when t.type = 'buy' then t.amount else 0 end)
    over w as total_contributed,
  sum(case when t.type = 'buy' then coalesce(t.net_cost, 0) else 0 end)
    over w as total_net_cost,
  sum(case when t.type = 'sell' then t.amount else 0 end)
    over w as total_sold
from public.demant_transactions t
window w as (order by t.date, t.type, t.created_at rows between unbounded preceding and current row);

grant select on public.demant_transactions_running to authenticated;
