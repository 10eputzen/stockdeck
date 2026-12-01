// Analysten-Konsens, Kursziel, Quartalszahlen-Überraschung und Leerverkauf aus Yahoos quoteSummary
// (inoffiziell, alle Börsen), Insider-Handel von Finnhub (nur US).
import { NO_SIGNALS, type Analysts, type Insiders, type InsiderTx, type SignalData } from "../types.ts";
import { isUsSymbol, yahooSummary } from "./yahoo.ts";
import { finnhub } from "./finnhub.ts";

const raw = (v: unknown) => {
  const x = v && typeof v === "object" ? (v as { raw?: unknown }).raw : v;
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};
const round = (n: number | null, d = 2) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

function analysts(trend: Record<string, unknown> | undefined): Analysts | null {
  if (!trend) return null;
  const c = {
    strong_buy: raw(trend.strongBuy) ?? 0,
    buy: raw(trend.buy) ?? 0,
    hold: raw(trend.hold) ?? 0,
    sell: raw(trend.sell) ?? 0,
    strong_sell: raw(trend.strongSell) ?? 0,
  };
  const n = c.strong_buy + c.buy + c.hold + c.sell + c.strong_sell;
  if (n === 0) return null;
  const score = (c.strong_buy + 2 * c.buy + 3 * c.hold + 4 * c.sell + 5 * c.strong_sell) / n;
  const label = score < 1.5 ? "Stark kaufen" : score < 2.5 ? "Kaufen" : score < 3.5 ? "Halten" : score < 4.5 ? "Verkaufen" : "Stark verkaufen";
  return { ...c, score: round(score), label };
}

async function fromYahoo(symbol: string) {
  const r = await yahooSummary(symbol, ["recommendationTrend", "financialData", "defaultKeyStatistics", "earningsHistory"]);
  if (!r) return { analysts: null, target: null, earnings: [], short: null };
  // deno-lint-ignore no-explicit-any
  const trend = (r.recommendationTrend?.trend ?? []).find((t: any) => t.period === "0m");
  const f = r.financialData ?? {};
  const mean = raw(f.targetMeanPrice);
  const k = r.defaultKeyStatistics ?? {};
  const shortPct = raw(k.shortPercentOfFloat);
  const shortDate = raw(k.dateShortInterest);
  // deno-lint-ignore no-explicit-any
  const hist = (r.earningsHistory?.history ?? []) as any[];
  return {
    analysts: analysts(trend),
    target: mean == null
      ? null
      : { mean: round(mean)!, high: round(raw(f.targetHighPrice)), low: round(raw(f.targetLowPrice)), count: raw(f.numberOfAnalystOpinions), currency: f.financialCurrency ?? null },
    earnings: hist
      .map((h) => ({
        quarter: String(h.quarter?.fmt ?? ""),
        actual: raw(h.epsActual),
        estimate: raw(h.epsEstimate),
        surprise_pct: round(raw(h.surprisePercent) == null ? null : raw(h.surprisePercent)! * 100, 1),
      }))
      .filter((h) => h.quarter)
      .slice(-4),
    short: shortPct == null && raw(k.shortRatio) == null
      ? null
      : {
        pct_float: round(shortPct == null ? null : shortPct * 100, 2),
        days_to_cover: round(raw(k.shortRatio), 1),
        date: shortDate ? new Date(shortDate * 1000).toISOString().slice(0, 10) : null,
      },
  };
}

const INSIDER_MONTHS = 6;

async function fromFinnhub(symbol: string): Promise<Insiders | null> {
  if (!isUsSymbol(symbol)) return null;
  const from = new Date(Date.now() - INSIDER_MONTHS * 30 * 86400_000).toISOString().slice(0, 10);
  const data = await finnhub("/stock/insider-transactions", { symbol: symbol.replace(".", "-"), from });
  // deno-lint-ignore no-explicit-any
  const rows = (data?.data ?? []) as any[];
  // Nur Käufe (P) und Verkäufe (S) an der Börse; Optionsausübungen, Schenkungen usw. sagen wenig
  const tx: InsiderTx[] = rows
    .filter((t) => !t.isDerivative && (t.transactionCode === "P" || t.transactionCode === "S") && typeof t.change === "number" && t.change !== 0)
    .map((t) => ({
      name: String(t.name ?? ""),
      date: String(t.transactionDate ?? t.filingDate ?? ""),
      buy: t.transactionCode === "P",
      shares: Math.abs(t.change),
      price: typeof t.transactionPrice === "number" && t.transactionPrice > 0 ? round(t.transactionPrice) : null,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const sum = (buy: boolean) => tx.filter((t) => t.buy === buy).reduce((s, t) => s + t.shares * (t.price ?? 0), 0);
  return {
    months: INSIDER_MONTHS,
    buys: tx.filter((t) => t.buy).length,
    sells: tx.filter((t) => !t.buy).length,
    buy_value: Math.round(sum(true)),
    sell_value: Math.round(sum(false)),
    recent: tx.slice(0, 5),
  };
}

export async function signals(symbol: string): Promise<SignalData> {
  const [y, insiders] = await Promise.all([
    fromYahoo(symbol).catch((e) => {
      console.error("signals yahoo", symbol, e);
      return { analysts: null, target: null, earnings: [], short: null };
    }),
    fromFinnhub(symbol).catch((e) => {
      console.error("signals insider", symbol, e);
      return null;
    }),
  ]);
  return { ...NO_SIGNALS, ...y, insiders };
}
