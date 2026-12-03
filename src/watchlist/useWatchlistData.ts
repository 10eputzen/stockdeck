import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { readCache, writeCache } from "../lib/cache";
import { afterServerRefresh, staleSymbols } from "../lib/staleQuotes";
import { FULL_REFRESH_MS, marketActive, quoteInterval } from "../lib/marketHours";
import { isCrypto } from "../lib/symbols";
import {
  fetchExtras,
  fetchQuotes,
  fetchStart,
  httpStatus,
  type EarningsEvent,
  type Group,
  type Profile,
  type Quote,
  type SharedItem,
  type SharedList,
  type Signals,
  type StartData,
  type WatchItem,
} from "../lib/supabase";

/** Beim Zurückkehren in den Tab neu laden (geteilte Listen ändern andere), höchstens alle 30 s */
const REVISIT_MS = 30_000;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Snapshot = {
  allowed: boolean;
  items: WatchItem[];
  groups: Group[];
  admin?: boolean;
  sharedLists?: SharedList[];
  sharedItems?: SharedItem[];
  quotes: Record<string, Quote>;
  profiles: Record<string, Profile>;
  events?: Record<string, EarningsEvent>;
  signals?: Record<string, Signals>;
  updated: string | null;
};

/**
 * Daten der Watchlist: zeigt sofort den letzten Stand aus dem Browser-Cache, lädt im Hintergrund
 * mit einem Aufruf Liste und gespeicherte Kurse, danach Logos, Termine, Signale und frische Kurse. Kurse alle 30 s im Handel, sonst alle 15 min,
 * und nur bei sichtbarem Tab.
 */
