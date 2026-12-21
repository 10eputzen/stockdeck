// Quartalstermine (24 h in `symbol_events`) und Kennzahlen (12 h im Speicher) vom Kursanbieter.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { provider, SYMBOL_RE, type EarningsEvent, type Metrics } from "./providers/index.ts";

export type { EarningsEvent, Metrics };

const EVENT_TTL_MS = 24 * 3600_000;
const MAX_FETCH = 40;

const day = (d: Date) => d.toISOString().slice(0, 10);

async function fetchEvent(symbol: string): Promise<EarningsEvent> {
  const next = await provider().earnings(symbol);
  return {
    symbol,
    next_date: null,
    hour: null,
    quarter: null,
    fiscal_year: null,
    eps_estimate: null,
    revenue_estimate: null,
    estimated: false,
    ...next,
    fetched_at: new Date().toISOString(),
  };
}

/** Nächster Quartalstermin je Symbol, 24 h in `symbol_events` gemerkt. `admin` = Service-Role. */
export async function getEvents(admin: SupabaseClient, input: unknown[]): Promise<EarningsEvent[]> {
  const symbols = [...new Set(input.map(String))].filter((s) => SYMBOL_RE.test(s)).slice(0, 200);
  if (symbols.length === 0) return [];
  const { data: cached } = await admin.from("symbol_events").select("*").in("symbol", symbols);
  const today = day(new Date());
  const result = new Map<string, EarningsEvent>(
    (cached ?? [])
      .filter((e) => Date.now() - new Date(e.fetched_at).getTime() < EVENT_TTL_MS)
      // Ein vergangener Termin ist veraltet, auch wenn der Cache noch frisch ist
      .filter((e) => !e.next_date || e.next_date >= today)
      .map((e) => [e.symbol, e as EarningsEvent]),
  );
  // Finnhub erlaubt 60 Abrufe pro Minute; der Rest kommt beim nächsten Aufruf dran
  const missing = symbols.filter((s) => !result.has(s)).slice(0, MAX_FETCH);
  const fetched = await Promise.all(
    missing.map((s) =>
      fetchEvent(s).catch((e) => {
        console.error("earnings", s, e);
        return null;
      })
    ),
  );
  const rows = fetched.filter((e): e is EarningsEvent => e !== null);
  if (rows.length) await admin.from("symbol_events").upsert(rows);
  for (const r of rows) result.set(r.symbol, r);
  return symbols.map((s) => result.get(s)).filter((e): e is EarningsEvent => Boolean(e));
}

const metricCache = new Map<string, { until: number; value: Metrics }>();

/** Kennzahlen eines Werts, 12 h im Speicher der Function gemerkt (ohne Kennzahlen 10 min). */
export async function getMetrics(symbol: string): Promise<Metrics> {
  const hit = metricCache.get(symbol);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await provider().metrics(symbol);
  if (metricCache.size > 500) metricCache.clear();
  // Nur die Spanne (Kennzahlen gedrosselt): bald neu versuchen
  const ttl = value.source === "yahoo-range" ? 10 * 60_000 : 12 * 3600_000;
  metricCache.set(symbol, { until: Date.now() + ttl, value });
  return value;
}
