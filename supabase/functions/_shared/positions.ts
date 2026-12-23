// Positionsrechnung je Depot mit Durchschnittskosten (Standard) oder FIFO (Depot-Einstellung). Reines TypeScript ohne Deno- oder
// Browser-APIs: die Edge Functions (MCP) und die App nutzen dieselbe Datei.

import { type Lot, takeLots } from "./lots.ts";

export type TxType = "buy" | "sell" | "dividend" | "fee" | "split" | "transfer_in" | "transfer_out";

export type Tx = {
  id?: string;
  portfolio_id: string;
  symbol: string;
  isin?: string | null;
  name?: string | null;
  type: TxType;
  date: string;
  quantity: number;
  price: number;
  currency: string;
  fees: number;
  taxes: number;
  /** Fremdwährung je 1 EUR; leer = aktueller EZB-Kurs */
  fx_rate?: number | null;
  created_at?: string;
};

/** EZB-Kurse: Einheiten je 1 EUR, z. B. { USD: 1.08 } */
export type FxRates = Record<string, number>;

export type Holding = {
  portfolio_id: string;
  symbol: string;
  name: string | null;
  /** Letzte ISIN der Buchungen dieses Symbols (nach einem ISIN-Wechsel die neue) */
  isin: string | null;
  currency: string;
  quantity: number;
  /** Einstand in EUR inkl. Kaufgebühren */
  cost: number;
  realized: number;
  dividends: number;
  /** Datum des ersten Kaufs seit die Position zuletzt bei null stand */
  opened: string | null;
  /** Stück, die am übergebenen „heute“ gekauft wurden und noch im Bestand sind */
  today_qty?: number;
  /** Kaufwert dieser Stücke in EUR (Menge × Kaufkurs, ohne Gebühren) */
  today_cost?: number;
};

/**
 * Betrag in die Basiswährung der Kurstabelle `fx` („Einheiten je 1 Basis“). Die Basis ist normalerweise EUR; die App
 * rechnet für Depots in einer anderen Anzeigewährung mit umbasierten Tabellen, dann ist `fx.EUR` nicht 1.
 */
export function toEur(amount: number, currency: string, fx: FxRates, rate?: number | null): number {
  if (amount === 0) return amount;
  if (currency === "EUR") return amount / (fx.EUR || 1);
  // Pence (GBX/GBp) kennt die EZB nicht: 1 GBP = 100 Pence
  const pence = currency === "GBX" || currency === "GBp";
  const r = rate && rate > 0 ? rate : pence && fx.GBP ? fx.GBP * 100 : fx[currency];
  return r ? amount / r : NaN;
}

const EPS = 1e-6;

/** Kostenmethode je Depot: Durchschnittskosten (Standard) oder FIFO (älteste Stücke zuerst). */
export type CostMethod = "average" | "fifo";
/** Depot-ID → Methode; fehlende Depots rechnen mit Durchschnittskosten. */
export type CostMethods = Record<string, CostMethod | undefined>;

/** Methoden aus der Depotliste (`cost_method` je Depot). */
export function costMethodsOf(portfolios: { id: string; cost_method?: string | null }[]): CostMethods {
  const m: CostMethods = {};
  for (const p of portfolios) if (p.cost_method === "fifo") m[p.id] = "fifo";
  return m;
}

/** Am selben Tag erst Zugänge, dann Abgänge (Importe kommen ohne Uhrzeit). */
export const RANK: Record<TxType, number> = { buy: 0, transfer_in: 0, split: 1, dividend: 2, fee: 2, sell: 3, transfer_out: 3 };

/** Was eine Transaktion bewirkt hat; `replay` meldet es je Transaktion (Zustand nach dem Anwenden). */
export type TxEvent = {
  tx: Tx;
  /** EUR; nur bei Verkauf (Erlös abzüglich Gebühren und Steuern minus Durchschnittskosten der verkauften Stücke) und Gebühr */
  realized: number | null;
  /** realized / Einstand der verkauften Stücke; nur bei Verkauf */
  realized_pct: number | null;
  /** EUR: Durchschnittskosten × verkaufte Stücke; nur bei Verkauf */
  cost_basis: number | null;
  /** Tage seit `opened` (Alter der Position, nicht des einzelnen Postens); nur bei Verkauf und Ausbuchung */
  held_days: number | null;
  /** Verkauf oder Ausbuchung hat die Position auf null gebracht */
  closes: boolean;
  /** Bestand nach dieser Transaktion */
  quantity_after: number;
};

