// Steuerreport: realisierte Gewinne nach FIFO je Depot und Wertpapier (§ 20 Abs. 4 Satz 7 EStG).
// Reines TypeScript ohne Deno- oder Browser-APIs: App, MCP und das Abgleichskript nutzen dieselbe Datei.
// Jede Seite eines Geschäfts wird zum EZB-Kurs ihres eigenen Handelstags umgerechnet.

import { isCryptoSymbol } from "./cryptoPairs.ts";
import { RANK, type Tx } from "./positions.ts";

export type AssetClass = "stock" | "fund" | "derivative" | "crypto" | "other";
export const ASSET_CLASSES: AssetClass[] = ["stock", "fund", "derivative", "crypto", "other"];

export type Flag =
  /** Verkauf ohne (ausreichende) Käufe: der ungedeckte Teil zählt mit Einstand 0 */
  | "missing_buys"
  /** kein Wechselkurs für den Handelstag gefunden, aktueller Kurs verwendet */
  | "missing_fx"
  /** Einstand stammt aus einer Einbuchung ohne passende Ausbuchung (Kurs der Einbuchung) */
  | "transfer_cost"
  /** Anlageklasse nur geraten (kein eindeutiges Merkmal, keine eigene Zuordnung) */
  | "unclassified"
  /** Derivat ohne Eröffnungsposten (z. B. Short-CFD): im Datenmodell nicht abbildbar, Ergebnis nicht verlässlich */
  | "unsupported_short";

/** Wechselkurs: Fremdwährung je 1 EUR am Tag `date` (oder davor); `undefined` = unbekannt. */
export type RateAt = (currency: string, date: string) => number | undefined;

export type LotUse = { date: string; quantity: number; cost_eur: number; tax_free: boolean };

export type Realization = {
  sell_tx_id: string | null;
  portfolio_id: string;
  symbol: string;
  isin: string | null;
  name: string | null;
  asset_class: AssetClass;
  sale_date: string;
  quantity: number;
  /** Stückzahl × Kurs zum Kurs des Verkaufstags, abzüglich Verkaufsgebühren */
  proceeds_eur: number;
  /** Summe der verbrauchten Kaufposten inkl. Kaufgebühren */
  cost_eur: number;
  /** steuerpflichtiger Gewinn/Verlust (bei Krypto nur der Teil unter einem Jahr Haltedauer) */
  gain_eur: number;
  /** Krypto: Gewinn/Verlust aus Posten über einem Jahr Haltedauer (§ 23 EStG, steuerfrei) */
  gain_tax_free_eur: number;
  /** bei diesem Verkauf einbehaltene Steuern (nicht vom Gewinn abgezogen) */
  taxes_withheld_eur: number;
  fees_eur: number;
  lots: LotUse[];
  held_days_min: number | null;
  held_days_max: number | null;
  /** Ursprungswährung des Geschäfts */
  currency: string;
  flags: Flag[];
};

export type DividendRow = {
  tx_id: string | null;
  portfolio_id: string;
  symbol: string;
  isin: string | null;
  name: string | null;
  asset_class: AssetClass;
  date: string;
  gross_eur: number;
  taxes_eur: number;
  fees_eur: number;
  net_eur: number;
  flags: Flag[];
};

export type FeeRow = { tx_id: string | null; portfolio_id: string; symbol: string; date: string; amount_eur: number };

export type ClassSummary = {
  gains: number;
  losses: number;
  net: number;
  tax_free: number;
  sales: number;
  taxes_withheld: number;
};

export type TaxYearSummary = {
  year: number;
  portfolio_id: string;
  classes: Partial<Record<AssetClass, ClassSummary>>;
  dividends: { gross: number; taxes: number; fees: number; net: number; count: number };
  /** einzelne Gebührenbuchungen (nicht in Gewinn/Verlust enthalten) */
  fees: number;
  /** Summe der einbehaltenen Steuern aus Verkäufen und Dividenden */
  taxes_withheld: number;
  /** Zeilen mit mindestens einem Hinweis */
  flagged: number;
};

export type TaxResult = { sales: Realization[]; dividends: DividendRow[]; fees: FeeRow[] };

type Lot = { date: string; quantity: number; cost_eur: number; transfer_cost: boolean };

