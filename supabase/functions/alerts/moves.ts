// Regel „X % in N Handelstagen“ (#77), ohne Netz und Datenbank.
import type { Series } from "../_shared/closeSeries.ts";
import { isCryptoSymbol } from "../_shared/cryptoPairs.ts";
import type { NewEvent, Push, Quote, Rule, Text } from "./evaluate.ts";
import { fmt, TEXTS, type Lang } from "./texts.ts";

export const DEFAULT_DAYS = 5;
export type RecentMove = { rule_id: string | null; symbol: string; created_at: string };

export const moveSymbols = (r: Rule, watchlists: Map<string, string[]>) =>
  r.symbol ? [r.symbol] : (watchlists.get(r.user_id) ?? []);

/** Kalendertag des Kurses an der Börse; ohne Kurszeit keine Aussage. */
export function quoteDay(q: Quote, gmtoffset: number): string | null {
  const t = Date.parse(q.quote_time ?? "");
  return Number.isFinite(t) ? new Date(t + gmtoffset * 1000).toISOString().slice(0, 10) : null;
}

/** Schlusskurs n abgeschlossene Handelstage vor dem Tag des Kurses. */
export function reference(s: Series, day: string, n: number): [string, number] | null {
  const before = s.closes.filter(([d]) => d < day);
  return before.length >= n ? before[before.length - n] : null;
}

/**
 * Am Tag eines Splits ist der Kurs schon bereinigt, die gespeicherten Schlusskurse vielleicht noch nicht:
 * weicht der Vortagesschluss des Kurses um mehr als 2 % ab, passen die Daten nicht zusammen.
 * Kryptowerte handeln täglich: fehlt der Schluss von gestern (Yahoo liefert ihn teils erst Stunden
 * später), sind die Daten unabhängig vom Kurs unvollständig.
 */
export function mismatched(q: Quote, s: Series, symbol: string): boolean {
  const day = quoteDay(q, s.gmtoffset);
  if (!day) return false;
  const last = s.closes.filter(([d]) => d < day).at(-1);
  if (isCryptoSymbol(symbol) && last?.[0] !== new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10)) return true;
  if (!q.prev_close) return false;
  return !last || Math.abs(q.prev_close / last[1] - 1) > 0.02;
}

export function evaluateMoves(input: {
  rules: Rule[];
  quotes: Record<string, Quote>;
  closes: Record<string, Series>;
  recent: RecentMove[];
  langOf: Map<string, Lang>;
  watchlists?: Map<string, string[]>;
}): (NewEvent & { push: Push })[] {
  const { rules, quotes, closes, recent, langOf, watchlists = new Map() } = input;
  const events: (NewEvent & { push: Push })[] = [];
  /** Nutzer|Symbol, für die eine Einzelregel zutrifft: dann schweigt die Watchlist-Regel. */
  const covered = new Set<string>();
  const moves = rules.filter((r) => r.kind === "change_pct_days").sort((a, b) => Number(!a.symbol) - Number(!b.symbol));
  for (const r of moves) {
    const thr = Number(r.threshold);
    const days = r.params?.days ?? DEFAULT_DAYS;
    const dir = r.params?.dir ?? "down";
    for (const sym of moveSymbols(r, watchlists)) {
      const q = quotes[sym];
      const s = closes[sym];
      if (!q || !(q.price > 0) || !s) continue;
      const day = quoteDay(q, s.gmtoffset);
      const ref = day ? reference(s, day, days) : null;
      if (!ref || mismatched(q, s, sym)) continue;
      // Gerundet, damit genau die Schwelle zählt (92/100 − 1 ist als Gleitkommazahl knapp darüber)
      const pct = Math.round((q.price / ref[1] - 1) * 1e8) / 1e6;
      const hit = dir === "down" ? pct <= -thr : dir === "up" ? pct >= thr : Math.abs(pct) >= thr;
      if (!hit) continue;
      const who = `${r.user_id}|${sym}`;
      if (!r.symbol && covered.has(who)) continue;
      if (r.symbol) covered.add(who);
      // Nach einem Push bleibt dieselbe Regel für diesen Wert n Handelstage still
      if (recent.some((e) => e.rule_id === r.id && e.symbol === sym && e.created_at.slice(0, 10) > ref[0])) continue;
      const sign = dir === "down" ? "−" : dir === "up" ? "+" : "±";
      const text: Text = (L) => {
        const f = fmt(L);
        return { title: TEXTS[L].moveTitle(sym, f.pct(pct), days), body: TEXTS[L].moveBody(f.num(q.price, q.currency), `${sign}${f.num(thr)}`) };
      };
      const { title, body } = text(langOf.get(r.user_id) ?? "de");
      const key = `move:${sym}:${day}`;
      events.push({ user_id: r.user_id, rule_id: r.id, kind: r.kind, symbol: sym, title, body, dedupe_key: key, push: { text, url: `/#/s/${encodeURIComponent(sym)}`, tag: key } });
    }
  }
  return events;
}
