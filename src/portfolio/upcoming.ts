// Kommende Termine der gehaltenen Werte: Ex-Dividende und Quartalszahlen (#78).
import { toEur, type FxRates } from '../../supabase/functions/_shared/positions.ts'
import type { Dividend, EarningsEvent } from '../lib/supabase'

export const UPCOMING_DAYS = 60

export type Upcoming = {
  symbol: string
  date: string
  type: 'ex' | 'earnings'
  /** Nur Ex-Termine: letzte Zahlung × Stückzahl in EUR, vor Steuern */
  amount: number | null
  estimated: boolean
}

/** `held`: Positionen der nicht archivierten Depots; derselbe Wert in mehreren Depots wird eine Zeile. */
export function upcomingDates(
  held: { symbol: string; quantity: number }[],
  dividends: Dividend[],
  events: EarningsEvent[],
  fx: FxRates,
  today: string,
): Upcoming[] {
  const qty = new Map<string, number>()
  for (const p of held) if (p.quantity > 1e-6) qty.set(p.symbol, (qty.get(p.symbol) ?? 0) + p.quantity)
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + UPCOMING_DAYS * 864e5).toISOString().slice(0, 10)
  const within = (d: string | null): d is string => !!d && d >= today && d <= until
  const out: Upcoming[] = []
  for (const d of dividends) {
    const n = qty.get(d.symbol)
    if (!n || !within(d.ex_date)) continue
    const eur = d.last_amount != null && d.currency ? toEur(d.last_amount * n, d.currency, fx) : NaN
    out.push({ symbol: d.symbol, date: d.ex_date, type: 'ex', amount: Number.isFinite(eur) ? eur : null, estimated: false })
  }
  for (const e of events) {
    if (qty.has(e.symbol) && within(e.next_date)) out.push({ symbol: e.symbol, date: e.next_date, type: 'earnings', amount: null, estimated: !!e.estimated })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol) || a.type.localeCompare(b.type))
}