export function useWatchlistData(userId: string) {
  // Letzten Stand sofort zeigen, frische Daten kommen im Hintergrund
  const [cached] = useState(() => readCache<Snapshot>(`snap2:${userId}`));
  const [allowed, setAllowed] = useState<boolean | null>(
    cached?.allowed ?? null,
  );
  const [items, setItems] = useState<WatchItem[] | null>(cached?.items ?? null);
  const [groups, setGroups] = useState<Group[]>(cached?.groups ?? []);
  const [admin, setAdmin] = useState(cached?.admin ?? false);
  const [sharedLists, setSharedLists] = useState<SharedList[]>(
    cached?.sharedLists ?? [],
  );
  const [sharedItems, setSharedItems] = useState<SharedItem[]>(
    cached?.sharedItems ?? [],
  );
  const [quotes, setQuotes] = useState<Record<string, Quote>>(
    cached?.quotes ?? {},
  );
  const [profiles, setProfiles] = useState<Record<string, Profile>>(
    cached?.profiles ?? {},
  );
  const [events, setEvents] = useState<Record<string, EarningsEvent>>(
    cached?.events ?? {},
  );
  const [signals, setSignals] = useState<Record<string, Signals>>(
    cached?.signals ?? {},
  );
  const [error, setError] = useState<string | null>(null);
  const lastLoad = useRef(0);
  // Läuft gerade eine Aktualisierung? Dann zeigt die Oberfläche den letzten Stand dezent als „alt“ an.
  const [pending, setPending] = useState(0);
  const refreshing = pending > 0;
  const [updated, setUpdated] = useState<Date | null>(
    cached?.updated ? new Date(cached.updated) : null,
  );

  useEffect(() => {
    if (allowed === null || items === null) return;
    writeCache(`snap2:${userId}`, {
      allowed,
      items,
      groups,
      admin,
      sharedLists,
      sharedItems,
      quotes,
      profiles,
      events,
      signals,
      updated: updated?.toISOString() ?? null,
    } satisfies Snapshot);
  }, [userId, allowed, items, groups, admin, sharedLists, sharedItems, quotes, profiles, events, signals, updated]);

  const mergeQuotes = useCallback((qs: Quote[]) => {
    setQuotes((old) => ({ ...old, ...Object.fromEntries(qs.map((q) => [q.symbol, q])) }));
  }, []);

  const loadQuotes = useCallback(async (symbols: string[], swr = false) => {
    if (symbols.length === 0) return;
    setPending((n) => n + 1);
    try {
      mergeQuotes(await fetchQuotes(symbols, { swr }));
      setUpdated(new Date());
      setError(null);
    } catch {
      setError(t("watchlist.errLoadQuotes"));
    } finally {
      setPending((n) => n - 1);
    }
  }, [mergeQuotes]);

  const loadAllInner = useCallback(async () => {
    lastLoad.current = Date.now();
    // Ein Aufruf liefert Liste, Gruppen, geteilte Listen, Admin-Recht und die gespeicherten Kurse
    let start: StartData;
    try {
      start = await fetchStart();
    } catch (e) {
      const status = httpStatus(e);
      if (status === 403) {
        setAllowed(false);
        return;
      }
      // Netzfehler: beim Stand aus dem Cache bleiben statt „Kein Zugang“ zu zeigen
      setItems((old) => old ?? []);
      setError(t(status === undefined ? "watchlist.errOfflineCached" : "watchlist.errLoadWatchlist"));
      return;
    }
    setAllowed(true);
    setAdmin(start.admin);
    // Unveränderte Liste nicht neu setzen, sonst zeichnet sich alles ohne Grund neu
    setItems((old) => (same(old, start.items) ? old : start.items));
    setGroups((old) => (same(old, start.groups) ? old : start.groups));
    // Geteilte Listen sind Zusatz: Fehler dort lassen die eigene Liste stehen
    if (start.sharedLists && start.sharedItems) {
      const { sharedLists: sl, sharedItems: si } = start;
      setSharedLists((old) => (same(old, sl) ? old : sl));
      setSharedItems((old) => (same(old, si) ? old : si));
    }
    mergeQuotes(start.quotes);
    const symbols = uniqueSymbols(start.items, start.sharedItems ?? []);
    // Gespeicherte Kurse sind sofort da; ältere erneuert der Server gerade, kurz danach frisch holen
    const stale = staleSymbols(symbols, start.quotes);
    if (stale.length === 0) {
      setUpdated(new Date());
      setError(null);
    }
    await Promise.all([
      // Logos, Termine und Signale sind Zierde: Fehler dort stören nicht
      fetchExtras(symbols)
        .then(({ profiles: ps, events: es, signals: ss }) => {
          setProfiles((old) => ({ ...old, ...Object.fromEntries(ps.map((p) => [p.symbol, p])) }));
          setEvents((old) => ({ ...old, ...Object.fromEntries(es.map((e) => [e.symbol, e])) }));
          setSignals((old) => ({ ...old, ...Object.fromEntries(ss.map((x) => [x.symbol, x])) }));
        })
        .catch(() => {}),
      stale.length > 0 &&
        afterServerRefresh().then(() => loadQuotes(stale)),
    ]);
  }, [loadQuotes, mergeQuotes]);

  const loadAll = useCallback(async () => {
    setPending((n) => n + 1);
    try {
      await loadAllInner();
    } finally {
      setPending((n) => n - 1);
    }
  }, [loadAllInner]);

  useEffect(() => {
    // Einmal beim Start; der Aufruf prüft zugleich den Zugang (403 = kein Zugang).
    // Per Timer, damit der doppelte Effekt im StrictMode nur einen Aufruf auslöst.
    const id = setTimeout(loadAll);
    return () => clearTimeout(id);
  }, [loadAll]);

  const symbolKey = uniqueSymbols(items ?? [], sharedItems).join(",");
  // Polling: im verborgenen Tab aussetzen (beim Zurückkehren lädt der Sichtbarkeits-Handler nach)
  useEffect(() => {
    if (!allowed || !symbolKey) return;
    const symbols = symbolKey.split(",");
    // Kryptowerte handeln rund um die Uhr: außerhalb der Börsenzeiten nur sie im Minutentakt, den Rest alle 15 min
    const crypto = symbols.filter(isCrypto);
    let id: ReturnType<typeof setTimeout>;
    let lastFull = Date.now();
    const tick = () => {
      if (document.visibilityState === "visible") {
        if (marketActive() || Date.now() - lastFull >= FULL_REFRESH_MS - 1000) {
          lastFull = Date.now();
          loadQuotes(symbols, true);
        } else loadQuotes(crypto, true);
      }
      id = setTimeout(tick, quoteInterval(new Date(), crypto.length > 0));
    };
    id = setTimeout(tick, quoteInterval(new Date(), crypto.length > 0));
    return () => clearTimeout(id);
  }, [allowed, symbolKey, loadQuotes]);

  // Zurück im Tab: Änderungen der anderen an geteilten Listen holen
  useEffect(() => {
    if (!allowed) return;
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current > REVISIT_MS)
        loadAll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [allowed, loadAll]);

  return {
    allowed,
    items,
    setItems,
    groups,
    setGroups,
    admin,
    sharedLists,
    setSharedLists,
    sharedItems,
    setSharedItems,
    quotes,
    profiles,
    events,
    signals,
    error,
    setError,
    updated,
    loadAll,
    refreshing,
  };
}

/** Symbole der eigenen und der geteilten Listen, ohne Doppelte (Kurse je Symbol nur einmal holen). */
export function uniqueSymbols(...lists: { symbol: string }[][]): string[] {
  return [...new Set(lists.flat().map((i) => i.symbol))];
}
