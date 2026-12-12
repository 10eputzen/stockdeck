-- Kostenmethode je Depot: Durchschnittskosten (Standard, wie bisher) oder FIFO.
-- Wirkt auf Einstand, realisierten Gewinn und Haltedauer in Positionen und Aktivitäten. Der Steuerbericht rechnet immer FIFO.
alter table public.portfolios
  add column cost_method text not null default 'average' check (cost_method in ('average', 'fifo'));
