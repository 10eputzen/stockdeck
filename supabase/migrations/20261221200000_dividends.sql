-- Dividendentermine je Symbol (#78), geschrieben nur von Edge Functions
create table public.symbol_dividends (
  symbol text primary key,
  ex_date date,
  pay_date date,
  last_amount numeric,
  last_date date,
  currency text,
  fetched_at timestamptz not null default now()
);
alter table public.symbol_dividends enable row level security;
create policy "read for allowed users" on public.symbol_dividends
  for select to authenticated using ((select public.is_allowed()));