const dayNum = (d: string) => Date.parse(d.slice(0, 10) + "T00:00:00Z");
const daysBetween = (from: string | null, to: string) => (from ? Math.max(0, Math.round((dayNum(to) - dayNum(from)) / 86400000)) : null);

/**
 * Positionen je Depot und Symbol aus den Transaktionen (Reihenfolge: Datum, Zugang vor Abgang, dann Anlage).
 * `today` (YYYY-MM-DD): Käufe von diesem Tag merkt sich die Position in `today_qty`/`today_cost`,
 * damit „Heute“ für sie nur die Bewegung seit dem Kaufkurs zählt. Verkäufe mindern zuerst diese Stücke.
 */
export function holdings(txs: Tx[], fx: FxRates, today?: string, methods?: CostMethods): Holding[] {
  return replay(txs, fx, today, undefined, methods);
}

/** Rechenreihenfolge: Datum, am selben Tag Zugang vor Abgang, dann Anlage. */
export const sortTxs = (txs: Tx[]): Tx[] =>
  [...txs].sort((a, b) =>
    a.date !== b.date
      ? a.date.localeCompare(b.date)
      : RANK[a.type] - RANK[b.type] || String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))
  );

/** Die Rechenschleife hinter `holdings`; `onEvent` bekommt jede Transaktion in Rechenreihenfolge. */
export function replay(txs: Tx[], fx: FxRates, today?: string, onEvent?: (e: TxEvent) => void, methods?: CostMethods): Holding[] {
  const r = replayer(fx, today, onEvent, methods);
  for (const t of sortTxs(txs)) r.apply(t);
  return [...r.holdings.values()];
}

/**
 * Schrittweise Rechnung: `apply` bucht die nächste Transaktion (Reihenfolge wie `sortTxs`), `holdings` ist der laufende
 * Stand je `Depot|Symbol`. So rechnet der Depotverlauf jeden Tag weiter, statt für jeden Tag von vorn zu beginnen.
 */
export function replayer(fx: FxRates, today?: string, onEvent?: (e: TxEvent) => void, methods?: CostMethods) {
  const map = new Map<string, Holding>();
  // FIFO-Depots: Kaufposten je Depot und Symbol (bei Durchschnittskosten leer)
  const lots = new Map<string, Lot[]>();
  const apply = (t: Tx) => {
    const key = `${t.portfolio_id}|${t.symbol}`;
    let h = map.get(key);
    if (!h) {
      h = { portfolio_id: t.portfolio_id, symbol: t.symbol, name: t.name ?? null, isin: null, currency: t.currency, quantity: 0, cost: 0, realized: 0, dividends: 0, opened: null };
      map.set(key, h);
    }
    if (t.name) h.name = t.name;
    // Ausbuchungen tragen bei einem ISIN-Wechsel die alte ISIN und kommen am selben Tag nach der Einbuchung
    if (t.isin && t.type !== "transfer_out") h.isin = t.isin;
    const fifo = methods?.[t.portfolio_id] === "fifo";
    let book = lots.get(key);
    if (fifo && !book) lots.set(key, (book = []));
    const eur = (amount: number) => toEur(amount, t.currency, fx, t.fx_rate);
    const total = t.quantity > 0 ? t.quantity * t.price : t.price;
    const ev: TxEvent = { tx: t, realized: null, realized_pct: null, cost_basis: null, held_days: null, closes: false, quantity_after: 0 };
    switch (t.type) {
      case "buy":
      case "transfer_in":
        if (h.quantity < EPS) h.opened = t.date;
        h.quantity += t.quantity;
        h.cost += eur(t.quantity * t.price + t.fees + Math.max(0, t.taxes));
        book?.push({ date: t.date.slice(0, 10), quantity: t.quantity, cost_eur: eur(t.quantity * t.price + t.fees + Math.max(0, t.taxes)), transfer_cost: t.type === "transfer_in" });
        if (today && t.date.slice(0, 10) === today) {
          h.today_qty = (h.today_qty ?? 0) + t.quantity;
          h.today_cost = (h.today_cost ?? 0) + eur(t.quantity * t.price);
        }
        h.currency = t.currency;
        break;
      case "sell": {
        if (h.quantity < EPS) break;
        const part = Math.min(t.quantity, h.quantity);
        // Einstand der verkauften Stücke: Durchschnitt oder die ältesten Posten (FIFO)
        const used = book ? takeLots(book, part).out : [];
        const basis = book ? used.reduce((s, l) => s + l.cost_eur, 0) : (h.cost / h.quantity) * part;
        // Nur der vorhandene Bestand zählt; Erlös, Gebühren und Steuern anteilig
        const gain = eur((t.quantity * t.price - t.fees - t.taxes) * (part / t.quantity)) - basis;
        h.realized += gain;
        ev.realized = gain;
        ev.cost_basis = basis;
        ev.realized_pct = basis > 0 ? gain / basis : null;
        // FIFO: Haltedauer ab dem ältesten verkauften Posten, sonst ab Öffnung der Position
        ev.held_days = daysBetween(used.length ? used[0].date : h.opened, t.date);
        h.cost -= basis;
        h.quantity -= part;
        reduceToday(h, part);
        if (h.quantity < EPS) {
          ev.closes = true;
          h.quantity = 0;
          h.cost = 0;
          h.opened = null;
          if (book) book.length = 0;
        }
        break;
      }
      case "transfer_out": {
        // Ausbuchung: Einstand anteilig mit hinaus, kein realisierter Gewinn
        if (h.quantity < EPS) break;
        const part = Math.min(t.quantity, h.quantity);
        const moved = book ? takeLots(book, part).out.reduce((s, l) => s + l.cost_eur, 0) : (h.cost / h.quantity) * part;
        h.cost -= moved;
        // Einstand der ausgebuchten Stücke (der Depotverlauf bewertet Umbuchungen damit)
        ev.cost_basis = moved;
        ev.held_days = daysBetween(h.opened, t.date);
        h.quantity -= part;
        reduceToday(h, part);
        if (h.quantity < EPS) {
          ev.closes = true;
          h.quantity = 0;
          h.cost = 0;
          h.opened = null;
          if (book) book.length = 0;
        }
        break;
      }
      case "dividend":
        h.dividends += eur(total - t.fees - t.taxes);
        break;
      case "fee":
        h.realized -= eur(total + t.fees + t.taxes);
        ev.realized = -eur(total + t.fees + t.taxes);
        break;
      case "split":
        if (t.quantity > 0) {
          h.quantity *= t.quantity;
          if (book) for (const l of book) l.quantity *= t.quantity;
        }
        break;
    }
    if (onEvent) {
      ev.quantity_after = h.quantity;
      onEvent(ev);
    }
  };
  return { apply, holdings: map as ReadonlyMap<string, Holding> };
}

