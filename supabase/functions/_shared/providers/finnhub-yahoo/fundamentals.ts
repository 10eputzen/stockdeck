// Quartalstermine und Kennzahlen: US-Werte über Finnhub (Free-Plan), andere Börsen nur das,
// was Yahoos Chartdaten liefern (52-Wochen-Spanne).
import type { EarningsEvent, Metrics } from "../types.ts";
import { isUsSymbol, yahooQuote } from "./yahoo.ts";
import { finnhub, num } from "./finnhub.ts";

const EVENT_HORIZON_DAYS = 120;
const day = (d: Date) => d.toISOString().slice(0, 10);

export async function earnings(symbol: string): Promise<Omit<EarningsEvent, "symbol" | "fetched_at"> | null> {
  if (!isUsSymbol(symbol)) return null;
  const now = new Date();
  const to = new Date(now.getTime() + EVENT_HORIZON_DAYS * 86400_000);
  const r = await finnhub("/calendar/earnings", { from: day(now), to: day(to), symbol: symbol.replace(".", "-") });
  const next = ((r?.earningsCalendar ?? []) as Record<string, unknown>[])
    .filter((e) => typeof e.date === "string")
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  if (!next) return null;
  const hour = ["bmo", "amc", "dmh"].includes(String(next.hour)) ? (next.hour as EarningsEvent["hour"]) : null;
  return {
    next_date: String(next.date),
    hour,
    quarter: num(next.quarter),
    fiscal_year: num(next.year),
    eps_estimate: num(next.epsEstimate),
    revenue_estimate: num(next.revenueEstimate),
  };
}

const EMPTY = {
  currency: null,
  market_cap: null,
  pe: null,
  ps: null,
  pb: null,
  eps: null,
  dividend_yield: null,
  beta: null,
  week52_high: null,
  week52_low: null,
  gross_margin: null,
  operating_margin: null,
  net_margin: null,
  revenue_growth: null,
  eps_growth: null,
  roe: null,
};

async function yahooRange(symbol: string): Promise<Pick<Metrics, "currency" | "week52_high" | "week52_low">> {
  const y = await yahooQuote(symbol);
  if (!y) throw new Error("yahoo: kein Kurs");
  return { currency: y.currency, week52_high: y.week52_high, week52_low: y.week52_low };
}

export async function metrics(symbol: string): Promise<Metrics> {
  if (isUsSymbol(symbol)) {
    const r = await finnhub("/stock/metric", { symbol: symbol.replace(".", "-"), metric: "all" });
    const m = (r?.metric ?? {}) as Record<string, unknown>;
    const n = (k: string) => num(m[k]);
    return {
      symbol,
      currency: "USD",
      market_cap: n("marketCapitalization"),
      pe: n("peTTM") ?? n("peBasicExclExtraTTM"),
      ps: n("psTTM"),
      pb: n("pbQuarterly") ?? n("pbAnnual"),
      eps: n("epsTTM"),
      dividend_yield: n("dividendYieldIndicatedAnnual") ?? n("currentDividendYieldTTM"),
      beta: n("beta"),
      week52_high: n("52WeekHigh"),
      week52_low: n("52WeekLow"),
      gross_margin: n("grossMarginTTM"),
      operating_margin: n("operatingMarginTTM"),
      net_margin: n("netProfitMarginTTM"),
      revenue_growth: n("revenueGrowthTTMYoy"),
      eps_growth: n("epsGrowthTTMYoy"),
      roe: n("roeTTM"),
      source: "finnhub",
    };
  }
  return { symbol, ...EMPTY, ...(await yahooRange(symbol)), source: "yahoo" };
}
