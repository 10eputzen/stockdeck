-- Lange Kursreihen für den Depotverlauf, einmal täglich je Wert ergänzt; nur die Edge Function liest und schreibt.
-- `first`: Datum, ab dem die Reihe vollständig ist; `day`: Tag der letzten Ergänzung
create table public.symbol_history (
  symbol text primary key,
  first date not null,
  day date not null,
  data jsonb not null
);
alter table public.symbol_history enable row level security;
