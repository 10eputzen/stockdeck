// Market map for the `market` function: one shared snapshot in `market_snapshot`, rebuilt at most
// every 5 minutes during the US session. Finnhub is only used for company profiles (cached 30 days).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { getProfiles } from "../finnhub.ts";
import { provider } from "../providers/index.ts";
import { buildMarketMap, type MapProfile, type MarketMap } from "./build.ts";
import { snapshotFresh, usSessionOpen } from "./hours.ts";
import { UNIVERSE } from "./universe.ts";

const ID = "us";
/** Finnhub's free limit is 60 calls a minute: never fetch more profiles than this per rebuild. */
const PROFILES_PER_REBUILD = 40;

type Row = { symbol: string; name: string | null; logo_url: string | null; shares_out: number | null };

/** Profiles of all candidates; fills in at most PROFILES_PER_REBUILD missing ones. */
async function loadProfiles(admin: SupabaseClient): Promise<Map<string, MapProfile>> {
  const symbols = UNIVERSE.map((u) => u.symbol);
  const read = async () =>
    ((await admin.from("symbol_profiles").select("symbol,name,logo_url,shares_out").in("symbol", symbols)).data ?? []) as Row[];
  const rows = await read();
  const have = new Map(rows.map((r) => [r.symbol, r]));
  const todo = symbols.filter((s) => !have.get(s)?.shares_out).slice(0, PROFILES_PER_REBUILD);
  if (todo.length) {
    const fresh = todo.filter((s) => !have.has(s));
    // New symbols go through the shared cache (also mirrors the logo)
    await getProfiles(admin, fresh).catch((e) => console.error("market profiles", e));
    // Cached before `shares_out` existed: only add the shares
    await Promise.all(todo.filter((s) => have.has(s)).map(async (symbol) => {
      try {
        const p = await provider().profile(symbol);
        if (p.shares_out) await admin.from("symbol_profiles").update({ shares_out: p.shares_out }).eq("symbol", symbol);
      } catch (e) {
        console.error("market shares", symbol, e);
      }
    }));
  }
  return new Map((todo.length ? await read() : rows).map((r) => [r.symbol, r]));
}

/** Returns the snapshot, rebuilding it first when it is stale; on a failed rebuild the old one is returned. */
export async function getMarketMap(admin: SupabaseClient): Promise<MarketMap | null> {
  const { data: row } = await admin.from("market_snapshot").select("data,fetched_at").eq("id", ID).maybeSingle();
  const old = (row?.data as MarketMap | undefined) ?? null;
  if (old && snapshotFresh(new Date(row!.fetched_at).getTime())) return old;
  try {
    const profiles = await loadProfiles(admin);
    const symbols = UNIVERSE.map((u) => u.symbol).filter((s) => profiles.get(s)?.shares_out);
    const changes = await provider().dayChanges(symbols);
    if (changes.length === 0) return old;
    const map = buildMarketMap(UNIVERSE, profiles, changes, usSessionOpen() ? "open" : "closed");
    await admin.from("market_snapshot").upsert({ id: ID, data: map, fetched_at: new Date().toISOString() });
    return map;
  } catch (e) {
    console.error("market map", e);
    return old;
  }
}
