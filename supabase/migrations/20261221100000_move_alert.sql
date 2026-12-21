-- Alarm „X % in N Handelstagen“ (#77): Regelart change_pct_days, je Aktie oder für die ganze Watchlist
alter table public.alert_rules drop constraint alert_rules_kind_check;
alter table public.alert_rules drop constraint alert_rules_kind_symbol_check;
alter table public.alert_rules add constraint alert_rules_kind_check check (
  kind in ('price_above', 'price_below', 'change_pct_day', 'finanzplan_gain', 'finanzplan_stop', 'earnings_tomorrow', 'change_pct_days')
);
alter table public.alert_rules add constraint alert_rules_kind_symbol_check check (
  case
    when kind like 'finanzplan%' then symbol is null
    when kind in ('earnings_tomorrow', 'change_pct_days') then true
    else symbol is not null
  end
);
-- params.days: ganze Zahl von 2 bis 60; params.dir: down, up oder both (beides optional)
alter table public.alert_rules add constraint alert_rules_move_params_check check (
  case
    when kind <> 'change_pct_days' then true
    when params ? 'dir' and params ->> 'dir' not in ('down', 'up', 'both') then false
    when not params ? 'days' then true
    when jsonb_typeof(params -> 'days') <> 'number' then false
    else (params ->> 'days')::numeric between 2 and 60 and (params ->> 'days')::numeric % 1 = 0
  end
);
create unique index alert_rules_move_all_idx on public.alert_rules (user_id)
  where kind = 'change_pct_days' and symbol is null;
create unique index alert_rules_move_symbol_idx on public.alert_rules (user_id, symbol)
  where kind = 'change_pct_days' and symbol is not null;

-- Schlusskurse der abgeschlossenen Tage, einmal täglich je Wert; nur die Edge Function liest und schreibt
create table public.symbol_closes (
  symbol text primary key,
  closes jsonb not null,
  gmtoffset integer not null default 0,
  fetched_at timestamptz not null default now()
);
alter table public.symbol_closes enable row level security;
