-- Eigene Anlageklasse je Symbol für den Steuerreport (Aktien, Fonds, Derivate, Krypto, Sonstige).
-- Ohne Eintrag schätzt die App die Klasse aus Symbol, ISIN und Name.
create table public.asset_classes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9.\-:]{1,20}$'),
  asset_class text not null check (asset_class in ('stock', 'fund', 'derivative', 'crypto', 'other')),
  updated_at timestamptz not null default now(),
  primary key (user_id, symbol)
);
alter table public.asset_classes enable row level security;
create policy "eigene Anlageklassen lesen" on public.asset_classes
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_allowed()));
create policy "eigene Anlageklassen anlegen" on public.asset_classes
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_allowed()));
create policy "eigene Anlageklassen ändern" on public.asset_classes
  for update to authenticated
  using (user_id = (select auth.uid()) and (select public.is_allowed()))
  with check (user_id = (select auth.uid()) and (select public.is_allowed()));
create policy "eigene Anlageklassen löschen" on public.asset_classes
  for delete to authenticated
  using (user_id = (select auth.uid()) and (select public.is_allowed()));