export type ClosedPosition = {
  portfolio_id: string;
  symbol: string;
  name: string | null;
  opened: string;
  closed: string;
  /** EUR, Summe der Verkäufe und Gebühren der Periode */
  realized: number;
  /** EUR, Dividenden der Periode */
  dividends: number;
  /** transfer_out = Umbuchung in ein anderes Depot, kein Handel */
  ended_by: "sell" | "transfer_out";
};

export type YearSummary = {
  year: number;
  portfolio_id: string;
  /** EUR, Summe der Verkäufe mit Gewinn */
  gains: number;
  /** EUR, Summe der Verkäufe mit Verlust (negativ) */
  losses: number;
  dividends: number;
  /** Gebühren aus Gebühren-Buchungen und den Gebührenfeldern aller Buchungen (informativ, bei Verkäufen schon im Ergebnis) */
  fees: number;
};

/**
 * Alle Buchungen mit ihrer Wirkung (neueste zuerst), geschlossene Positionen und Jahressummen.
 * Rechnet mit derselben Kostenmethode je Depot wie `holdings`.
 */
export function activity(txs: Tx[], fx: FxRates, methods?: CostMethods): { events: TxEvent[]; closed: ClosedPosition[]; years: YearSummary[] } {
  const events: TxEvent[] = [];
  const closed: ClosedPosition[] = [];
  const periods = new Map<string, { opened: string; realized: number; dividends: number }>();
  const years = new Map<string, YearSummary>();
  const names = new Map<string, string | null>();
  const fin = (n: number) => (Number.isFinite(n) ? n : 0);
  replay(txs, fx, undefined, (e) => {
    events.push(e);
    const t = e.tx;
    const key = `${t.portfolio_id}|${t.symbol}`;
    if (t.name) names.set(key, t.name);
    const eur = (amount: number) => fin(toEur(amount, t.currency, fx, t.fx_rate));
    const yk = `${t.date.slice(0, 4)}|${t.portfolio_id}`;
    let y = years.get(yk);
    if (!y) {
      y = { year: Number(t.date.slice(0, 4)), portfolio_id: t.portfolio_id, gains: 0, losses: 0, dividends: 0, fees: 0 };
      years.set(yk, y);
    }
    y.fees += eur(t.fees);
    if (t.type === "fee") y.fees += eur((t.quantity > 0 ? t.quantity * t.price : t.price) + t.taxes);
    if (t.type === "sell" && e.realized != null && Number.isFinite(e.realized)) {
      if (e.realized >= 0) y.gains += e.realized;
      else y.losses += e.realized;
    }
    let div = 0;
    if (t.type === "dividend") {
      div = eur((t.quantity > 0 ? t.quantity * t.price : t.price) - t.fees - t.taxes);
      y.dividends += div;
    }
    // Perioden einer Position: von Bestand null bis wieder null
    const opening = (t.type === "buy" || t.type === "transfer_in") && !periods.has(key);
    if (opening) periods.set(key, { opened: t.date, realized: 0, dividends: 0 });
    const p = periods.get(key);
    if (!p) return;
    if (t.type === "sell" || t.type === "fee") p.realized += fin(e.realized ?? 0);
    p.dividends += div;
    if (e.closes) {
      closed.push({
        portfolio_id: t.portfolio_id,
        symbol: t.symbol,
        name: names.get(key) ?? null,
        opened: p.opened,
        closed: t.date,
        realized: p.realized,
        dividends: p.dividends,
        ended_by: t.type === "transfer_out" ? "transfer_out" : "sell",
      });
      periods.delete(key);
    }
  }, methods);
  return {
    events: events.reverse(),
    closed: closed.reverse(),
    years: [...years.values()].sort((a, b) => b.year - a.year || a.portfolio_id.localeCompare(b.portfolio_id)),
  };
}

