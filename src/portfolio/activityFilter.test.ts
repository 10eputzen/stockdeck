import { describe, expect, it } from 'vitest'
import { activity, type Tx } from '../../supabase/functions/_shared/positions.ts'
import { filterClosed, filterEvents, hasFilter, heldLabel } from './activityFilter'

const base = { quantity: 1, price: 10, currency: 'EUR', fees: 0, taxes: 0 }
const txs: Tx[] = [
  { ...base, portfolio_id: 'a', symbol: 'AAA', name: 'Alpha Corp', type: 'buy', date: '2025-01-02' },
  { ...base, portfolio_id: 'a', symbol: 'AAA', name: 'Alpha Corp', type: 'sell', date: '2026-01-02' },
  { ...base, portfolio_id: 'b', symbol: 'BBB', name: 'Beta Inc', type: 'buy', date: '2026-02-01' },
  { ...base, portfolio_id: 'b', symbol: 'BBB', name: 'Beta Inc', type: 'dividend', date: '2026-03-01' },
]
const { events, closed } = activity(txs, {})
const nameOf = (s: string, own?: string | null) => own ?? s

describe('activity filter', () => {
  it('filters by portfolio, year, type and text', () => {
    expect(filterEvents(events, {}, nameOf)).toHaveLength(4)
    expect(filterEvents(events, { pf: 'a' }, nameOf)).toHaveLength(2)
    expect(filterEvents(events, { y: '2026' }, nameOf)).toHaveLength(3)
    expect(filterEvents(events, { t: 'sell' }, nameOf).map((e) => e.tx.symbol)).toEqual(['AAA'])
    expect(filterEvents(events, { t: 'other' }, nameOf)).toHaveLength(0)
    expect(filterEvents(events, { q: 'beta' }, nameOf)).toHaveLength(2)
    expect(filterEvents(events, { q: 'aaa', y: '2025' }, nameOf)).toHaveLength(1)
  })
  it('filters closed positions by portfolio and closing year', () => {
    expect(filterClosed(closed, { y: '2026' }, nameOf)).toHaveLength(1)
    expect(filterClosed(closed, { y: '2025' }, nameOf)).toHaveLength(0)
    expect(filterClosed(closed, { pf: 'b' }, nameOf)).toHaveLength(0)
  })
  it('knows when a filter is set', () => {
    expect(hasFilter({})).toBe(false)
    expect(hasFilter({ y: '2026' })).toBe(true)
  })
  it('formats the holding period', () => {
    const u = { d: 'd', m: 'm', y: 'y' }
    expect(heldLabel(0, u)).toBe('0 d')
    expect(heldLabel(45, u)).toBe('45 d')
    expect(heldLabel(100, u)).toBe('3 m')
    expect(heldLabel(365, u)).toBe('1 y')
    expect(heldLabel(460, u)).toBe('1 y 3 m')
  })
})
