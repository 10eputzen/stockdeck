// Regelauswertung der Alerts ohne Deno-, Netz- oder Datenbankzugriff, damit Vitest sie prüfen kann.
// index.ts lädt Regeln, Kurse und Positionen, ruft evaluateRules auf und verschickt die Ereignisse.
import { valuate, type FxRates, type Holding, type Tx } from "../_shared/positions.ts";
import { fmt, TEXTS, type Hour, type Lang } from "./texts.ts";

export type Rule = {
  id: string;
  user_id: string;
  kind: "price_above" | "price_below" | "change_pct_day" | "finanzplan_gain" | "finanzplan_stop" | "earnings_tomorrow" | "change_pct_days";
  symbol: string | null;
  threshold: number;
  params: { weeks?: number; exclude?: string[]; since?: string; days?: number; dir?: "down" | "up" | "both" };
};
export type Quote = { price: number; change: number; change_pct: number; currency?: string | null; prev_close?: number | null; quote_time?: string | null };
/** Text je Sprache: jedes Gerät bekommt den Push in seiner Sprache. */
export type Text = (lang: Lang) => { title: string; body: string };
export type Push = { text: Text; url: string; tag?: string };
export type NewEvent = { user_id: string; rule_id: string; kind: string; symbol: string; title: string; body: string; dedupe_key: string };
/** Nächster Quartalstermin je Symbol (symbol_events). */
export type Earnings = { next_date: string | null; hour: Hour; estimated?: boolean };
export type UserHoldings = Map<string, { hs: Holding[]; txs: (Tx & { isin: string | null })[] }>;

/** Berliner Datum und ob gerade gehandelt wird (Mo–Fr 8:00–22:15, deckt Xetra und US-Börsen ab). */
/**
 * Keeps only the rules of users whose e-mail is still on the access list (#16), compared
 * case-insensitively like is_allowed(). Revoked accounts keep their data but get no more pushes.
 */
export function rulesOfAllowedUsers(rules: Rule[], users: { id: string; email?: string | null }[], allowedEmails: string[]): Rule[] {
  const allowed = new Set(allowedEmails.map((e) => e.trim().toLowerCase()));
  const ok = new Set(users.filter((u) => u.email && allowed.has(u.email.trim().toLowerCase())).map((u) => u.id));
  return rules.filter((r) => ok.has(r.user_id));
}

export function berlinNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  const open = !["Sat", "Sun"].includes(parts.weekday) && minutes >= 8 * 60 && minutes <= 22 * 60 + 15;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, open };
}

