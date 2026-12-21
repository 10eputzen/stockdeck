// Kennzahlen und Quartalstermine für Werte außerhalb der USA aus Yahoos quoteSummary (#74).
import type { EarningsEvent, Metrics } from "../types.ts";
import { yahooSummary } from "./yahoo.ts";

const MODULES = ["summaryDetail", "defaultKeyStatistics", "financialData", "calendarEvents", "quoteType", "price"];

// deno-lint-ignore no-explicit-any
export type Summary = Record<string, any>;

// Kennzahlen und Termin brauchen dieselbe Antwort: 60 s je Symbol merken
const memo = new Map<string, { until: number; value: Promise<Summary | null> }>();

export function summary(symbol: string): Promise<Summary | null> {
  const hit = memo.get(symbol);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = yahooSummary(symbol, MODULES);
  if (memo.size > 200) memo.clear();
  memo.set(symbol, { until: Date.now() + 60_000, value });
  value.catch(() => memo.delete(symbol));
  return value;
}

/** Yahoo liefert Zahlen als {raw, fmt}, je nach Feld auch nackt. */
const num = (v: unknown): number | null => {
  const raw = v && typeof v === "object" ? (v as { raw?: unknown }).raw : v;
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
};
const times = (v: number | null, f: number) => (v == null ? null : Math.round(v * f * 10000) / 10000);
const PENCE = ["GBp", "GBX"];

/** Felder aus der Zusammenfassung; 52-Wochen-Spanne und Währung kommen weiter aus den Chartdaten. */
export function summaryFigures(s: Summary): Partial<Metrics> {
  const d = s.summaryDetail ?? {};
  const k = s.defaultKeyStatistics ?? {};
  const f = s.financialData ?? {};
  const quoted = String(s.price?.currency ?? d.currency ?? "");
  const pence = PENCE.includes(quoted);
  const reported = String(f.financialCurrency ?? "");
  // Berichtet die Firma in einer anderen Währung, mischen KUV, KBV und EPS womöglich beide
  const same = !!reported && (pence ? "GBP" : quoted) === reported;
  const pb = same ? num(k.priceToBook) : null;
  return {
    market_cap: times(num(d.marketCap), 1e-6),
    pe: num(d.trailingPE),
    ps: same ? num(d.priceToSalesTrailing12Months) : null,
    // Bei Londoner Werten teilt Yahoo den Kurs in Pence durch den Buchwert in Pfund
    pb: pb != null && pence ? times(pb, 0.01) : pb,
    eps: same ? num(k.trailingEps) : null,
    dividend_yield: times(num(d.dividendYield), 100),
    beta: num(d.beta),
    gross_margin: times(num(f.grossMargins), 100),
    operating_margin: times(num(f.operatingMargins), 100),
    net_margin: times(num(f.profitMargins), 100),
    revenue_growth: times(num(f.revenueGrowth), 100),
    eps_growth: times(num(f.earningsGrowth), 100),
    roe: times(num(f.returnOnEquity), 100),
  };
}

/** Frühester Termin ab heute, als Kalendertag der Börse; Spanne oder Schätzung = `estimated`. */
export function summaryEarnings(s: Summary, now = new Date()): Omit<EarningsEvent, "symbol" | "fetched_at"> | null {
  const e = s.calendarEvents?.earnings;
  let day: Intl.DateTimeFormat;
  try {
    day = new Intl.DateTimeFormat("en-CA", { timeZone: s.quoteType?.timeZoneFullName || "UTC" });
  } catch {
    day = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" });
  }
  const dates = ((e?.earningsDate ?? []) as unknown[])
    .map(num)
    .filter((t): t is number => t != null)
    .map((t) => day.format(new Date(t * 1000)));
  const today = day.format(now);
  const next = dates.filter((d) => d >= today).sort()[0];
  if (!next) return null;
  return {
    next_date: next,
    hour: null,
    quarter: null,
    fiscal_year: null,
    eps_estimate: null,
    revenue_estimate: null,
    estimated: e?.isEarningsDateEstimate === true || new Set(dates).size > 1,
  };
}
