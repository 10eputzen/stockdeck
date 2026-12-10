import type { ClosedPosition, TxEvent, TxType } from '../../supabase/functions/_shared/positions.ts'
import type { PfParams } from '../lib/nav'

export type TypeFilter = 'buy' | 'sell' | 'dividend' | 'other'
export const TYPE_FILTERS: TypeFilter[] = ['buy', 'sell', 'dividend', 'other']

export const typeGroup = (t: TxType): TypeFilter =>
  t === 'buy' ? 'buy' : t === 'sell' ? 'sell' : t === 'dividend' ? 'dividend' : 'other'

export const yearOf = (date: string) => date.slice(0, 4)

/** Namen je Symbol: Buchungsname, sonst Profilname. */
export type NameOf = (symbol: string, own?: string | null) => string

const matches = (q: string, symbol: string, name: string) => {
  const s = q.trim().toLowerCase()
  return !s || symbol.toLowerCase().includes(s) || name.toLowerCase().includes(s)
}

/** Filter der Aktivitätsliste; `pf`, `y`, `t` und `q` kommen aus der Adresse. */
export function filterEvents(events: TxEvent[], p: PfParams, nameOf: NameOf): TxEvent[] {
  return events.filter(
    (e) =>
      (!p.pf || e.tx.portfolio_id === p.pf) &&
      (!p.y || yearOf(e.tx.date) === p.y) &&
      (!p.t || typeGroup(e.tx.type) === p.t) &&
      matches(p.q ?? '', e.tx.symbol, nameOf(e.tx.symbol, e.tx.name)),
  )
}

/** Geschlossene Positionen: Depot, Jahr (des Abschlusses) und Text gelten, der Typ nicht. */
export function filterClosed(closed: ClosedPosition[], p: PfParams, nameOf: NameOf): ClosedPosition[] {
  return closed.filter(
    (c) =>
      (!p.pf || c.portfolio_id === p.pf) &&
      (!p.y || yearOf(c.closed) === p.y) &&
      matches(p.q ?? '', c.symbol, nameOf(c.symbol, c.name)),
  )
}

export const hasFilter = (p: PfParams) => !!(p.pf || p.y || p.t || p.q)

/** Haltedauer kurz: "12 d", "3 m", "1 y 3 m". */
export function heldLabel(days: number, units: { d: string; m: string; y: string }): string {
  if (days < 60) return `${days} ${units.d}`
  const months = Math.round(days / 30.4375)
  if (months < 12) return `${months} ${units.m}`
  const y = Math.floor(months / 12)
  const m = months % 12
  return m ? `${y} ${units.y} ${m} ${units.m}` : `${y} ${units.y}`
}
