import type { Bar } from '../lib/supabase'

/** Ab diesem Verhältnis von Höchst- zu Tiefstkurs wird logarithmisch gezeichnet (z. B. Werte mit Reverse-Splits). */
export const LOG_RATIO = 30

/** Lohnt sich eine logarithmische Preisskala? Linear wäre der neuere Verlauf bei großen Spannen eine flache Linie. */
export function needsLogScale(bars: Pick<Bar, 'h' | 'l'>[]): boolean {
  let hi = 0
  let lo = Infinity
  for (const b of bars) {
    if (b.h > hi) hi = b.h
    if (b.l > 0 && b.l < lo) lo = b.l
  }
  return hi > 0 && lo < Infinity && hi / lo > LOG_RATIO
}

export type SplitEvent = { t: number; factor: number }

/**
 * Yahoo liefert split-bereinigte Kurse (nach Reverse-Splits stehen früher oft fünf- oder sechsstellige Werte).
 * Für die Anzeige rechnen wir die damals gehandelten Preise zurück: Kurs × Faktor aller späteren Splits (Faktor = neu/alt).
 */
export function asTraded<B extends Pick<Bar, 't' | 'o' | 'h' | 'l' | 'c'>>(bars: B[], splits: SplitEvent[] | undefined): B[] {
  if (!splits?.length) return bars
  const sorted = [...splits].sort((a, b) => a.t - b.t)
  return bars.map((b) => {
    let f = 1
    for (const s of sorted) if (s.t > b.t) f *= s.factor
    if (f === 1) return b
    return { ...b, o: b.o * f, h: b.h * f, l: b.l * f, c: b.c * f }
  })
}

/** Beschriftung eines Splits, z. B. 1:30 (Reverse-Split, 30 alte → 1 neue Aktie) oder 2:1. */
export function splitLabel(factor: number): string {
  const r = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
  return factor < 1 ? `1:${r(1 / factor)}` : `${r(factor)}:1`
}