const EPS = 1e-6;
const DAY = 86400000;
const dayNum = (d: string) => Date.parse(d.slice(0, 10) + "T00:00:00Z");
const days = (from: string, to: string) => Math.max(0, Math.round((dayNum(to) - dayNum(from)) / DAY));

/** § 23 EStG: steuerfrei, wenn zwischen Anschaffung und Veräußerung mehr als ein Jahr liegt. */
export function overOneYear(bought: string, sold: string): boolean {
  const b = new Date(bought.slice(0, 10) + "T00:00:00Z");
  // Kauf am 29.02.: die Frist endet am 28.02. des Folgejahres (kein Überlauf auf den 01.03.)
  const leap = b.getUTCMonth() === 1 && b.getUTCDate() === 29;
  const limit = Date.UTC(b.getUTCFullYear() + 1, 1 + (leap ? 0 : b.getUTCMonth() - 1), leap ? 28 : b.getUTCDate());
  return dayNum(sold) > limit;
}

const FUND_RE = /\b(ETF|ETC|UCITS|FUND|FONDS|INDEX|ISHARES|VANGUARD|XTRACKERS|AMUNDI|LYXOR|SPDR|INVESCO|WISDOMTREE|MSCI|S&P 500)\b/i;
const DERIV_RE = /\b(CFD|TURBO|KNOCK.?OUT|OPTIONSSCHEIN|WARRANT|FAKTOR|MINI.?FUTURE)\b/i;

/** Anlageklasse aus Symbol, ISIN und Name; `guessed` = kein eindeutiges Merkmal. */
export function guessClass(symbol: string, isin: string | null | undefined, name: string | null | undefined): { cls: AssetClass; guessed: boolean } {
  if (isCryptoSymbol(symbol)) return { cls: "crypto", guessed: false };
  const n = name ?? "";
  // Fondsmerkmal zuerst: „… Short Duration … UCITS ETF“ ist ein Fonds, kein Derivat
  if (FUND_RE.test(n)) return { cls: "fund", guessed: false };
  if (DERIV_RE.test(n)) return { cls: "derivative", guessed: false };
  // Aktien-ISINs sind der Normalfall; ohne Fondsmerkmal gilt Aktie als begründete Annahme
  if (isin) return { cls: "stock", guessed: false };
  return { cls: "stock", guessed: true };
}

export type TaxContext = {
  rateAt: RateAt;
  /** aktuelle EZB-Kurse als Notbehelf, wenn für den Handelstag keiner bekannt ist */
  fallback: Record<string, number>;
  /** eigene Zuordnung je Symbol (überschreibt die Schätzung) */
  classes?: Record<string, AssetClass>;
};

