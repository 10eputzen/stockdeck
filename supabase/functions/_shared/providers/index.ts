// Gewählter Kursanbieter: Supabase-Secret MARKET_PROVIDER (Standard `default` = Finnhub + Yahoo).
import { finnhubYahoo } from "./finnhub-yahoo/index.ts";
import { selectProvider } from "./select.ts";
import type { MarketProvider } from "./types.ts";

export * from "./types.ts";

/** Hier neue Anbieter eintragen. */
export const PROVIDERS: Record<string, MarketProvider> = {
  default: finnhubYahoo,
};

let chosen: MarketProvider | undefined;

export function provider(): MarketProvider {
  return (chosen ??= selectProvider(Deno.env.get("MARKET_PROVIDER"), PROVIDERS));
}
