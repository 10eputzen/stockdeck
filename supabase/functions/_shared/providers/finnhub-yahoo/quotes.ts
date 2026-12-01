// Kurse, Suche und Firmenprofile: US-Werte über Finnhub (Vor-/Nachbörse von Yahoo), andere Börsen
// über Yahoo (inoffiziell, nur privat), Kryptowerte über Yahoo und CoinGecko.
import { SYMBOL_RE, type ProfileData, type Quote, type SearchResult } from "../types.ts";
import { isUsSymbol, yahooFetch, yahooQuote, yahooSearch, yahooSymbol } from "./yahoo.ts";
import { coinProfile, cryptoHits, cryptoName, cryptoQuery, isCryptoSymbol } from "./crypto.ts";
import { finnhub } from "./finnhub.ts";

export async function search(query: string): Promise<SearchResult[]> {
  const q = query.trim().slice(0, 40);
  if (!q) return [];
  // „btc-usdt“, „BTCUSDT“: Yahoo kennt nur „btc“, das Dollar-Paar kommt dann zuerst
  const pair = cryptoQuery(q);
  const [us, yahoo] = await Promise.all([
    pair ? Promise.resolve([] as SearchResult[]) : finnhub("/search", { q, exchange: "US" })
      .then((data) =>
        (data.result ?? [])
          .filter((r: { type: string }) => r.type === "Common Stock" || r.type === "ADR")
          .map((r: { symbol: string; description: string }) => ({ symbol: r.symbol, name: r.description }))
      )
      .catch(() => [] as SearchResult[]),
    yahooSearch(pair?.base ?? q, 10).catch(() => []),
  ]);
  // Yahoo liefert US-Werte ohne Endung; die kommen schon von Finnhub
  const extra = yahoo
    .filter((y) => y.type !== "CRYPTOCURRENCY" && !isUsSymbol(y.symbol) && SYMBOL_RE.test(y.symbol))
    .map((y) => ({ symbol: y.symbol, name: y.exchange ? `${y.name} · ${y.exchange}` : y.name }));
  const crypto = (await cryptoHits(yahoo, pair?.currency)).filter((c) => SYMBOL_RE.test(c.symbol));
  // Sucht jemand nach einem Coin („btc“, „solana“), stehen die Kryptopaare oben, sonst unter den Aktien
  const coinFirst = !!pair || yahoo[0]?.type === "CRYPTOCURRENCY";
  const seen = new Set<string>();
  return (coinFirst ? [...crypto, ...us.slice(0, 7), ...extra] : [...us.slice(0, 7), ...crypto, ...extra])
    .filter((r) => !seen.has(r.symbol) && seen.add(r.symbol))
    .slice(0, 12);
}

type Ext = Pick<Quote, "ext_session" | "ext_price" | "ext_change_pct" | "ext_time">;
const NO_EXT: Ext = { ext_session: null, ext_price: null, ext_change_pct: null, ext_time: null };

/**
 * Letzter vor- oder nachbörslicher Kurs aus Yahoos Chartdaten (inoffiziell, nur privat).
 * Fehler werden geschluckt: ohne Yahoo gibt es eben keine Zeile „Nachbörslich“.
 */
async function extendedHours(symbol: string): Promise<Ext> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}` +
      "?interval=5m&range=1d&includePrePost=true";
    const res = await yahooFetch(url);
    if (!res.ok) return NO_EXT;
    const r = (await res.json())?.chart?.result?.[0];
    const period = r?.meta?.currentTradingPeriod;
    const ts: number[] = r?.timestamp ?? [];
    const close: (number | null)[] = r?.indicators?.quote?.[0]?.close ?? [];
    if (!period || ts.length === 0) return NO_EXT;

    let i = ts.length - 1;
    while (i >= 0 && close[i] == null) i--;
    if (i < 0) return NO_EXT;
    const t = ts[i];
    const price = close[i] as number;

    let session: "pre" | "post" | null = null;
    let base: number | undefined;
    if (t >= period.regular.end) {
      session = "post";
      base = r.meta.regularMarketPrice;
    } else if (t < period.regular.start) {
      session = "pre";
      // Vor Börsenstart ist regularMarketPrice der letzte Schlusskurs (der angezeigte Kurs);
      // chartPreviousClose wäre der Schluss davor und liefert die falsche Richtung
      base = r.meta.regularMarketPrice ?? r.meta.chartPreviousClose ?? r.meta.previousClose;
    }
    if (!session || !base) return NO_EXT;
    return {
      ext_session: session,
      ext_price: Math.round(price * 100) / 100,
      ext_change_pct: Math.round(((price - base) / base) * 10000) / 100,
      ext_time: new Date(t * 1000).toISOString(),
    };
  } catch (e) {
    console.error("yahoo", symbol, e);
    return NO_EXT;
  }
}

/** Einen Kurs frisch holen: US über Finnhub (plus Vor-/Nachbörse von Yahoo), sonst Yahoo. */
export async function quote(symbol: string): Promise<Quote | null> {
  try {
    if (!isUsSymbol(symbol)) {
      const y = await yahooQuote(symbol);
      if (!y) return null;
      return {
        ext_session: null,
        ext_price: null,
        ext_change_pct: null,
        ext_time: null,
        symbol,
        price: y.price,
        change: Math.round((y.price - y.prev_close) * 10000) / 10000,
        change_pct: y.prev_close ? Math.round(((y.price - y.prev_close) / y.prev_close) * 10000) / 100 : 0,
        prev_close: y.prev_close,
        day_high: y.day_high,
        day_low: y.day_low,
        quote_time: y.quote_time,
        currency: y.currency,
        fetched_at: new Date().toISOString(),
      };
    }
    const [q, ext] = await Promise.all([finnhub("/quote", { symbol }), extendedHours(symbol)]);
    // Finnhub liefert für unbekannte Symbole lauter Nullen
    if (!q || (q.c === 0 && q.pc === 0)) return null;
    return {
      ...ext,
      symbol,
      price: q.c,
      change: q.d,
      change_pct: q.dp,
      prev_close: q.pc,
      day_high: q.h,
      day_low: q.l,
      quote_time: q.t ? new Date(q.t * 1000).toISOString() : null,
      currency: "USD",
      fetched_at: new Date().toISOString(),
    };
  } catch (e) {
    console.error(symbol, e);
    return null;
  }
}

/** Name und Logo; leere Antworten sind gültig (der Cache merkt sie, damit unbekannte Symbole nicht jedes Mal abgefragt werden). */
export async function profile(symbol: string): Promise<ProfileData> {
  if (isCryptoSymbol(symbol)) {
    const [coin, y] = await Promise.all([coinProfile(symbol).catch(() => null), yahooQuote(symbol).catch(() => null)]);
    const name = coin?.name ?? (y?.name ? cryptoName(y.name) : null);
    return { name, logo_url: coin?.logo ?? null };
  }
  if (!isUsSymbol(symbol)) {
    const y = await yahooQuote(symbol);
    return { name: y?.name ?? null, logo_url: null };
  }
  const p = await finnhub("/stock/profile2", { symbol });
  return { name: p?.name || null, logo_url: p?.logo || null };
}