/** Alle Verkäufe, Dividenden und Gebühren mit FIFO-Einstand, chronologisch. */
export function realize(txs: Tx[], ctx: TaxContext): TaxResult {
  const sorted = [...txs].sort((a, b) =>
    a.date !== b.date
      ? a.date.localeCompare(b.date)
      : RANK[a.type] - RANK[b.type] || String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))
  );
  const lots = new Map<string, Lot[]>();
  const pairs = pairTransfers(sorted);
  const done = new Set<Tx>();
  const names = new Map<string, { name: string | null; isin: string | null }>();
  for (const t of sorted) {
    const k = t.symbol;
    const cur = names.get(k);
    names.set(k, { name: t.name ?? cur?.name ?? null, isin: t.isin ?? cur?.isin ?? null });
  }
  const sales: Realization[] = [];
  const dividends: DividendRow[] = [];
  const fees: FeeRow[] = [];

  const conv = (amount: number, t: Tx, flags: Set<Flag>) => {
    if (amount === 0 || t.currency === "EUR") return amount;
    const pence = t.currency === "GBX" || t.currency === "GBp";
    const ccy = pence ? "GBP" : t.currency;
    let r = t.fx_rate && t.fx_rate > 0 ? t.fx_rate : ctx.rateAt(ccy, t.date);
    if (r && pence && !(t.fx_rate && t.fx_rate > 0)) r *= 100;
    if (!r) {
      flags.add("missing_fx");
      r = ctx.fallback[ccy] ? ctx.fallback[ccy] * (pence ? 100 : 1) : NaN;
    }
    return amount / r;
  };
  const classOf = (t: Tx, flags: Set<Flag>): AssetClass => {
    const own = ctx.classes?.[t.symbol];
    if (own) return own;
    const meta = names.get(t.symbol);
    const g = guessClass(t.symbol, meta?.isin, meta?.name);
    if (g.guessed) flags.add("unclassified");
    return g.cls;
  };
  const book = (pf: string, sym: string) => {
    const key = `${pf}|${sym}`;
    let l = lots.get(key);
    if (!l) lots.set(key, (l = []));
    return l;
  };
  /** Posten nach FIFO entnehmen; liefert die entnommenen Teile und den ungedeckten Rest. */
  const take = (list: Lot[], qty: number) => {
    const out: Lot[] = [];
    let rest = qty;
    while (rest > EPS && list.length) {
      const lot = list[0];
      if (lot.quantity <= rest + EPS) {
        out.push(lot);
        rest -= lot.quantity;
        list.shift();
      } else {
        const share = rest / lot.quantity;
        out.push({ ...lot, quantity: rest, cost_eur: lot.cost_eur * share });
        lot.cost_eur -= lot.cost_eur * share;
        lot.quantity -= rest;
        rest = 0;
      }
    }
    return { out, rest: Math.max(0, rest) };
  };
  const moveTransfer = (o: Tx, i: Tx) => {
    const moved = take(book(o.portfolio_id, o.symbol), o.quantity);
    const target = book(i.portfolio_id, i.symbol);
    // Umtausch im selben Depot (Zusammenlegung, ISIN-Wechsel): Stückzahl umrechnen, Kaufdatum und Kosten bleiben
    const ratio = o.quantity > 0 && i.symbol !== o.symbol ? i.quantity / o.quantity : 1;
    for (const l of moved.out) target.push({ ...l, quantity: l.quantity * ratio });
    if (moved.rest > EPS) {
      // Ausbuchung ohne gedeckten Bestand: Rest zum Kurs der Einbuchung
      const flags = new Set<Flag>();
      const part = (moved.rest * ratio) / i.quantity;
      target.push({ date: i.date, quantity: moved.rest * ratio, cost_eur: conv((i.quantity * i.price + i.fees) * part, i, flags), transfer_cost: true });
    }
    // gleiche Reihenfolge wie bei Käufen
    target.sort((a, b) => a.date.localeCompare(b.date));
    done.add(o);
    done.add(i);
  };

  for (const t of sorted) {
    if (done.has(t)) continue;
    const flags = new Set<Flag>();
    const meta = names.get(t.symbol);
    switch (t.type) {
      case "buy":
        book(t.portfolio_id, t.symbol).push({
          date: t.date.slice(0, 10),
          quantity: t.quantity,
          cost_eur: conv(t.quantity * t.price + t.fees + Math.max(0, t.taxes), t, flags),
          transfer_cost: false,
        });
        break;
      case "transfer_in":
      case "transfer_out": {
        const other = pairs.get(t);
        if (other) {
          // Posten wandern an der Stelle der Ausbuchung: Verkäufe im Quelldepot davor verbrauchen sie zuerst
          if (t.type === "transfer_out") moveTransfer(t, other);
          break;
        }
        if (t.type === "transfer_in")
          book(t.portfolio_id, t.symbol).push({
            date: t.date.slice(0, 10),
            quantity: t.quantity,
            cost_eur: conv(t.quantity * t.price + t.fees, t, flags),
            transfer_cost: true,
          });
        else take(book(t.portfolio_id, t.symbol), t.quantity);
        break;
      }
      case "split":
        if (t.quantity > 0) for (const l of book(t.portfolio_id, t.symbol)) l.quantity *= t.quantity;
        break;
      case "sell": {
        const cls = classOf(t, flags);
        const { out, rest } = take(book(t.portfolio_id, t.symbol), t.quantity);
        // Rundungsrest aus dem Import (höchstens 0,1 % der verkauften Stück) ist kein fehlender Kauf
        const dust = out.length > 0 && rest <= t.quantity * 0.001;
        if (rest > EPS && !dust) flags.add(cls === "derivative" && out.length === 0 ? "unsupported_short" : "missing_buys");
        if (out.some((l) => l.transfer_cost)) flags.add("transfer_cost");
        const proceeds = conv(t.quantity * t.price - t.fees, t, flags);
        const feesEur = conv(t.fees, t, flags);
        const taxes = conv(t.taxes, t, flags);
        const perShare = t.quantity > 0 ? proceeds / t.quantity : 0;
        const uses: LotUse[] = out.map((l) => ({
          date: l.date,
          quantity: l.quantity,
          cost_eur: l.cost_eur,
          tax_free: cls === "crypto" && overOneYear(l.date, t.date),
        }));
        if (rest > EPS) uses.push({ date: t.date.slice(0, 10), quantity: rest, cost_eur: 0, tax_free: false });
        let gain = 0;
        let free = 0;
        for (const u of uses) {
          const g = perShare * u.quantity - u.cost_eur;
          if (u.tax_free) free += g;
          else gain += g;
        }
        const held = out.map((l) => days(l.date, t.date));
        sales.push({
          sell_tx_id: t.id ?? null,
          portfolio_id: t.portfolio_id,
          symbol: t.symbol,
          isin: meta?.isin ?? null,
          name: meta?.name ?? null,
          asset_class: cls,
          sale_date: t.date.slice(0, 10),
          quantity: t.quantity,
          proceeds_eur: proceeds,
          cost_eur: uses.reduce((s, u) => s + u.cost_eur, 0),
          gain_eur: gain,
          gain_tax_free_eur: free,
          taxes_withheld_eur: taxes,
          fees_eur: feesEur,
          lots: uses,
          held_days_min: held.length ? Math.min(...held) : null,
          held_days_max: held.length ? Math.max(...held) : null,
          currency: t.currency,
          flags: [...flags],
        });
        break;
      }
      case "dividend": {
        const cls = classOf(t, flags);
        const gross = conv(t.quantity > 0 ? t.quantity * t.price : t.price, t, flags);
        const taxes = conv(t.taxes, t, flags);
        const fee = conv(t.fees, t, flags);
        dividends.push({
          tx_id: t.id ?? null,
          portfolio_id: t.portfolio_id,
          symbol: t.symbol,
          isin: meta?.isin ?? null,
          name: meta?.name ?? null,
          asset_class: cls,
          date: t.date.slice(0, 10),
          gross_eur: gross,
          taxes_eur: taxes,
          fees_eur: fee,
          net_eur: gross - taxes - fee,
          flags: [...flags],
        });
        break;
      }
      case "fee":
        fees.push({
          tx_id: t.id ?? null,
          portfolio_id: t.portfolio_id,
          symbol: t.symbol,
          date: t.date.slice(0, 10),
          amount_eur: conv((t.quantity > 0 ? t.quantity * t.price : t.price) + t.fees + t.taxes, t, flags),
        });
        break;
    }
  }
  return { sales, dividends, fees };
}

