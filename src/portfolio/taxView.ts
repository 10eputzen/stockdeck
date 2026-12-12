import { taxYears, type AssetClass, type ClassSummary, type TaxResult, type TaxYearSummary } from '../../supabase/functions/_shared/fifo.ts'
import type { Tx } from '../../supabase/functions/_shared/positions.ts'

/** Hinweise je Buchung (Schlüssel der Übersetzungen portfolio.tax.flag_*). */
export const FLAGS = ['missing_buys', 'missing_fx', 'transfer_cost', 'unclassified', 'unsupported_short'] as const

/** Reihenfolge der Verlusttöpfe im Report: Aktien zuerst (eigener Verlusttopf), Krypto zuletzt (§ 23 EStG). */
export const CLASS_ORDER: AssetClass[] = ['stock', 'fund', 'derivative', 'other', 'crypto']

/** Jahre mit Verkäufen oder Dividenden, neueste zuerst. */
export function taxYearList(r: TaxResult): number[] {
  const ys = new Set<number>()
  for (const s of r.sales) ys.add(Number(s.sale_date.slice(0, 4)))
  for (const d of r.dividends) ys.add(Number(d.date.slice(0, 4)))
  return [...ys].sort((a, b) => b - a)
}

/** Standardjahr: das letzte abgeschlossene Jahr mit Verkäufen, sonst das neueste. */
export function defaultYear(years: number[], now = new Date()): number | null {
  const last = now.getFullYear() - 1
  return years.find((y) => y <= last) ?? years[0] ?? null
}

/**
 * Depots, deren Buchungen überwiegend in Fremdwährung laufen: meist ausländische Broker ohne
 * deutschen Steuerabzug, deren Erträge in die Anlage KAP gehören. Nur ein Hinweis.
 */
export function foreignDepots(txs: Tx[]): Set<string> {
  const count = new Map<string, { all: number; foreign: number }>()
  for (const t of txs) {
    const c = count.get(t.portfolio_id) ?? { all: 0, foreign: 0 }
    c.all++
    if (t.currency !== 'EUR') c.foreign++
    count.set(t.portfolio_id, c)
  }
  return new Set([...count].filter(([, c]) => c.foreign * 2 > c.all).map(([id]) => id))
}

export type TaxScope = {
  sales: TaxResult['sales']
  dividends: TaxResult['dividends']
  /** je Depot (Reihenfolge der Depotliste) */
  depots: TaxYearSummary[]
  /** Summe aller Depots im Filter */
  total: TaxYearSummary
}

const add = (a: ClassSummary, b: ClassSummary): ClassSummary => ({
  gains: a.gains + b.gains,
  losses: a.losses + b.losses,
  net: a.net + b.net,
  tax_free: a.tax_free + b.tax_free,
  sales: a.sales + b.sales,
  taxes_withheld: a.taxes_withheld + b.taxes_withheld,
})

/** Verkäufe, Dividenden und Summen für ein Jahr und optional ein Depot. */
export function taxScope(r: TaxResult, year: number, pfId: string | undefined, order: string[]): TaxScope {
  const inPf = (id: string) => !pfId || id === pfId
  const y = String(year)
  const depots = taxYears(r, year)
    .filter((s) => inPf(s.portfolio_id))
    .sort((a, b) => order.indexOf(a.portfolio_id) - order.indexOf(b.portfolio_id))
  const total: TaxYearSummary = {
    year,
    portfolio_id: '',
    classes: {},
    dividends: { gross: 0, taxes: 0, fees: 0, net: 0, count: 0 },
    fees: 0,
    taxes_withheld: 0,
    flagged: 0,
  }
  for (const d of depots) {
    for (const [k, c] of Object.entries(d.classes) as [AssetClass, ClassSummary][]) {
      const cur = total.classes[k]
      total.classes[k] = cur ? add(cur, c) : { ...c }
    }
    total.dividends.gross += d.dividends.gross
    total.dividends.taxes += d.dividends.taxes
    total.dividends.fees += d.dividends.fees
    total.dividends.net += d.dividends.net
    total.dividends.count += d.dividends.count
    total.fees += d.fees
    total.taxes_withheld += d.taxes_withheld
    total.flagged += d.flagged
  }
  return {
    sales: r.sales.filter((s) => inPf(s.portfolio_id) && s.sale_date.startsWith(y)),
    dividends: r.dividends.filter((d) => inPf(d.portfolio_id) && d.date.startsWith(y)),
    depots,
    total,
  }
}

/** Anlageklassen eines Summenblocks in Report-Reihenfolge. */
export const classesOf = (s: TaxYearSummary) => CLASS_ORDER.filter((c) => s.classes[c])
