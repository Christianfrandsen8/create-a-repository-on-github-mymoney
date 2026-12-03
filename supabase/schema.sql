-- MyMoney database schema for Supabase.
--
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again: everything is created only if missing.
--
-- Access model: only email addresses listed in public.household_members can read or
-- write anything, including the uploaded CSV files. Add your two emails at the bottom.

-- ---------------------------------------------------------------------------
-- Who is allowed in
-- ---------------------------------------------------------------------------
create table if not exists public.household_members (
  email        text primary key check (email = lower(email)),
  display_name text,
  created_at   timestamptz not null default now()
);

create or replace function public.is_household_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.household_members
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke all on function public.is_household_member() from public;
grant execute on function public.is_household_member() to authenticated;

-- ---------------------------------------------------------------------------
-- The app's working state (holdings, schedules, settings) as one JSON document
-- ---------------------------------------------------------------------------
create table if not exists public.app_state (
  id         smallint primary key default 1 check (id = 1),
  state      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

-- ---------------------------------------------------------------------------
-- CSV imports: one row per uploaded file (the file itself is in Storage)
-- ---------------------------------------------------------------------------
create table if not exists public.csv_imports (
  id             uuid primary key default gen_random_uuid(),
  file_name      text not null,
  storage_path   text,
  file_size      integer,
  platform       text not null,
  owner          text,
  kind           text not null check (kind in ('transactions', 'holdings')),
  profile_name   text,
  row_count      integer not null default 0,
  inserted_count integer not null default 0,
  uploaded_by    uuid default auth.uid(),
  created_at     timestamptz not null default now()
);

-- Saved column mappings, so a second file from the same source imports automatically
create table if not exists public.csv_profiles (
  name             text primary key,
  platform         text not null,
  kind             text not null check (kind in ('transactions', 'holdings')),
  header_signature text not null,
  mapping          jsonb not null,
  updated_at       timestamptz not null default now()
);

-- Normalised transaction rows parsed from the CSV files
create table if not exists public.transactions (
  id            bigint generated always as identity primary key,
  import_id     uuid not null references public.csv_imports (id) on delete cascade,
  platform      text not null,
  owner         text,
  account       text,
  trade_date    date,
  settle_date   date,
  type          text not null default 'other'
                check (type in ('buy', 'sell', 'dividend', 'deposit', 'withdrawal',
                                'fee', 'interest', 'tax', 'transfer', 'other')),
  raw_type      text,
  security_name text,
  symbol        text,
  isin          text,
  quantity      numeric,
  price         numeric,
  amount        numeric,
  currency      text,
  fees          numeric,
  fx_rate       numeric,
  external_id   text,
  description   text,
  row_hash      text not null unique,   -- stops the same row being imported twice
  raw           jsonb not null,         -- the original CSV row, untouched
  created_at    timestamptz not null default now()
);

create index if not exists transactions_trade_date_idx on public.transactions (trade_date desc);
create index if not exists transactions_platform_idx   on public.transactions (platform);
create index if not exists transactions_isin_idx       on public.transactions (isin);
create index if not exists transactions_import_idx     on public.transactions (import_id);

-- ---------------------------------------------------------------------------
-- Row level security: household members only
-- ---------------------------------------------------------------------------
alter table public.household_members enable row level security;
alter table public.app_state         enable row level security;
alter table public.csv_imports       enable row level security;
alter table public.csv_profiles      enable row level security;
alter table public.transactions      enable row level security;

drop policy if exists "members read members" on public.household_members;
create policy "members read members" on public.household_members
  for select to authenticated using (public.is_household_member());

drop policy if exists "members only" on public.app_state;
create policy "members only" on public.app_state
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.csv_imports;
create policy "members only" on public.csv_imports
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.csv_profiles;
create policy "members only" on public.csv_profiles
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

drop policy if exists "members only" on public.transactions;
create policy "members only" on public.transactions
  for all to authenticated
  using (public.is_household_member()) with check (public.is_household_member());

-- ---------------------------------------------------------------------------
-- Storage bucket for the original CSV files (private)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('csv-imports', 'csv-imports', false)
on conflict (id) do nothing;

drop policy if exists "mymoney members read csv" on storage.objects;
create policy "mymoney members read csv" on storage.objects
  for select to authenticated
  using (bucket_id = 'csv-imports' and public.is_household_member());

drop policy if exists "mymoney members upload csv" on storage.objects;
create policy "mymoney members upload csv" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'csv-imports' and public.is_household_member());

drop policy if exists "mymoney members delete csv" on storage.objects;
create policy "mymoney members delete csv" on storage.objects
  for delete to authenticated
  using (bucket_id = 'csv-imports' and public.is_household_member());

-- ---------------------------------------------------------------------------
-- Your household: put your two email addresses here (lower case), then run.
-- ---------------------------------------------------------------------------
-- insert into public.household_members (email, display_name) values
--   ('you@example.com', 'You'),
--   ('partner@example.com', 'Partner')
-- on conflict (email) do nothing;