/**
 * Umbuchungen zwischen zwei Depots: gleiches Symbol, gleiche Stückzahl (±0,1 %), anderes Depot,
 * höchstens 10 Tage auseinander. Jede Buchung gehört zu höchstens einem Paar.
 */
export function pairTransfers(sorted: Tx[]): Map<Tx, Tx> {
  const pairs = new Map<Tx, Tx>();
  const ins = sorted.filter((t) => t.type === "transfer_in");
  for (const o of sorted) {
    if (o.type !== "transfer_out") continue;
    let best: Tx | null = null;
    let bestGap = Infinity;
    for (const i of ins) {
      if (pairs.has(i) || i.symbol !== o.symbol || i.portfolio_id === o.portfolio_id) continue;
      if (Math.abs(i.quantity - o.quantity) > Math.max(EPS, o.quantity * 0.001)) continue;
      const gap = Math.abs(dayNum(i.date) - dayNum(o.date)) / DAY;
      if (gap <= 10 && gap < bestGap) {
        best = i;
        bestGap = gap;
      }
    }
    if (best) {
      pairs.set(o, best);
      pairs.set(best, o);
    }
  }
  // Umtausch im selben Depot am selben Tag (Zusammenlegung oder ISIN-Wechsel): genau eine Aus- und eine Einbuchung mit anderem Symbol
  const key = (t: Tx) => `${t.portfolio_id}|${t.date.slice(0, 10)}`;
  const open = (type: Tx["type"]) => {
    const m = new Map<string, Tx[]>();
    for (const t of sorted) if (t.type === type && !pairs.has(t)) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
    return m;
  };
  const outs = open("transfer_out");
  for (const [k, inList] of open("transfer_in")) {
    const outList = outs.get(k);
    if (inList.length !== 1 || outList?.length !== 1 || inList[0].symbol === outList[0].symbol) continue;
    pairs.set(outList[0], inList[0]);
    pairs.set(inList[0], outList[0]);
  }
  return pairs;
}

