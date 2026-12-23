// Gebündelter Start der App: eine Anfrage statt rund zehn (Liste, Gruppen, geteilte Listen, Admin-Recht, Kurse).
// Die Listen liest der Nutzer-Client (Row Level Security wie im Browser), die Kurse der Service-Client.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { getProfiles, getQuotes } from "./finnhub.ts";
import { getEvents } from "./fundamentals.ts";
import { getSignals } from "./signals.ts";

/** Obergrenze wie bei den übrigen Sammelabfragen der market-Function. */
const MAX_SYMBOLS = 200;

export type StartData = {
  admin: boolean;
  items: unknown[];
  groups: unknown[];
  /** `null`, wenn die geteilten Listen gerade nicht lesbar sind (die eigene Liste bleibt trotzdem stehen) */
  sharedLists: unknown[] | null;
  sharedItems: unknown[] | null;
  quotes: unknown[];
};

/** Fehler beim Lesen der eigenen Liste; die App zeigt dann ihren gespeicherten Stand. */
export class StartError extends Error {}

/** Nutzer ohne Zugang. */
export class ForbiddenError extends Error {}

/** `access`: Zugangsprüfung, läuft neben den Listenabfragen (die schützt ohnehin Row Level Security) und zählt vor den Kursen. */
export async function getStart(user: SupabaseClient, admin: SupabaseClient, access: PromiseLike<boolean>): Promise<StartData> {
  const [allowed, it, gr, sl, si, ad] = await Promise.all([
    access,
    user.from("watchlist_items").select("id, symbol, name, group_id, position").order("position"),
    user.from("watchlist_groups").select("id, name, position, collapsed, currency").order("position"),
    user
      .from("shared_lists")
      .select("id, name, owner_id, owner_name, members:shared_list_members(email)")
      .order("created_at"),
    user
      .from("shared_list_items")
      .select("id, list_id, symbol, name, added_by, added_by_name, position")
      .order("position"),
    user.rpc("is_admin"),
  ]);
  if (!allowed) throw new ForbiddenError();
  if (it.error || gr.error) throw new StartError(String((it.error ?? gr.error)?.message));
  const sharedOk = !sl.error && !si.error;
  const items = (it.data ?? []) as { symbol: string }[];
  const sharedItems = sharedOk ? ((si.data ?? []) as { symbol: string }[]) : [];
  const symbols = startSymbols(items, sharedItems);
  return {
    admin: !ad.error && ad.data === true,
    items,
    groups: gr.data ?? [],
    sharedLists: sharedOk ? (sl.data ?? []) : null,
    sharedItems: sharedOk ? sharedItems : null,
    quotes: await getQuotes(admin, symbols, { start: true }),
  };
}

/** Logos, Quartalstermine und Analysten-Signale in einem Aufruf; jedes Teil darf einzeln fehlen. */
export async function getExtras(admin: SupabaseClient, symbols: unknown[]) {
  const part = symbols.slice(0, MAX_SYMBOLS);
  const [profiles, events, signals] = await Promise.all([
    getProfiles(admin, part).catch((e) => (console.error("extras profiles", e), [])),
    getEvents(admin, part).catch((e) => (console.error("extras events", e), [])),
    getSignals(admin, part).catch((e) => (console.error("extras signals", e), [])),
  ]);
  return { profiles, events, signals };
}

/** Symbole der eigenen und der geteilten Listen ohne Doppelte, höchstens MAX_SYMBOLS. */
export function startSymbols(...lists: { symbol: string }[][]): string[] {
  return [...new Set(lists.flat().map((i) => i.symbol))].slice(0, MAX_SYMBOLS);
}