/** Nächster Handelstag (Mo–Fr) nach `today` (YYYY-MM-DD): freitags der Montag. */
export function nextTradingDay(today: string): string {
  const d = new Date(`${today}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/** Symbole, deren Quartalszahlen eine Regel betrifft: das Symbol der Regel oder die ganze Watchlist. */
export const earningsSymbols = (r: Rule, watchlists: Map<string, string[]>) =>
  r.symbol ? [r.symbol] : (watchlists.get(r.user_id) ?? []);

/**
 * Ereignisse für alle Regeln. Doppelte Pushes verhindert der dedupe_key (eindeutig je Nutzer in alert_events):
 * Kurs- und Tagesregeln einmal pro Tag, Finanzplan-Regeln einmal pro Position (Depot, Symbol, Kaufdatum).
 * oneShot: Kursregeln, die ausgelöst haben und danach abgeschaltet werden.
 */
export function evaluateRules(input: {
  rules: Rule[];
  quotes: Record<string, Quote>;
  userHoldings: UserHoldings;
  fx: FxRates;
  today: string;
  langOf: Map<string, Lang>;
  /** Für Quartalszahlen-Regeln: Termine je Symbol und Watchlist-Symbole je Nutzer. */
  earnings?: Record<string, Earnings>;
  watchlists?: Map<string, string[]>;
}): { events: (NewEvent & { push: Push })[]; oneShot: string[] } {
  const { rules, quotes, userHoldings, fx, today, langOf, earnings = {}, watchlists = new Map() } = input;
  const reportDay = nextTradingDay(today);
  const tomorrow = Date.parse(reportDay) - Date.parse(today) === 864e5;
  const events: (NewEvent & { push: Push })[] = [];
  const oneShot: string[] = [];
  for (const r of rules) {
    const thr = Number(r.threshold);
    const lang = langOf.get(r.user_id) ?? "de";
    if (r.kind === "change_pct_days") continue; // wertet moves.ts aus
    if (r.kind === "earnings_tomorrow") {
      // Einmal pro Termin und Nutzer, auch wenn Einzel- und Watchlist-Regel beide passen
      for (const sym of earningsSymbols(r, watchlists)) {
        const e = earnings[sym];
        if (e?.next_date !== reportDay || e.estimated) continue;
        const hour = e.hour;
        const text: Text = (L) => {
          const { day } = fmt(L);
          return { title: TEXTS[L].earningsTitle(sym, day(reportDay, tomorrow)), body: TEXTS[L].earningsBody(hour) };
        };
        const { title, body } = text(lang);
        const key = `earnings:${sym}:${reportDay}`;
        if (events.some((x) => x.user_id === r.user_id && x.dedupe_key === key)) continue;
        events.push({ user_id: r.user_id, rule_id: r.id, kind: r.kind, symbol: sym, title, body, dedupe_key: key, push: { text, url: `/#/s/${encodeURIComponent(sym)}`, tag: key } });
      }
      continue;
    }
    if (r.symbol) {
      const q = quotes[r.symbol];
      if (!q || !(q.price > 0)) continue;
      const url = `/#/s/${encodeURIComponent(r.symbol)}`;
      if ((r.kind === "price_above" && q.price >= thr) || (r.kind === "price_below" && q.price <= thr)) {
        const sym = r.symbol, above = r.kind === "price_above";
        const text: Text = (L) => {
          const { pct, num } = fmt(L);
          return { title: TEXTS[L].priceTitle(sym, above, num(thr, q.currency)), body: TEXTS[L].priceBody(num(q.price, q.currency), pct(q.change_pct)) };
        };
        const { title, body } = text(lang);
        events.push({ user_id: r.user_id, rule_id: r.id, kind: r.kind, symbol: r.symbol, title, body, dedupe_key: `rule:${r.id}:${today}`, push: { text, url, tag: r.id } });
        oneShot.push(r.id);
      } else if (r.kind === "change_pct_day" && Math.abs(q.change_pct) >= thr) {
        const sym = r.symbol;
        const text: Text = (L) => {
          const { pct, num } = fmt(L);
          return { title: TEXTS[L].dayTitle(sym, pct(q.change_pct)), body: TEXTS[L].dayBody(num(q.price, q.currency), num(thr)) };
        };
        const { title, body } = text(lang);
        events.push({ user_id: r.user_id, rule_id: r.id, kind: r.kind, symbol: r.symbol, title, body, dedupe_key: `rule:${r.id}:${today}`, push: { text, url, tag: r.id } });
      }
      continue;
    }

    const u = userHoldings.get(r.user_id);
    if (!u) continue;
    const exclude = new Set(r.params?.exclude ?? []);
    const isinOf = new Map(u.txs.filter((t) => t.isin).map((t) => [`${t.portfolio_id}|${t.symbol}`, t.isin!]));
    const { positions } = valuate(u.hs, quotes, fx);
    const since = new Date(Date.parse(today) - (r.params?.weeks ?? 4) * 7 * 864e5).toISOString().slice(0, 10);
    for (const p of positions) {
      // Nur Käufe ab Start der Regel, ältere Positionen bleiben außen vor
      if (p.gain_pct == null || !p.opened || (r.params?.since && p.opened < r.params.since)) continue;
      const isin = isinOf.get(`${p.portfolio_id}|${p.symbol}`);
      if (exclude.has(p.symbol) || (isin && exclude.has(isin))) continue;
      const g = p.gain_pct * 100;
      const name = p.name ?? p.symbol;
      const url = `/#/s/${encodeURIComponent(p.symbol)}`;
      const key = `${r.kind}:${p.portfolio_id}:${p.symbol}:${p.opened}`;
      if (r.kind === "finanzplan_gain" && g >= thr && p.opened >= since) {
        const weeks = r.params?.weeks ?? 4, opened = p.opened;
        const text: Text = (L) => {
          const { pct, num, date } = fmt(L);
          return { title: TEXTS[L].gainTitle(name, pct(g)), body: TEXTS[L].gainBody(num(thr), weeks, date(opened)) };
        };
        const { title, body } = text(lang);
        events.push({ user_id: r.user_id, rule_id: r.id, kind: r.kind, symbol: p.symbol, title, body, dedupe_key: key, push: { text, url, tag: key } });
      } else if (r.kind === "finanzplan_stop" && g <= -thr) {
        const text: Text = (L) => {
          const { pct, num } = fmt(L);
          return { title: TEXTS[L].stopTitle(name, pct(g)), body: TEXTS[L].stopBody(num(thr)) };
        };
        const { title, body } = text(lang);
        events.push({ user_id: r.user_id, rule_id: r.id, kind: r.kind, symbol: p.symbol, title, body, dedupe_key: key, push: { text, url, tag: key } });
      }
    }
  }
  return { events, oneShot };
}
