// Anzeigewährung je Depot, Gruppe und Gesamtsumme (#92). Statt Euro-Ergebnisse umzurechnen (das verfälschte Einstand
// und Gewinn), läuft dieselbe Rechnung mit einer anderen Basiswährung: Kurstabellen werden umbasiert, Buchungen zum
// Kurs ihres Tages umgerechnet.
import { holdings, sum, toEur, valuate, type CostMethods, type FxRates, type Position, type PriceInfo, type Totals, type Tx } from '../../supabase/functions/_shared/positions.ts'
import type { Quote } from '../lib/supabase'
import { closeAt, type Closes, type FxHistory } from './history'

export type DisplayCurrency = 'EUR' | 'USD'

/** Unbekannter Wert oder fehlender Devisenkurs → Euro. */
export function displayCurrency(v: string | null | undefined, fx: FxRates): DisplayCurrency {
  return v === 'USD' && fx.USD > 0 ? 'USD' : 'EUR'
}

/** Kurse je 1 `base` statt je 1 EUR; die Basis selbst ist genau 1. */
export function rebaseFx(fx: FxRates, base: DisplayCurrency): FxRates {
  if (base === 'EUR') return fx
  const per = fx[base]
  const out: FxRates = {}
  for (const [c, r] of Object.entries(fx)) out[c] = r / per
  out.EUR = 1 / per
  out[base] = 1
  return out
}

/** Dasselbe je Tag. Die Basis hat keinen Eintrag, EUR bekommt 1 / Kurs. */
export function rebaseHistory(hist: FxHistory, base: DisplayCurrency): FxHistory {
  if (base === 'EUR') return hist
  const per = hist[base]
  if (!per?.length) return {}
  const out: FxHistory = { EUR: per.map((p) => ({ date: p.date, close: 1 / p.close })) }
  for (const [c, list] of Object.entries(hist)) {
    if (c === base || c === 'EUR') continue
    out[c] = list.flatMap((p) => {
      const b = closeAt(per, p.date)
      return b ? [{ date: p.date, close: p.close / b }] : []
    })
  }
  return out
}

const isPence = (c: string) => c === 'GBX' || c === 'GBp'

/** Einheiten von `currency` je 1 EUR am `date`; ohne Tageskurs der heutige. Fehlt auch der: NaN. */
function perEur(currency: string, date: string, fx: FxRates, hist: FxHistory): number {
  if (currency === 'EUR') return 1
  const c = isPence(currency) ? 'GBP' : currency
  const r = closeAt(hist[c] ?? [], date) ?? fx[c]
  return r > 0 ? r * (isPence(currency) ? 100 : 1) : NaN
}

/** Buchungen in `base`: Kurs, Gebühren und Steuern umgerechnet. Stückzahlen (und damit Splits) bleiben. */
export function txsIn<T extends Tx>(txs: T[], base: DisplayCurrency, fx: FxRates, hist: FxHistory): T[] {
  if (base === 'EUR') return txs
  return txs.map((t) => {
    if (t.currency === base) return { ...t, fx_rate: null }
    const date = t.date.slice(0, 10)
    const from = t.fx_rate && t.fx_rate > 0 && t.currency !== 'EUR' ? t.fx_rate : perEur(t.currency, date, fx, hist)
    const to = perEur(base, date, fx, hist)
    const conv = (n: number) => (n === 0 ? 0 : (n / from) * to)
    // Ein Split trägt im Kurs nichts, die Stückzahl ist der Faktor
    return { ...t, price: conv(t.price), fees: conv(t.fees), taxes: conv(t.taxes), currency: base, fx_rate: null }
  })
}

/** Index-Kurse (EUR) in `base`, jeder Tag zu seinem Kurs. */
export function closesIn(closes: Closes, base: DisplayCurrency, fx: FxRates, hist: FxHistory): Closes {
  if (base === 'EUR') return closes
  return closes.map((c) => ({ date: c.date, close: c.close * perEur(base, c.date, fx, hist) }))
}

