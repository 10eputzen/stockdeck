// Signale je Wert: Analysten, Kursziel, Quartalszahlen-Überraschung, Leerverkauf und Insider-Handel
// vom Kursanbieter, dazu Technik aus den Tageskursen. Reine Information, keine Empfehlung.
// Gemerkt 12 h in `symbol_signals`.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { getChart } from "./history.ts";
import { NO_SIGNALS, provider, SYMBOL_RE, type Analysts, type Insiders, type InsiderTx, type Short, type Surprise, type Target } from "./providers/index.ts";
import { technicals, type Technicals } from "./technicals.ts";

export type { Analysts, Insiders, InsiderTx, Short, Surprise, Target, Technicals };

const TTL_MS = 12 * 3600_000;
const MAX_FETCH = 12;

export type Signals = {
  symbol: string;
  analysts: Analysts | null;
  target: Target | null;
  earnings: Surprise[];
  insiders: Insiders | null;
  short: Short | null;
  technicals: Technicals | null;
  fetched_at: string;
};

export async function fetchSignals(symbol: string): Promise<Signals> {
  const [data, chart] = await Promise.all([provider().signals(symbol).catch((e) => {
      console.error("signals", symbol, e);
      return NO_SIGNALS;
    }),
    getChart(symbol, "1y").catch(() => null)]);
  const bars = chart?.bars ?? [];
  return {
    symbol,
    ...data,
    technicals: technicals(bars.map((b) => b.c), bars.map((b) => b.h)),
    fetched_at: new Date().toISOString(),
  };
}

/** Signale je Symbol, 12 h in `symbol_signals` gemerkt. `admin` = Service-Role. */
export async function getSignals(admin: SupabaseClient, input: unknown[]): Promise<Signals[]> {
  const symbols = [...new Set(input.map(String))].filter((s) => SYMBOL_RE.test(s)).slice(0, 200);
  if (symbols.length === 0) return [];
  const { data: cached } = await admin.from("symbol_signals").select("symbol, data, fetched_at").in("symbol", symbols);
  const result = new Map<string, Signals>(
    (cached ?? [])
      .filter((r) => Date.now() - new Date(r.fetched_at).getTime() < TTL_MS)
      .map((r) => [r.symbol, r.data as Signals]),
  );
  // Finnhub erlaubt 60 Abrufe pro Minute; der Rest kommt beim nächsten Aufruf dran
  const missing = symbols.filter((s) => !result.has(s)).slice(0, MAX_FETCH);
  const fetched = await Promise.all(missing.map(fetchSignals));
  if (fetched.length) {
    const { error } = await admin
      .from("symbol_signals")
      .upsert(fetched.map((s) => ({ symbol: s.symbol, data: s, fetched_at: s.fetched_at })));
    if (error) console.error("signals upsert", error);
  }
  for (const s of fetched) result.set(s.symbol, s);
  return symbols.map((s) => result.get(s)).filter((s): s is Signals => Boolean(s));
}
