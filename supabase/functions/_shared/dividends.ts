// Dividendentermine vom Kursanbieter, 24 h in `symbol_dividends` gemerkt (#78).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { provider, SYMBOL_RE, type DividendInfo } from "./providers/index.ts";

export type DividendRow = DividendInfo & { symbol: string; fetched_at: string };

const TTL_MS = 24 * 3600_000;
/** Je Aufruf höchstens so viele neue Abrufe; der Rest kommt beim nächsten Mal. */
const MAX_FETCH = 20;
const EMPTY: DividendInfo = { ex_date: null, pay_date: null, last_amount: null, last_date: null, currency: null };

export async function getDividends(admin: SupabaseClient, input: unknown[]): Promise<DividendRow[]> {
  const symbols = [...new Set(input.map(String))].filter((s) => SYMBOL_RE.test(s)).slice(0, 200);
  if (!symbols.length) return [];
  const { data: cached } = await admin.from("symbol_dividends").select("*").in("symbol", symbols);
  const today = new Date().toISOString().slice(0, 10);
  const result = new Map<string, DividendRow>(
    ((cached ?? []) as DividendRow[])
      .filter((d) => Date.now() - new Date(d.fetched_at).getTime() < TTL_MS)
      // Vergangene Termine auch aus frischen Einträgen nicht mehr zeigen
      .map((d) => [d.symbol, { ...d, ex_date: d.ex_date && d.ex_date >= today ? d.ex_date : null, pay_date: d.pay_date && d.pay_date >= today ? d.pay_date : null }]),
  );
  const fetched = await Promise.all(
    symbols
      .filter((s) => !result.has(s))
      .slice(0, MAX_FETCH)
      .map(async (symbol) => {
        try {
          // Auch Werte ohne Dividende merken, Fehlschläge nicht
          return { symbol, ...EMPTY, ...(await provider().dividends(symbol)), fetched_at: new Date().toISOString() };
        } catch (e) {
          console.error("dividends", symbol, e);
          return null;
        }
      }),
  );
  const rows = fetched.filter((d) => d !== null);
  if (rows.length) await admin.from("symbol_dividends").upsert(rows);
  for (const r of rows) result.set(r.symbol, r);
  return symbols.map((s) => result.get(s)).filter((d): d is DividendRow => Boolean(d));
}
