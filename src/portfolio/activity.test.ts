import { describe, expect, it } from 'vitest'
import { activity, eventAmount, holdings, summarize, type Tx } from '../../supabase/functions/_shared/positions.ts'

const fx = { USD: 2 }
let n = 0
const tx = (o: Partial<Tx> & Pick<Tx, 'type' | 'date'>): Tx => ({
  portfolio_id: 'p1',
  symbol: 'ABC',
  name: 'Abc Corp',
  quantity: 0,
  price: 0,
  currency: 'EUR',
  fees: 0,
  taxes: 0,
  created_at: String(1000 + n++),
  ...o,
})

describe('activity', () => {
  it('computes realized gain, percent and holding days for a partial and a closing sale', () => {
    const txs = [
      tx({ type: 'buy', date: '2026-01-01', quantity: 10, price: 10, fees: 1 }),
      tx({ type: 'sell', date: '2026-01-31', quantity: 4, price: 15, fees: 1 }),
      tx({ type: 'sell', date: '2026-03-02', quantity: 6, price: 8 }),
    ]
    const { events, closed } = activity(txs, fx)
    // newest first
    expect(events.map((e) => e.tx.type)).toEqual(['sell', 'sell', 'buy'])
    const [last, first] = events
    // avg cost 10.1; first sale: 4 × 15 − 1 = 59 minus 40.4
    expect(first.cost_basis).toBeCloseTo(40.4)
    expect(first.realized).toBeCloseTo(18.6)
    expect(first.realized_pct).toBeCloseTo(18.6 / 40.4)
    expect(first.held_days).toBe(30)
    expect(first.closes).toBe(false)
    expect(first.quantity_after).toBeCloseTo(6)
    expect(last.realized).toBeCloseTo(48 - 60.6)
    expect(last.closes).toBe(true)
    expect(last.held_days).toBe(60)
    expect(closed).toHaveLength(1)
    expect(closed[0]).toMatchObject({ symbol: 'ABC', opened: '2026-01-01', closed: '2026-03-02', ended_by: 'sell' })
    expect(closed[0].realized).toBeCloseTo(18.6 + 48 - 60.6)
  })

  it('matches holdings().realized', () => {
    const txs = [
      tx({ type: 'buy', date: '2026-01-01', quantity: 10, price: 10 }),
      tx({ type: 'sell', date: '2026-02-01', quantity: 3, price: 12, fees: 2, taxes: 1 }),
      tx({ type: 'fee', date: '2026-02-02', price: 5 }),
    ]
    const sum = activity(txs, fx).events.reduce((s, e) => s + (e.realized ?? 0), 0)
    expect(sum).toBeCloseTo(holdings(txs, fx)[0].realized)
  })

  it('counts only the held part when selling more than held', () => {
    const txs = [tx({ type: 'buy', date: '2026-01-01', quantity: 5, price: 10 }), tx({ type: 'sell', date: '2026-02-01', quantity: 10, price: 12 })]
    const [sell] = activity(txs, fx).events
    expect(sell.cost_basis).toBeCloseTo(50)
    expect(sell.realized).toBeCloseTo(10) // half of 120 = 60, minus 50
    expect(sell.closes).toBe(true)
  })

  it('lists a sale without any holding with realized null', () => {
    const { events, closed, years } = activity([tx({ type: 'sell', date: '2026-02-01', quantity: 5, price: 12 })], fx)
    expect(events).toHaveLength(1)
    expect(events[0].realized).toBeNull()
    expect(events[0].held_days).toBeNull()
    expect(events[0].closes).toBe(false)
    expect(closed).toEqual([])
    expect(years[0].gains + years[0].losses).toBe(0)
  })

  it('keeps cost basis through a split', () => {
    const txs = [
      tx({ type: 'buy', date: '2026-01-01', quantity: 10, price: 100 }),
      tx({ type: 'split', date: '2026-02-01', quantity: 4 }),
      tx({ type: 'sell', date: '2026-03-01', quantity: 40, price: 30 }),
    ]
    const [sell] = activity(txs, fx).events
    expect(sell.cost_basis).toBeCloseTo(1000)
    expect(sell.realized).toBeCloseTo(200)
  })

  it('converts with the stored rate and with the current rate', () => {
    const base = { currency: 'USD', quantity: 10 }
    const stored = [
      tx({ ...base, type: 'buy', date: '2026-01-01', price: 20, fx_rate: 1 }), // 200 EUR
      tx({ ...base, type: 'sell', date: '2026-02-01', price: 30, fx_rate: 1.5 }), // 200 EUR
    ]
    expect(activity(stored, fx).events[0].realized).toBeCloseTo(0)
    const current = [
      tx({ ...base, type: 'buy', date: '2026-01-01', price: 20 }), // 100 EUR at 2.0
      tx({ ...base, type: 'sell', date: '2026-02-01', price: 30 }), // 150 EUR
    ]
    expect(activity(current, fx).events[0].realized).toBeCloseTo(50)
  })

  it('ends a period with transfer_out without a realized gain', () => {
    const txs = [
      tx({ type: 'buy', date: '2026-01-01', quantity: 10, price: 10 }),
      tx({ type: 'transfer_out', date: '2026-02-01', quantity: 10 }),
    ]
    const { events, closed, years } = activity(txs, fx)
    expect(events[0].realized).toBeNull()
    expect(events[0].closes).toBe(true)
    expect(events[0].held_days).toBe(31)
    expect(closed[0]).toMatchObject({ ended_by: 'transfer_out', realized: 0 })
    expect(years[0].gains + years[0].losses).toBe(0)
  })

  it('orders same-day buy before sell', () => {
    const txs = [
      tx({ type: 'sell', date: '2026-02-01', quantity: 5, price: 12 }),
      tx({ type: 'buy', date: '2026-02-01', quantity: 5, price: 10 }),
    ]
    const { events } = activity(txs, fx)
    expect(events[0].tx.type).toBe('sell')
    expect(events[0].realized).toBeCloseTo(10)
    expect(events[0].held_days).toBe(0)
  })

  it('opens a new period after a position closed', () => {
    const txs = [
      tx({ type: 'buy', date: '2026-01-01', quantity: 1, price: 10 }),
      tx({ type: 'sell', date: '2026-01-10', quantity: 1, price: 11 }),
      tx({ type: 'buy', date: '2026-02-01', quantity: 1, price: 10 }),
      tx({ type: 'dividend', date: '2026-02-15', price: 3 }),
      tx({ type: 'sell', date: '2026-03-01', quantity: 1, price: 9 }),
    ]
    const { closed } = activity(txs, fx)
    expect(closed.map((c) => [c.opened, c.realized, c.dividends])).toEqual([
      ['2026-02-01', -1, 3],
      ['2026-01-01', 1, 0],
    ])
  })

  it('sums years per portfolio', () => {
    const txs = [
      tx({ type: 'buy', date: '2025-05-01', quantity: 10, price: 10, fees: 1 }),
      tx({ type: 'sell', date: '2025-06-01', quantity: 5, price: 14 }),
      tx({ type: 'sell', date: '2026-01-05', quantity: 5, price: 8 }),
      tx({ type: 'dividend', date: '2026-01-06', price: 2 }),
      tx({ type: 'buy', date: '2026-01-07', portfolio_id: 'p2', quantity: 1, price: 5, fees: 0.5 }),
    ]
    const { years } = activity(txs, fx)
    const y = (year: number, pf: string) => years.find((x) => x.year === year && x.portfolio_id === pf)!
    expect(y(2025, 'p1').gains).toBeCloseTo(5 * 14 - 5 * 10.1)
    expect(y(2025, 'p1').fees).toBeCloseTo(1)
    expect(y(2026, 'p1').losses).toBeCloseTo(5 * 8 - 5 * 10.1)
    expect(y(2026, 'p1').dividends).toBeCloseTo(2)
    expect(y(2026, 'p2').fees).toBeCloseTo(0.5)
    expect(years[0].year).toBe(2026)
  })

  it('summarizes a filtered list', () => {
    const txs = [
      tx({ type: 'buy', date: '2026-01-01', quantity: 10, price: 10, fees: 1 }),
      tx({ type: 'sell', date: '2026-02-01', quantity: 5, price: 14, fees: 1 }),
      tx({ type: 'sell', date: '2026-03-01', quantity: 5, price: 8 }),
      tx({ type: 'dividend', date: '2026-03-02', price: 4, taxes: 1 }),
      tx({ type: 'fee', date: '2026-03-03', price: 2 }),
    ]
    const { events } = activity(txs, fx)
    const s = summarize(events, fx)
    expect(s.sales).toBe(2)
    expect(s.gains).toBeCloseTo(69 - 50.5)
    expect(s.losses).toBeCloseTo(40 - 50.5)
    expect(s.net).toBeCloseTo(s.gains + s.losses)
    expect(s.dividends).toBeCloseTo(3)
    expect(s.fees).toBeCloseTo(1 + 1 + 2)
    expect(summarize(events.filter((e) => e.tx.type === 'dividend'), fx).sales).toBe(0)
    expect(eventAmount(events.find((e) => e.tx.type === 'buy')!, fx)).toBeCloseTo(101)
    expect(eventAmount(events.filter((e) => e.tx.type === 'sell')[1], fx)).toBeCloseTo(69)
  })
})
