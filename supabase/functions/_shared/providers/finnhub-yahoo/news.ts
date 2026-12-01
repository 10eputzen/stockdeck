// Meldungen von Finnhub: Firmen-News je US-Wert, für Kryptowerte Finnhubs Krypto-Kategorie.
import type { RawNews } from "../types.ts";
import { coinProfile, cryptoBase, isCryptoSymbol } from "./crypto.ts";
import { finnhub } from "./finnhub.ts";

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function news(symbol: string, days: number): Promise<RawNews[]> {
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400000);
  const crypto = isCryptoSymbol(symbol);
  // Für Kryptowerte gibt es keine Firmen-News, dafür Finnhubs allgemeine Krypto-Meldungen
  const data = (crypto
    ? await finnhub("/news", { category: "crypto" })
    : await finnhub("/company-news", { symbol, from: day(from), to: day(to) })) as RawNews[];
  if (!Array.isArray(data)) return [];
  return crypto ? await aboutCoin(symbol, data) : data;
}

/** Krypto-Meldungen, die den Coin nennen (Kürzel oder Name); nennt keine ihn, bleiben alle (allgemeine Marktlage). */
async function aboutCoin<T extends { headline: string; summary: string }>(symbol: string, all: T[]): Promise<T[]> {
  const name = (await coinProfile(symbol).catch(() => null))?.name;
  const words = [cryptoBase(symbol), name].filter((w): w is string => !!w).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\b(${words.join("|")})\\b`, "i");
  const hits = all.filter((n) => re.test(`${n.headline} ${n.summary}`));
  return hits.length ? hits : all;
}