/** Abgang mindert zuerst die heute gekauften Stücke (anteilig am Kaufwert). */
function reduceToday(h: Holding, part: number) {
  if (!h.today_qty) return;
  const cut = Math.min(h.today_qty, part);
  h.today_cost = (h.today_cost ?? 0) * (1 - cut / h.today_qty);
  h.today_qty -= cut;
  if (h.today_qty < EPS) {
    h.today_qty = 0;
    h.today_cost = 0;
  }
}

export type PriceInfo = {
  price: number;
  change: number;
  currency?: string | null;
  /** Zeit des letzten regulären Kurses */
  quote_time?: string | null;
  /** Vor-/nachbörslicher Kurs statt Schlusskurs (Einstellung in der App) */
  ext_applied?: "pre" | "post" | null;
  ext_time?: string | null;
  /** Regulärer Schlusskurs, wenn `price` vor-/nachbörslich ist */
  close_price?: number;
};

/**
 * Kursänderung seit `dayStart` (Beginn des heutigen Kalendertags). Hat der Wert heute noch nicht
 * gehandelt (US-Aktie am Vormittag, Börse geschlossen), wäre `change` die Bewegung des letzten
 * Handelstags; die gehört nicht zu „Heute“. Ohne `dayStart` oder Kurszeit bleibt es bei `change`.
 */
export function changeToday(q: PriceInfo, dayStart?: number): number {
  if (dayStart == null || !q.quote_time) return q.change;
  if (Date.parse(q.quote_time) >= dayStart) return q.change;
  // Vor-/nachbörslicher Kurs von heute: Bewegung gegen den letzten Schlusskurs
  if (q.ext_applied && q.ext_time && Date.parse(q.ext_time) >= dayStart && q.close_price != null) {
    return q.price - q.close_price;
  }
  return 0;
}

/** Hat der Wert heute schon gehandelt (regulär oder vor-/nachbörslich)? Ohne `dayStart` oder Kurszeit: ja. */
export function tradedToday(q: PriceInfo, dayStart?: number): boolean {
  if (dayStart == null || !q.quote_time) return true;
  if (Date.parse(q.quote_time) >= dayStart) return true;
  return !!(q.ext_applied && q.ext_time && Date.parse(q.ext_time) >= dayStart && q.close_price != null);
}

