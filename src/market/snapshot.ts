import type { MarketMapData } from "../lib/supabase";

/** Same snapshot as before? Then the old object is kept, so nothing re-renders. New stocks (a profile fill) count as a change. */
export function sameSnapshot(a: MarketMapData | null, b: MarketMapData | null): boolean {
  return !!a && !!b && a.as_of === b.as_of && a.session === b.session && a.partial === b.partial && a.items.length === b.items.length;
}

/** The first `count` stocks (the snapshot is sorted by market cap); phones always show 50. */
export const topItems = (data: MarketMapData | null, count: number, narrow: boolean) => data?.items.slice(0, narrow ? 50 : count) ?? [];