/**
 * Kurs in `cur` zum heutigen Devisenkurs; Prozentwerte bleiben. Ohne Zielwährung, bei gleicher Währung oder ohne
 * Devisenkurs kommt dasselbe Objekt zurück (nie eine unumgerechnete Zahl mit falschem Zeichen).
 */
export function quoteIn(q: Quote, cur: string | null | undefined, fx: FxRates | null | undefined): Quote {
  const from = q.currency ?? 'USD'
  if (!cur || !fx || from === cur) return q
  const base = displayCurrency(cur, fx)
  if (base !== cur) return q
  const rates = rebaseFx(fx, base)
  const conv = (n: number) => toEur(n, from, rates)
  if (!Number.isFinite(conv(1))) return q
  return {
    ...q,
    price: conv(q.price),
    change: conv(q.change),
    prev_close: conv(q.prev_close),
    day_high: conv(q.day_high),
    day_low: conv(q.day_low),
    ext_price: q.ext_price == null ? q.ext_price : conv(q.ext_price),
    close_price: q.close_price == null ? q.close_price : conv(q.close_price),
    currency: cur,
  }
}

export type DepotView = { currency: DisplayCurrency; positions: Position[]; totals: Totals }

/**
 * Positionen und Summen in der Währung der Gesamtsumme, je Depot zusätzlich in dessen Währung. Die Anteile (`share`)
 * stammen immer aus der Gesamtrechnung, weil sich Gewichte auf das Ganze beziehen.
 */
export function valuateAll({
  txs,
  quotes,
  fx,
  hist,
  total,
  depots,
  methods,
  today,
  dayStart,
}: {
  txs: Tx[]
  quotes: Record<string, PriceInfo | undefined>
  fx: FxRates
  hist: FxHistory
  total: DisplayCurrency
  depots: { id: string; currency?: string | null }[]
  methods?: CostMethods
  today?: string
  dayStart?: number
}): { positions: Position[]; totals: Totals; byDepot: Record<string, DepotView> } {
  const run = (list: Tx[], base: DisplayCurrency) => {
    const rates = rebaseFx(fx, base)
    return valuate(holdings(txsIn(list, base, fx, hist), rates, today, methods), quotes, rates, dayStart)
  }
  const all = run(txs, total)
  const shares = new Map(all.positions.map((p) => [`${p.portfolio_id}|${p.symbol}`, p.share]))
  const byDepot: Record<string, DepotView> = {}
  for (const d of depots) {
    const currency = displayCurrency(d.currency, fx)
    if (currency === total) {
      const positions = all.positions.filter((p) => p.portfolio_id === d.id)
      byDepot[d.id] = { currency, positions, totals: sum(positions) }
      continue
    }
    const own = run(txs.filter((t) => t.portfolio_id === d.id), currency)
    byDepot[d.id] = {
      currency,
      positions: own.positions.map((p) => ({ ...p, share: shares.get(`${p.portfolio_id}|${p.symbol}`) ?? null })),
      totals: own.totals,
    }
  }
  return { positions: all.positions, totals: all.totals, byDepot }
}

/**
 * Währung der Detailseite. `opened`: Währung der Herkunft (`null` = Handelswährung), `undefined` = ohne Herkunft
 * (Suche, Markt, Alarm, Direktlink): dann das aktive Depot mit der größten Position, sonst die Watchlist-Gruppe.
 */
export function originCurrency(
  opened: string | null | undefined,
  symbol: string,
  portfolio: { portfolios: { id: string; currency?: string | null; archived?: boolean }[]; txs: Tx[] } | null,
  groupCurrency: string | null | undefined,
): string | null {
  if (opened !== undefined) return opened
  if (portfolio) {
    const active = new Map(portfolio.portfolios.filter((p) => !p.archived).map((p) => [p.id, p]))
    // Kurse sind für die Stückzahl egal
    const held = holdings(portfolio.txs.filter((t) => t.symbol === symbol && active.has(t.portfolio_id)), {})
      .filter((h) => h.quantity > 1e-6)
      .sort((a, b) => b.quantity - a.quantity)
    if (held.length) return active.get(held[0].portfolio_id)!.currency === 'USD' ? 'USD' : 'EUR'
  }
  return groupCurrency ?? null
}
