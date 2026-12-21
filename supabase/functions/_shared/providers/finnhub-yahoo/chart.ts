// Kursverlauf aus Yahoos Chartdaten (inoffiziell, nur privat), alle Börsen und Kryptowerte.
import type { Bar, Chart, Range } from "../types.ts";
import { yahooSymbol } from "./yahoo.ts";

/** Kerzen-Intervall je Zeitraum und Länge eines Nachlade-Blocks (Sekunden). */
const PLAN: Record<Range, { interval: string; chunk: number }> = {
  "1d": { interval: "5m", chunk: 5 * 86400 },
  "5d": { interval: "15m", chunk: 10 * 86400 },
  "1mo": { interval: "60m", chunk: 90 * 86400 },
  "6mo": { interval: "1d", chunk: 2 * 365 * 86400 },
  ytd: { interval: "1d", chunk: 2 * 365 * 86400 },
  "1y": { interval: "1d", chunk: 2 * 365 * 86400 },
  "5y": { interval: "1wk", chunk: 10 * 365 * 86400 },
  max: { interval: "1mo", chunk: 0 },
};
const INTRADAY = new Set(["5m", "15m", "60m"]);

const round = (n: number) => Math.round(n * 10000) / 10000;
/** London notiert in Pence (GBp/GBX); wie bei den Kursen (yahooQuote) in Pfund umrechnen (#80). */
const isPence = (currency: unknown) => currency === "GBp" || currency === "GBX";

/** Yahoo liefert Intraday-Daten nur begrenzt zurück; ist nichts mehr da, ist `more` false. */
export async function chart(symbol: string, range: Range, before?: number): Promise<Chart> {
  const plan = PLAN[range];
  const yahoo = yahooSymbol(symbol);
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo)}`);
  url.searchParams.set("interval", plan.interval);
  if (INTRADAY.has(plan.interval)) url.searchParams.set("includePrePost", "true");
  else url.searchParams.set("events", "splits");
  if (before) {
    url.searchParams.set("period1", String(Math.max(0, before - plan.chunk)));
    url.searchParams.set("period2", String(before - 1));
  } else {
    url.searchParams.set("range", range);
  }
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (stockdeck)" } });
  // 422/400: Zeitraum liegt außerhalb dessen, was Yahoo in diesem Intervall liefert
  if (before && (res.status === 422 || res.status === 400)) {
    return { symbol, range, interval: plan.interval, gmtoffset: 0, prev_close: null, more: false, bars: [] };
  }
  if (!res.ok) throw new Error(`Yahoo chart ${res.status}`);
  const r = (await res.json())?.chart?.result?.[0];
  const div = isPence(r?.meta?.currency) ? 100 : 1;
  const ts: number[] = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const bars: Bar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const [o, h, l, c] = [q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i]];
    if (o == null || h == null || l == null || c == null) continue;
    // Doppelte Zeitstempel (Yahoo hängt manchmal den Live-Wert an) überspringen
    if (bars.length && ts[i] <= bars[bars.length - 1].t) continue;
    bars.push({ t: ts[i], o: round(o / div), h: round(h / div), l: round(l / div), c: round(c / div), v: q.volume?.[i] ?? 0 });
  }
  const splits = Object.values((r?.events?.splits ?? {}) as Record<string, { date?: number; numerator?: number; denominator?: number }>)
    .filter((x) => x.date && x.numerator && x.denominator && x.numerator / x.denominator > 0)
    .map((x) => ({ t: x.date!, factor: x.numerator! / x.denominator! }))
    .sort((a, b) => a.t - b.t);
  const first = r?.meta?.firstTradeDate as number | undefined;
  const prev = r?.meta?.chartPreviousClose ?? r?.meta?.previousClose ?? null;
  const earliest = bars[0]?.t ?? before ?? 0;
  return {
    symbol,
    range,
    interval: plan.interval,
    gmtoffset: r?.meta?.gmtoffset ?? 0,
    prev_close: prev == null ? null : prev / div,
    more: plan.chunk > 0 && bars.length > 0 && (!first || earliest > first + 86400),
    bars,
    currency: div === 100 ? "GBP" : typeof r?.meta?.currency === "string" ? r.meta.currency : null,
    splits,
  };
}
