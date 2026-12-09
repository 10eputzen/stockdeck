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
