// Builds the market map from cached profiles and day changes. Pure: no network, no database.
import type { DayChange } from "../providers/types.ts";
import type { Sector } from "./universe.ts";

export type MarketItem = { symbol: string; name: string | null; sector: Sector; cap: number; price: number; change_pct: number; logo: string | null };
/** `partial`: company profiles are still being filled, more candidates will appear with the next rebuild. */
export type MarketMap = { as_of: string; session: "open" | "closed"; items: MarketItem[]; partial?: boolean };

export type MapProfile = { name: string | null; logo_url: string | null; shares_out: number | null };

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Market cap = shares outstanding x price. Candidates without shares, price or previous close are skipped.
 * Items are sorted by market cap, largest first; `as_of` is the newest quote time.
 */
export function buildMarketMap(
  universe: { symbol: string; sector: Sector }[],
  profiles: Map<string, MapProfile>,
  changes: DayChange[],
  session: "open" | "closed",
  now: Date = new Date(),
): MarketMap {
  const byChange = new Map(changes.map((c) => [c.symbol, c]));
  const items: MarketItem[] = [];
  let newest = 0;
  for (const u of universe) {
    const p = profiles.get(u.symbol);
    const c = byChange.get(u.symbol);
    if (!p?.shares_out || !c || !(c.price > 0) || !(c.prev_close > 0)) continue;
    items.push({
      symbol: u.symbol,
      name: p.name,
      sector: u.sector,
      cap: Math.round(p.shares_out * c.price),
      price: c.price,
      change_pct: round2((c.price / c.prev_close - 1) * 100),
      logo: p.logo_url,
    });
    newest = Math.max(newest, new Date(c.time).getTime() || 0);
  }
  items.sort((a, b) => b.cap - a.cap || a.symbol.localeCompare(b.symbol));
  return { as_of: new Date(newest || now.getTime()).toISOString(), session, items };
}
