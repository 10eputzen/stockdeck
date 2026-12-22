-- Anzeigewährung je Watchlist-Gruppe (#92); leer = Handelswährung jedes Werts
alter table public.watchlist_groups
  add column currency text check (currency in ('EUR', 'USD'));
