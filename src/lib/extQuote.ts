import type { Quote } from './supabase'

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Kurs mit dem vor- bzw. nachbörslichen Preis statt dem Schlusskurs, wie ihn Broker außerhalb der
 * US-Handelszeit zeigen. Veränderung vorbörslich gegen den letzten Schlusskurs (der neue Handelstag
 * hat noch nicht begonnen), nachbörslich gegen den Schluss des Vortags (Tagesbewegung samt Nachbörse).
 * Ohne vor-/nachbörslichen Kurs bleibt der Kurs unverändert.
 */
export function withExt(q: Quote): Quote {
  if (q.ext_applied || !q.ext_session || q.ext_price == null) return q
  const base = q.ext_session === 'pre' ? q.price : q.prev_close
  if (!base) return q
  const change = q.ext_price - base
  return {
    ...q,
    price: q.ext_price,
    change: round2(change),
    change_pct: round2((change / base) * 100),
    prev_close: base,
    ext_applied: q.ext_session,
    close_price: q.price,
  }
}

/** Alle Kurse umstellen, wenn der Nutzer den vor-/nachbörslichen Kurs als Standard gewählt hat. */
export function applyExt(quotes: Record<string, Quote>, on: boolean): Record<string, Quote> {
  if (!on) return quotes
  return Object.fromEntries(Object.entries(quotes).map(([s, q]) => [s, withExt(q)]))
}