const emptyClass = (): ClassSummary => ({ gains: 0, losses: 0, net: 0, tax_free: 0, sales: 0, taxes_withheld: 0 });

/** Jahressummen je Depot und Anlageklasse; `year` leer = alle Jahre. */
export function taxYears(r: TaxResult, year?: number): TaxYearSummary[] {
  const map = new Map<string, TaxYearSummary>();
  const get = (date: string, pf: string) => {
    const y = Number(date.slice(0, 4));
    const k = `${y}|${pf}`;
    let s = map.get(k);
    if (!s) {
      s = { year: y, portfolio_id: pf, classes: {}, dividends: { gross: 0, taxes: 0, fees: 0, net: 0, count: 0 }, fees: 0, taxes_withheld: 0, flagged: 0 };
      map.set(k, s);
    }
    return s;
  };
  const inYear = (date: string) => year == null || Number(date.slice(0, 4)) === year;
  const fin = (n: number) => (Number.isFinite(n) ? n : 0);
  for (const s of r.sales) {
    if (!inYear(s.sale_date)) continue;
    const y = get(s.sale_date, s.portfolio_id);
    const c = (y.classes[s.asset_class] ??= emptyClass());
    const g = fin(s.gain_eur);
    if (g >= 0) c.gains += g;
    else c.losses += g;
    c.net += g;
    c.tax_free += fin(s.gain_tax_free_eur);
    c.sales += 1;
    c.taxes_withheld += fin(s.taxes_withheld_eur);
    y.taxes_withheld += fin(s.taxes_withheld_eur);
    if (s.flags.length) y.flagged += 1;
  }
  for (const d of r.dividends) {
    if (!inYear(d.date)) continue;
    const y = get(d.date, d.portfolio_id);
    y.dividends.gross += fin(d.gross_eur);
    y.dividends.taxes += fin(d.taxes_eur);
    y.dividends.fees += fin(d.fees_eur);
    y.dividends.net += fin(d.net_eur);
    y.dividends.count += 1;
    y.taxes_withheld += fin(d.taxes_eur);
    if (d.flags.length) y.flagged += 1;
  }
  for (const f of r.fees) {
    if (!inYear(f.date)) continue;
    get(f.date, f.portfolio_id).fees += fin(f.amount_eur);
  }
  return [...map.values()].sort((a, b) => b.year - a.year || a.portfolio_id.localeCompare(b.portfolio_id));
}

/** EZB-Zeitreihe ({ "2026-01-02": { USD: 1.03 } }) → Nachschlagefunktion mit letztem Kurs vor dem Tag. */
export function rateLookup(series: Record<string, Record<string, number>>): RateAt {
  const dates = Object.keys(series).sort();
  return (currency, date) => {
    const d = date.slice(0, 10);
    // binäre Suche nach dem letzten Tag ≤ d (Wochenende, Feiertag → letzter veröffentlichter Kurs)
    let lo = 0;
    let hi = dates.length - 1;
    let hit = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] <= d) {
        hit = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    for (let i = hit; i >= 0 && i > hit - 10; i--) {
      const r = series[dates[i]]?.[currency];
      if (r) return r;
    }
    return undefined;
  };
}

/** Fremdwährungen der Buchungen und frühestes Datum, für den Abruf der Zeitreihe. */
export function fxNeeds(txs: Tx[]): { currencies: string[]; from: string | null } {
  const set = new Set<string>();
  let from: string | null = null;
  for (const t of txs) {
    if (t.currency === "EUR" || (t.fx_rate && t.fx_rate > 0)) continue;
    set.add(t.currency === "GBX" || t.currency === "GBp" ? "GBP" : t.currency);
    if (!from || t.date < from) from = t.date.slice(0, 10);
  }
  return { currencies: [...set].sort(), from };
}
