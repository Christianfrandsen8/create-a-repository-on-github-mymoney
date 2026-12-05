-- Investment accounts for the household, and the transactions table pointed at them.
--
-- Creates or changes:
--   table  public.accounts            one row per account (owner, platform, name, type)
--   table  public.transactions        gets account_id and source; rows can now be typed in by hand
--   view   public.all_transactions    every trade in one list: transactions + Demant trades
--
-- Run after supabase/schema.sql and supabase/demant_transactions.sql.
-- Safe to run again: everything is created only if missing, or replaced in place.

create table if not exists public.accounts (
  id           uuid primary key default gen_random_uuid(),
  owner        text not null check (owner in ('Christian', 'Janne', 'Joint')),
  platform     text not null,                       -- Nordnet, Saxo Bank, EquatePlus ...
  name         text not null,                       -- as the platform calls it, e.g. Aktiesparekonto
  account_type text not null check (account_type in ('ask', 'depot', 'pension', 'employee_shares', 'other')),
                                                    -- ask: 17% a year; depot: share income 27/42%;
                                                    -- employee_shares: § 7 P (Demant)
  currency     text not null default 'DKK' check (currency ~ '^[A-Z]{3}$'),
  closed       boolean not null default false,
  created_at   timestamptz not null default now(),
  constraint accounts_unique unique (owner, platform, name)
);

-- Danish rules: one aktiesparekonto per person.
create unique index if not exists accounts_one_ask_per_person
  on public.accounts (owner) where account_type = 'ask' and not closed;

alter table public.accounts enable row level security;

drop policy if exists "members only" on public.accounts;
create policy "members only" on public.accounts
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- Transactions: point each row at an account, and allow rows that did not come from a CSV file.
alter table public.transactions
  add column if not exists account_id uuid references public.accounts (id) on delete restrict,
  add column if not exists source text not null default 'csv' check (source in ('csv', 'manual'));

alter table public.transactions alter column import_id drop not null;
alter table public.transactions alter column raw       drop not null;
alter table public.transactions alter column row_hash  drop not null;  -- still unique when set

-- A row from a CSV file keeps its file, original row and duplicate check.
alter table public.transactions drop constraint if exists transactions_csv_rows_complete;
alter table public.transactions add constraint transactions_csv_rows_complete
  check (source <> 'csv' or (import_id is not null and raw is not null and row_hash is not null));

create index if not exists transactions_account_idx on public.transactions (account_id);

-- What a trade needs beyond the cash amount:
--   price_currency  currency of `price` (the share's own currency; amount is always DKK)
--   fx_cost         part of the costs that is currency conversion (Saxo: Omregningsomkostninger), positive
--   asset_type      Stock, Etf, ... as the broker calls it
alter table public.transactions
  add column if not exists price_currency text check (price_currency ~ '^[A-Z]{3}$'),
  add column if not exists fx_cost        numeric,
  add column if not exists asset_type     text;

-- Saxo rows imported before these columns existed: fill them from the original row.
-- London prices quoted in pence (GBp) become pounds. Only rows not yet filled are touched.
update public.transactions t set
  price_currency = case when t.raw->>'Begivenhed' ~ ' GBp$' then 'GBP'
                        else nullif(t.raw->>'Instrumentvaluta', '') end,
  price          = case when t.raw->>'Begivenhed' ~ ' GBp$' then t.price / 100 else t.price end,
  fx_cost        = nullif(abs(coalesce(nullif(t.raw->>'Omregningsomkostninger', '')::numeric, 0)), 0),
  asset_type     = nullif(t.raw->>'Type', ''),
  description    = coalesce(t.raw->>'Begivenhed', t.description)
where t.platform = 'Saxo Bank' and t.quantity is not null and t.price_currency is null;

update public.transactions t set
  fx_cost = nullif(abs(coalesce(nullif(t.raw->>'Omregningsomkostninger', '')::numeric, 0)), 0)
where t.platform = 'Saxo Bank' and t.quantity is null and t.fx_cost is null
  and t.raw ? 'Omregningsomkostninger';

-- Every trade in one list. Demant trades stay in their own table (approval flow, monthly job)
-- and appear here with the EquatePlus account; pending Demant trades are left out.
--
-- One sign rule for every row:
--   amount   = cash in (+) or out (-) of the account, in DKK, costs included:
--              buy -, sell +, deposit +, withdrawal -, dividend +, interest +, fee -
--   quantity = number of shares, always positive; type says the direction
--   fees     = the trade's costs, positive (already inside amount)
-- demant_transactions stores amounts as positive numbers, so its buys are turned negative here.
-- security_invoker makes the view obey the tables' access rules.
create or replace view public.all_transactions
with (security_invoker = true) as
select
  t.id::text            as id,
  'transactions'        as source_table,
  a.owner, a.platform, a.name as account, a.account_type,
  t.trade_date, t.type, t.security_name, t.symbol, t.isin,
  t.quantity, t.price, t.amount, t.currency, t.fees,
  t.account_id, t.settle_date, t.price_currency, t.fx_rate, t.fx_cost, t.asset_type,
  t.external_id, t.description
from public.transactions t
left join public.accounts a on a.id = t.account_id
union all
select
  d.id::text, 'demant_transactions',
  a.owner, a.platform, a.name, a.account_type,
  d.date, d.type, 'Demant', 'DEMANT.CO', null,
  d.shares, case when d.shares > 0 then d.amount / d.shares end,
  case when d.type = 'buy' then -d.amount else d.amount end, d.currency, 0,
  a.id, d.date, d.currency, null, null, 'Stock',
  null, null
from public.demant_transactions d
left join lateral (
  select * from public.accounts
  where account_type = 'employee_shares' and platform = 'EquatePlus' and not closed
  order by created_at limit 1
) a on true
where d.status = 'approved';

grant select on public.all_transactions to authenticated;
