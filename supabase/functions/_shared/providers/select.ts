import type { MarketProvider } from "./types.ts";

/** Anbieter nach Namen wählen; leer = `default`. Ein unbekannter Name ist ein Konfigurationsfehler. */
export function selectProvider(name: string | undefined, registry: Record<string, MarketProvider>): MarketProvider {
  const id = name?.trim() || "default";
  const p = registry[id];
  if (!p) throw new Error(`MARKET_PROVIDER "${id}" unknown, available: ${Object.keys(registry).join(", ")}`);
  return p;
}
