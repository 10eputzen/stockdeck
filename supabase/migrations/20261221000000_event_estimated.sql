-- Quartalstermine außerhalb der USA sind teils nur geschätzt (#74)
alter table public.symbol_events add column estimated boolean not null default false;
