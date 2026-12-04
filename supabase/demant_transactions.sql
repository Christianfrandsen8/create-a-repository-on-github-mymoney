-- Demant employee shares (EquatePlus, § 7 P): one row per purchase or sale.
--
-- Creates:
--   table    public.demant_transactions          the trades
--   view     public.demant_transactions_running  the trades with year, price and running totals
--   function public.add_demant_transaction(...)      THE way to add a trade: used by the website
--                                                     and by scripts/demant_transactions.py
--   function public.approve_demant_transaction(...)  approves a pending trade, optionally corrected
--
-- Trades added automatically (the monthly job, or the app's own check) arrive as 'pending':
-- they don't count until someone approves them in the app. Rejecting one deletes the row.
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
  status       text not null default 'approved' check (status in ('pending', 'approved')),
  created_at   timestamptz not null default now(),

  -- The same trade can't be stored twice (e.g. importing the spreadsheet again).
  constraint demant_transactions_no_duplicates unique (date, type, shares, amount)
);

-- Recreated below; dropping first lets its columns change between versions.
drop view if exists public.demant_transactions_running;

-- Added after the first version of this table.
alter table public.demant_transactions
  add column if not exists status text not null default 'approved'
  check (status in ('pending', 'approved'));

create index if not exists demant_transactions_date_idx on public.demant_transactions (date);

-- Only the household can read or change it.
alter table public.demant_transactions enable row level security;

drop policy if exists "members only" on public.demant_transactions;
create policy "members only" on public.demant_transactions
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- Every transaction with its price and running totals, oldest first.
-- Pending trades are listed but not counted until they are approved.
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
  t.status,
  round(t.amount / t.shares, 4) as price,
  sum(case when t.status <> 'approved' then 0 when t.type = 'buy' then t.shares else -t.shares end) over w as shares_held,
  sum(case when t.status = 'approved' and t.type = 'buy' then t.amount else 0 end) over w as total_contributed,
  sum(case when t.status = 'approved' and t.type = 'sell' then t.amount else 0 end) over w as total_sold
from public.demant_transactions t
window w as (order by t.date, t.type, t.created_at rows between unbounded preceding and current row);

grant select on public.demant_transactions_running to authenticated;

-- Adds one trade. Both the website and scripts/demant_transactions.py call this, so the
-- same rules apply wherever a trade comes from:
--   * shares are rounded to 5 decimals and amounts to 2, currency is upper-cased;
--   * adding a trade that is already stored does nothing (safe to re-run an import);
--   * a pending (automatic) purchase is skipped if that month already has a purchase;
--   * an approved purchase replaces a pending one in the same month (the real numbers
--     from EquatePlus replace the estimate);
--   * a sale can't be for more shares than were held (approved trades) on that date.
-- Returns {"id", "created", "replaced"}; created false means nothing new was stored.
-- It runs with the caller's rights, so the household-only rule above still applies.
drop function if exists public.add_demant_transaction(date, text, numeric, numeric, text);

