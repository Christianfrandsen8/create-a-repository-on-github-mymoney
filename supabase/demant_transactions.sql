-- Demant employee shares (EquatePlus, § 7 P): one row per purchase or sale.
--
-- Creates:
--   table    public.demant_transactions          the trades
--   view     public.demant_transactions_running  the trades with year, price and running totals
--   function public.add_demant_transaction(...)  THE way to add a trade: used by the website
--                                                 and by scripts/demant_transactions.py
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

-- Recreated below; dropping first lets its columns change between versions.
drop view if exists public.demant_transactions_running;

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

-- Adds one trade. Both the website and scripts/demant_transactions.py call this, so the
-- same rules apply wherever a trade comes from:
--   * shares are rounded to 5 decimals and amounts to 2, currency is upper-cased;
--   * adding a trade that is already stored does nothing (safe to re-run an import);
--   * a sale can't be for more shares than were held on that date.
-- Returns {"id": "<uuid>", "created": true|false}; false means it was already stored.
-- It runs with the caller's rights, so the household-only rule above still applies.
create or replace function public.add_demant_transaction(
  p_date     date,
  p_type     text,
  p_shares   numeric,
  p_amount   numeric,
  p_currency text default 'DKK'
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_type     text    := lower(trim(p_type));
  v_shares   numeric := round(p_shares, 5);
  v_amount   numeric := round(p_amount, 2);
  v_currency text    := upper(coalesce(nullif(trim(p_currency), ''), 'DKK'));
  v_held     numeric;
  v_id       uuid;
begin
  if p_date is null then
    raise exception 'A date is required';
  end if;
  if v_type is null or v_type not in ('buy', 'sell') then
    raise exception 'Type must be buy or sell, not %', coalesce(p_type, 'empty');
  end if;
  if v_shares is null or v_shares <= 0 then
    raise exception 'Shares must be more than 0';
  end if;
  if v_amount is null or v_amount < 0 then
    raise exception 'Amount must be 0 or more';
  end if;

  select t.id into v_id
  from demant_transactions t
  where t.date = p_date and t.type = v_type and t.shares = v_shares and t.amount = v_amount;
  if found then
    return jsonb_build_object('id', v_id, 'created', false);
  end if;

  if v_type = 'sell' then
    select coalesce(sum(case when t.type = 'buy' then t.shares else -t.shares end), 0)
      into v_held
    from demant_transactions t
    where t.date <= p_date;
    if v_shares > v_held then
      raise exception 'Cannot sell % shares on %: only % held then', v_shares, p_date, v_held;
    end if;
  end if;

  insert into demant_transactions (date, type, shares, amount, currency)
  values (p_date, v_type, v_shares, v_amount, v_currency)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'created', true);
end;
$$;

revoke all on function public.add_demant_transaction(date, text, numeric, numeric, text) from public, anon;
grant execute on function public.add_demant_transaction(date, text, numeric, numeric, text) to authenticated;
