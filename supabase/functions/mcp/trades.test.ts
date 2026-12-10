import { describe, expect, it } from 'vitest'
import type { Tx } from '../_shared/positions.ts'
import { buildTrades, LIST_TRADES_TOOL } from './trades.ts'

const base = { currency: 'EUR', fees: 0, taxes: 0, name: null }
const txs: Tx[] = [
  { ...base, portfolio_id: 'p1', symbol: 'AAA', type: 'buy', date: '2025-03-01', quantity: 10, price: 10 },
  { ...base, portfolio_id: 'p1', symbol: 'AAA', type: 'sell', date: '2025-09-01', quantity: 4, price: 15, fees: 1 },
  { ...base, portfolio_id: 'p1', symbol: 'AAA', type: 'sell', date: '2026-02-01', quantity: 6, price: 8 },
  { ...base, portfolio_id: 'p2', symbol: 'BBB', type: 'buy', date: '2026-01-01', quantity: 1, price: 50 },
  { ...base, portfolio_id: 'p2', symbol: 'BBB', type: 'dividend', date: '2026-01-05', quantity: 0, price: 2 },
]
const names = new Map([
  ['p1', 'Depot One'],
  ['p2', 'Depot Two'],
])

describe('list_trades', () => {
  it('is announced as a read-only tool', () => {
    expect(LIST_TRADES_TOOL.name).toBe('list_trades')
    expect(LIST_TRADES_TOOL.annotations.readOnlyHint).toBe(true)
    expect(Object.keys(LIST_TRADES_TOOL.inputSchema.properties)).toEqual(['portfolio', 'symbol', 'year', 'type', 'limit'])
  })

  it('returns sales with totals for the filter', () => {
    const r = buildTrades(txs, names, {}, {})
    expect(r.events.map((e) => [e.date, e.realized])).toEqual([
      ['2026-02-01', -12],
      ['2025-09-01', 19],
    ])
    expect(r.events[0]).toMatchObject({ portfolio: 'Depot One', held_days: 337, closes: true, quantity_after: 0 })
    expect(r.events[1]).toMatchObject({ cost_basis: 40, realized_pct: 47.5, closes: false })
    expect(r.totals).toEqual({ realized: 7, gains: 19, losses: -12, dividends: 2, fees: 1, sales: 2 })
    expect(r.closed).toHaveLength(1)
    expect(r.closed[0]).toMatchObject({ symbol: 'AAA', realized: 7, ended_by: 'sell', portfolio: 'Depot One' })
  })

  it('filters by year and lists all types on request', () => {
    const r = buildTrades(txs, names, {}, { year: 2026, type: 'all' })
    expect(r.events.map((e) => e.type)).toEqual(['sell', 'dividend', 'buy'])
    expect(r.totals).toMatchObject({ realized: -12, dividends: 2 })
    expect(buildTrades(txs, names, {}, { year: 2025 }).closed).toEqual([])
  })

  it('respects the limit', () => {
    const r = buildTrades(txs, names, {}, { limit: 1 })
    expect(r.count).toBe(1)
    expect(r.total_matching).toBe(2)
  })
})