create or replace function public.add_demant_transaction(
  p_date     date,
  p_type     text,
  p_shares   numeric,
  p_amount   numeric,
  p_currency text default 'DKK',
  p_status   text default 'approved'
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_type     text    := lower(trim(p_type));
  v_status   text    := lower(coalesce(nullif(trim(p_status), ''), 'approved'));
  v_shares   numeric := round(p_shares, 5);
  v_amount   numeric := round(p_amount, 2);
  v_currency text    := upper(coalesce(nullif(trim(p_currency), ''), 'DKK'));
  v_month    date    := date_trunc('month', p_date)::date;
  v_held     numeric;
  v_id       uuid;
  v_existing text;
begin
  if p_date is null then
    raise exception 'A date is required';
  end if;
  if v_type is null or v_type not in ('buy', 'sell') then
    raise exception 'Type must be buy or sell, not %', coalesce(p_type, 'empty');
  end if;
  if v_status not in ('pending', 'approved') then
    raise exception 'Status must be pending or approved, not %', p_status;
  end if;
  if v_shares is null or v_shares <= 0 then
    raise exception 'Shares must be more than 0';
  end if;
  if v_amount is null or v_amount < 0 then
    raise exception 'Amount must be 0 or more';
  end if;

  -- Exactly this trade is already stored: nothing new (but approving it counts as approval).
  select t.id, t.status into v_id, v_existing
  from demant_transactions t
  where t.date = p_date and t.type = v_type and t.shares = v_shares and t.amount = v_amount;
  if found then
    if v_status = 'approved' and v_existing = 'pending' then
      update demant_transactions set status = 'approved' where id = v_id;
      return jsonb_build_object('id', v_id, 'created', false, 'replaced', true);
    end if;
    return jsonb_build_object('id', v_id, 'created', false, 'replaced', false);
  end if;

  if v_type = 'buy' and v_status = 'pending' then
    -- Automatic purchase: only if the month has no purchase yet.
    select t.id into v_id
    from demant_transactions t
    where t.type = 'buy' and date_trunc('month', t.date)::date = v_month
    limit 1;
    if found then
      return jsonb_build_object('id', v_id, 'created', false, 'replaced', false);
    end if;
  end if;

  if v_type = 'buy' and v_status = 'approved' then
    -- Real purchase: replaces that month's estimate, if there is one.
    select t.id into v_id
    from demant_transactions t
    where t.type = 'buy' and t.status = 'pending' and date_trunc('month', t.date)::date = v_month
    order by t.date
    limit 1;
    if found then
      update demant_transactions
      set date = p_date, shares = v_shares, amount = v_amount, currency = v_currency, status = 'approved'
      where id = v_id;
      return jsonb_build_object('id', v_id, 'created', false, 'replaced', true);
    end if;
  end if;

  if v_type = 'sell' then
    select coalesce(sum(case when t.type = 'buy' then t.shares else -t.shares end), 0)
      into v_held
    from demant_transactions t
    where t.date <= p_date and t.status = 'approved';
    if v_shares > v_held then
      raise exception 'Cannot sell % shares on %: only % held then', v_shares, p_date, v_held;
    end if;
  end if;

  insert into demant_transactions (date, type, shares, amount, currency, status)
  values (p_date, v_type, v_shares, v_amount, v_currency, v_status)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'created', true, 'replaced', false);
end;
$$;

revoke all on function public.add_demant_transaction(date, text, numeric, numeric, text, text) from public, anon;
grant execute on function public.add_demant_transaction(date, text, numeric, numeric, text, text) to authenticated;

-- Approves a pending trade, optionally with corrected date, shares or amount
-- (e.g. the exact numbers from EquatePlus). Rejecting is simply deleting the row.
create or replace function public.approve_demant_transaction(
  p_id     uuid,
  p_date   date    default null,
  p_shares numeric default null,
  p_amount numeric default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row  demant_transactions;
  v_held numeric;
begin
  select * into v_row from demant_transactions where id = p_id;
  if not found then
    raise exception 'That trade no longer exists';
  end if;

  v_row.date   := coalesce(p_date, v_row.date);
  v_row.shares := round(coalesce(p_shares, v_row.shares), 5);
  v_row.amount := round(coalesce(p_amount, v_row.amount), 2);
  if v_row.shares <= 0 then
    raise exception 'Shares must be more than 0';
  end if;
  if v_row.amount < 0 then
    raise exception 'Amount must be 0 or more';
  end if;

  if v_row.type = 'sell' then
    select coalesce(sum(case when t.type = 'buy' then t.shares else -t.shares end), 0)
      into v_held
    from demant_transactions t
    where t.date <= v_row.date and t.status = 'approved' and t.id <> p_id;
    if v_row.shares > v_held then
      raise exception 'Cannot sell % shares on %: only % held then', v_row.shares, v_row.date, v_held;
    end if;
  end if;

  update demant_transactions
  set date = v_row.date, shares = v_row.shares, amount = v_row.amount, status = 'approved'
  where id = p_id;

  return jsonb_build_object('id', p_id, 'approved', true);
end;
$$;

revoke all on function public.approve_demant_transaction(uuid, date, numeric, numeric) from public, anon;
grant execute on function public.approve_demant_transaction(uuid, date, numeric, numeric) to authenticated;
