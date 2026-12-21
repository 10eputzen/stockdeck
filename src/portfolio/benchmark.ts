// Vergleich mit einem Index (gleiche Einzahlungen in einen thesaurierenden ETF) und größter Rückgang (#75).
import { closeAt, type Closes, type HistPoint } from './history'

export const BENCHMARKS = [
  { symbol: 'EUNL.DE', name: 'MSCI World' },
  { symbol: 'SXR8.DE', name: 'S&P 500' },
  { symbol: 'EXS1.DE', name: 'DAX' },
  { symbol: 'VWCE.DE', name: 'FTSE All-World' },
]

export type BenchResult =
  | { ok: true; line: { date: string; value: number }[]; gain: number }
  | { ok: false; reason: 'too-old' | 'withdrawals' | 'no-data'; since?: string }

/** Toleranz in Euro, bevor ein negativer Index-Bestand als „mehr entnommen als angelegt“ gilt. */
const TOLERANCE = 1

/** `points` = unausgedünnte Punkte des Zeitraums samt Basistag, wie `slice()` sie liefert. */
export function benchmark(points: HistPoint[], closes: Closes): BenchResult {
  if (!points.length || !closes.length) return { ok: false, reason: 'no-data' }
  const base = points[0]
  if (closes[0].date > base.date) return { ok: false, reason: 'too-old', since: closes[0].date }
  let units = base.value / closeAt(closes, base.date)!
  let netIn = base.netIn
  const line: { date: string; value: number }[] = []
  for (const p of points) {
    const close = closeAt(closes, p.date)!
    units += (p.netIn - netIn) / close
    netIn = p.netIn
    if (units * close < -TOLERANCE) return { ok: false, reason: 'withdrawals' }
    units = Math.max(0, units)
    line.push({ date: p.date, value: units * close })
  }
  return { ok: true, line, gain: line[line.length - 1].value - base.value - (netIn - base.netIn) }
}

/**
 * Größter Rückgang vom vorherigen Höchststand, aus verketteten Tagesrenditen: eine Einzahlung zählt zu
 * Tagesbeginn, eine Auszahlung zum Tagesende, damit Geldflüsse weder Gewinn noch Verlust sind.
 */
export function maxDrawdown(points: HistPoint[]): { pct: number; from: string; to: string } | null {
  let index = 1
  let high = 1
  let highDate = points[0]?.date ?? ''
  let worst: { pct: number; from: string; to: string } | null = null
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const d = b.netIn - a.netIn
    const base = d > 0 ? a.value + d : a.value
    if (!(base > 0) || !(a.value > 0 || d > 0)) continue
    const r = (d > 0 ? b.value : b.value - d) / base
    if (!Number.isFinite(r) || r < 0) continue
    // Ein neuer Höchststand beginnt am Vortag, wenn von dort aus gefallen wird
    index *= r
    if (index >= high) {
      high = index
      highDate = b.date
    } else {
      const pct = index / high - 1
      if (pct < -1e-6 && (!worst || pct < worst.pct)) worst = { pct, from: highDate, to: b.date }
    }
  }
  return worst
}
