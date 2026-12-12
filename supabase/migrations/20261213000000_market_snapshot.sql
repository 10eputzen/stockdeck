-- Market map: one shared snapshot of the largest US stocks (rebuilt by the market function),
-- and shares outstanding on the cached company profiles.
alter table public.symbol_profiles add column if not exists shares_out numeric;

create table public.market_snapshot (
  id text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.market_snapshot enable row level security;
-- Writes only with the service role (market function); it bypasses RLS.
create policy "Snapshot lesen" on public.market_snapshot
  for select to authenticated using ((select public.is_allowed()));
revoke insert, update, delete on public.market_snapshot from authenticated, anon;
