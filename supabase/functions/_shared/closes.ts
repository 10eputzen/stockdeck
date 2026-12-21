// Schlusskurse für den Alarm über mehrere Tage: einmal am Tag je Wert geladen, in `symbol_closes` gemerkt (#77).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { toSeries, type Series } from "./closeSeries.ts";
import { provider } from "./providers/index.ts";

const MAX_LOADS = 40;
const PARALLEL = 5;
/** Ein erzwungenes Nachladen (Split) höchstens einmal je Stunde. */
const RELOAD_AFTER_MS = 3600_000;

const berlinDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(d);

export async function getCloses(admin: SupabaseClient, symbols: string[], reload = false): Promise<Record<string, Series>> {
  const out: Record<string, Series> = {};
  if (!symbols.length) return out;
  const { data, error } = await admin.from("symbol_closes").select("symbol, closes, gmtoffset, fetched_at").in("symbol", symbols);
  if (error) throw error;
  const today = berlinDay(new Date());
  for (const row of data ?? []) {
    const fetched = new Date(row.fetched_at);
    const fresh = reload ? Date.now() - fetched.getTime() < RELOAD_AFTER_MS : berlinDay(fetched) === today;
    if (fresh) out[row.symbol] = { closes: row.closes, gmtoffset: row.gmtoffset };
  }
  // Der Rest kommt beim nächsten Lauf in 15 Minuten dran
  const missing = symbols.filter((s) => !out[s]).slice(0, MAX_LOADS);
  for (let i = 0; i < missing.length; i += PARALLEL) {
    await Promise.all(
      missing.slice(i, i + PARALLEL).map(async (symbol) => {
        try {
          const series = toSeries(await provider().chart(symbol, "6mo"));
          if (!series.closes.length) return;
          out[symbol] = series;
          await admin.from("symbol_closes").upsert({ symbol, ...series, fetched_at: new Date().toISOString() });
        } catch (e) {
          console.error("closes", symbol, e);
        }
      }),
    );
  }
  return out;
}
