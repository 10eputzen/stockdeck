import type { DividendRow, Realization } from '../../supabase/functions/_shared/fifo.ts'

/** Spaltenköpfe der CSV-Dateien (übersetzt), Reihenfolge wie die Spalten. */
export type TaxCsvLabels = {
  sales: string[]
  dividends: string[]
  classes: Record<string, string>
  flags: Record<string, string>
}

export const SALES_COLS = 14
export const DIVIDEND_COLS = 9

const cell = (v: string | number | null | undefined) => {
  const s = String(v ?? '').replace(/\r?\n/g, ' ')
  return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Textzelle: führende Formelzeichen entschärfen, damit Excel einen Namen wie „=…“ nicht als Formel ausführt. */
const txt = (v: string | null | undefined) => {
  const s = String(v ?? '')
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
}

/** Betrag ohne Tausendertrennzeichen, mit Komma (de) oder Punkt (en), damit Excel ihn als Zahl liest. */
export const csvNum = (n: number | null | undefined, comma: boolean, digits = 2) =>
  n == null || !Number.isFinite(n) ? '' : comma ? n.toFixed(digits).replace('.', ',') : n.toFixed(digits)

const qty = (n: number, comma: boolean) => csvNum(n, comma, 6).replace(/[.,]?0+$/, '')

const join = (rows: (string | number | null | undefined)[][]) => rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n'

/** Verkäufe: eine Zeile je Verkauf, Semikolon, deutsches oder englisches Zahlenformat. */
export function salesCsv(sales: Realization[], pfName: (id: string) => string, l: TaxCsvLabels, comma: boolean): string {
  const rows = sales.map((s) => [
    s.sale_date,
    txt(pfName(s.portfolio_id)),
    l.classes[s.asset_class] ?? s.asset_class,
    txt(s.name ?? s.symbol),
    txt(s.isin),
    txt(s.symbol),
    qty(s.quantity, comma),
    csvNum(s.proceeds_eur, comma),
    csvNum(s.cost_eur, comma),
    csvNum(s.gain_eur, comma),
    csvNum(s.gain_tax_free_eur || null, comma),
    csvNum(s.taxes_withheld_eur, comma),
    s.lots.map((x) => `${x.date}:${qty(x.quantity, false)}:${x.cost_eur.toFixed(2)}`).join('|'),
    s.flags.map((f) => l.flags[f] ?? f).join(', '),
  ])
  return join([l.sales, ...rows])
}

/** Dividenden: eine Zeile je Ausschüttung. */
export function dividendsCsv(divs: DividendRow[], pfName: (id: string) => string, l: TaxCsvLabels, comma: boolean): string {
  const rows = divs.map((d) => [
    d.date,
    txt(pfName(d.portfolio_id)),
    l.classes[d.asset_class] ?? d.asset_class,
    txt(d.name ?? d.symbol),
    txt(d.isin),
    csvNum(d.gross_eur, comma),
    csvNum(d.taxes_eur, comma),
    csvNum(d.net_eur, comma),
    d.flags.map((f) => l.flags[f] ?? f).join(', '),
  ])
  return join([l.dividends, ...rows])
}

/** Datei herunterladen (UTF-8 mit BOM, damit Excel Umlaute erkennt). */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
