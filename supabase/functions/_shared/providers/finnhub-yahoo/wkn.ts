// Suche nach deutscher Wertpapierkennnummer (WKN) über OpenFIGI (#79).
import { SYMBOL_RE, type SearchResult } from "../types.ts";
import { figiBatch, figiListings, firstQuoted } from "./yahoo.ts";

/** Sechs Buchstaben oder Ziffern, mindestens eine Ziffer; sonst ist es ein Name oder Ticker. */
export function wknQuery(q: string): string | null {
  const wkn = q.replace(/\s/g, "").toUpperCase();
  return /^(?=.*\d)[A-Z0-9]{6}$/.test(wkn) ? wkn : null;
}

const HOUR = 3600_000;
const memo = new Map<string, { hits: SearchResult[]; until: number }>();

/** Treffer zur WKN: US-Notierung (falls echte Börse) und die deutsche. Fehler und Limit: leer. */
export async function wknHits(wkn: string): Promise<SearchResult[]> {
  const cached = memo.get(wkn);
  if (cached && cached.until > Date.now()) return cached.hits;
  try {
    const figi = await figiBatch([wkn], "ID_WERTPAPIER");
    if (!figi) return [];
    const data = figi.get(wkn) ?? [];
    const { us, german } = figiListings(data);
    const de = await firstQuoted(german);
    const hits = [us, de].flatMap((l) =>
      l && SYMBOL_RE.test(l.symbol) ? [{ symbol: l.symbol, name: `${l.name ?? l.symbol} · WKN ${wkn}` }] : []
    );
    // Gibt es die WKN, aber gerade keinen Kurs, ist das womöglich nur eine Störung: nicht merken
    if (hits.length || !data.length) memo.set(wkn, { hits, until: Date.now() + (hits.length ? 24 * HOUR : HOUR) });
    return hits;
  } catch (e) {
    console.error("openfigi wkn", wkn, e);
    return [];
  }
}
