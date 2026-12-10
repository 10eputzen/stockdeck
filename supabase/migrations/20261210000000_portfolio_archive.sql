-- Depots archivieren statt löschen: Buchungen bleiben erhalten und in der Aktivitätsliste sichtbar,
-- das Depot verschwindet aus der Positionsansicht. Die vorhandenen Update-Policies gelten weiter.
alter table public.portfolios add column archived boolean not null default false;