/** Kalendertag (YYYY-MM-DD) von `now` in der Zeitzone `timeZone`; ohne Zone die lokale. */
export function dayKey(now: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Beginn des heutigen Tags in der lokalen Zeitzone (App im Browser). */
export function startOfToday(now = new Date()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Beginn des Kalendertags von `now` in der Zeitzone `timeZone` (ms seit 1970). */
export function dayStartIn(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const p = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  const wall = Date.UTC(p("year"), p("month") - 1, p("day"), p("hour"), p("minute"), p("second"));
  const offset = wall - Math.floor(now.getTime() / 1000) * 1000;
  return Date.UTC(p("year"), p("month") - 1, p("day")) - offset;
}

export type Position = Holding & {
  price: number | null;
  value: number | null;
  day: number | null;
  gain: number | null;
  gain_pct: number | null;
  share: number | null;
};

export type Totals = { value: number; cost: number; gain: number; gain_pct: number | null; day: number; day_pct: number | null };

/**
 * Bewertung offener Positionen in EUR (Tagesänderung zum heutigen EZB-Kurs).
 * `dayStart`: Beginn des heutigen Tags; Werte ohne Handel seit dann zählen mit 0 in „Heute“.
 */
export function valuate(hs: Holding[], quotes: Record<string, PriceInfo | undefined>, fx: FxRates, dayStart?: number) {
  const open = hs.filter((h) => h.quantity > EPS);
  const rows: Position[] = open.map((h) => {
    const q = quotes[h.symbol];
    if (!q) return { ...h, price: null, value: null, day: null, gain: null, gain_pct: null, share: null };
    const cur = q.currency ?? "USD";
    const value = toEur(h.quantity * q.price, cur, fx);
    // Heute gekaufte Stücke bewegen sich nur seit ihrem Kaufkurs, der Rest um die Tagesänderung
    const fresh = dayStart != null ? Math.min(h.today_qty ?? 0, h.quantity) : 0;
    let day = toEur((h.quantity - fresh) * changeToday(q, dayStart), cur, fx);
    if (fresh > 0 && tradedToday(q, dayStart)) {
      day += toEur(fresh * q.price, cur, fx) - (h.today_cost ?? 0) * (fresh / (h.today_qty as number));
    }
    const gain = value - h.cost;
    return { ...h, price: q.price, currency: cur, value, day, gain, gain_pct: h.cost > 0 ? gain / h.cost : null, share: null };
  });
  const totals = sum(rows);
  for (const r of rows) r.share = r.value != null && totals.value > 0 ? r.value / totals.value : null;
  rows.sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  return { positions: rows, totals };
}

export function sum(rows: Pick<Position, "value" | "cost" | "day">[]): Totals {
  // Ohne Kurs keine Bewertung: solche Positionen fließen weder in Wert noch Einstand ein
  // Ohne gültigen Einstand (z. B. fehlender FX-Kurs) ebenso raus, sonst wird alles NaN
  const priced = rows.filter((r) => r.value != null && Number.isFinite(r.value) && Number.isFinite(r.cost));
  const value = priced.reduce((s, r) => s + (r.value ?? 0), 0);
  const cost = priced.reduce((s, r) => s + r.cost, 0);
  const day = priced.reduce((s, r) => s + (r.day ?? 0), 0);
  const gain = value - cost;
  return { value, cost, gain, gain_pct: cost > 0 ? gain / cost : null, day, day_pct: value - day > 0 ? day / (value - day) : null };
}

/** Betrag einer Buchung in EUR: Kauf inkl. Gebühren, Verkauf und Dividende nach Gebühren und Steuern. Split und Umbuchung ohne Betrag. */
export function eventAmount(e: TxEvent, fx: FxRates): number | null {
  const t = e.tx;
  const total = t.quantity > 0 ? t.quantity * t.price : t.price;
  const v = (n: number) => toEur(n, t.currency, fx, t.fx_rate);
  switch (t.type) {
    case "buy":
      return v(total + t.fees + Math.max(0, t.taxes));
    case "sell":
      return v(total - t.fees - t.taxes);
    case "dividend":
      return v(total - t.fees - t.taxes);
    case "fee":
      return v(total + t.fees + t.taxes);
    default:
      return null;
  }
}

export type ActivitySummary = { gains: number; losses: number; net: number; dividends: number; fees: number; sales: number };

/** Summen über eine (gefilterte) Liste von Buchungen; Verkäufe ohne Bestand zählen mit, haben aber kein Ergebnis. */
export function summarize(events: TxEvent[], fx: FxRates): ActivitySummary {
  const s: ActivitySummary = { gains: 0, losses: 0, net: 0, dividends: 0, fees: 0, sales: 0 };
  const fin = (n: number | null) => (n != null && Number.isFinite(n) ? n : 0);
  for (const e of events) {
    const t = e.tx;
    s.fees += fin(toEur(t.fees, t.currency, fx, t.fx_rate));
    if (t.type === "sell") {
      s.sales++;
      const r = fin(e.realized);
      if (r >= 0) s.gains += r;
      else s.losses += r;
    } else if (t.type === "dividend") s.dividends += fin(eventAmount(e, fx));
    else if (t.type === "fee") s.fees += fin(eventAmount(e, fx)) - fin(toEur(t.fees, t.currency, fx, t.fx_rate));
  }
  s.net = s.gains + s.losses;
  return s;
}
