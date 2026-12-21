// Dividendentermine aus Yahoos quoteSummary und die letzte Zahlung aus den Chartdaten (#78).
import type { DividendInfo } from "../types.ts";
import { isCryptoSymbol } from "./crypto.ts";
import { summary, type Summary } from "./summary.ts";
import { yahooFetch, yahooSymbol } from "./yahoo.ts";

// Yahoo liefert die Tage als Mitternacht UTC: in UTC lesen, sonst rutschen sie in Amerika auf den Vortag
const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** Künftiger Tag (heute zählt) aus {raw} oder Zahl, sonst null. Nichts wird aus Vorjahren geschätzt. */
function upcoming(v: unknown, today: string): string | null {
  const raw = v && typeof v === "object" ? (v as { raw?: unknown }).raw : v;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const d = day(raw);
  return d >= today ? d : null;
}

type ChartDividends = {
  meta?: { currency?: string };
  events?: { dividends?: Record<string, { date?: number; amount?: number }> };
};

export function dividendInfo(s: Summary | null, chart: ChartDividends | null, now = new Date()): DividendInfo {
  const today = now.toISOString().slice(0, 10);
  const quoted = chart?.meta?.currency ?? "";
  const pence = quoted === "GBp" || quoted === "GBX";
  const last = Object.values(chart?.events?.dividends ?? {})
    .filter((d) => typeof d.date === "number" && typeof d.amount === "number" && d.amount > 0)
    .sort((a, b) => a.date! - b.date!)
    .at(-1);
  const cal = s?.calendarEvents ?? {};
  return {
    ex_date: upcoming(cal.exDividendDate, today),
    pay_date: upcoming(cal.dividendDate, today),
    last_amount: last ? (pence ? last.amount! / 100 : last.amount!) : null,
    last_date: last ? day(last.date!) : null,
    currency: pence ? "GBP" : quoted.toUpperCase() || null,
  };
}

async function chartDividends(symbol: string): Promise<ChartDividends | null> {
  const res = await yahooFetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}?range=1y&interval=1d&events=div`,
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`yahoo dividends ${res.status}`);
  return (await res.json())?.chart?.result?.[0] ?? null;
}

export async function dividends(symbol: string): Promise<DividendInfo | null> {
  if (isCryptoSymbol(symbol)) return null;
  const [s, chart] = await Promise.all([summary(symbol), chartDividends(symbol)]);
  return dividendInfo(s, chart);
}
