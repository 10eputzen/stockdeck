import { describe, expect, it } from 'vitest'
import { activity, costMethodsOf, holdings, type Tx } from '../../supabase/functions/_shared/positions.ts'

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
const fifo = { p1: 'fifo' as const }

describe('cost method per depot (#40)', () => {
  const buys = [
    tx({ type: 'buy', date: '2026-01-01', quantity: 10, price: 10 }),
    tx({ type: 'buy', date: '2026-02-01', quantity: 10, price: 20 }),
  ]

  it('costMethodsOf only lists FIFO depots', () => {
    expect(costMethodsOf([{ id: 'a', cost_method: 'fifo' }, { id: 'b', cost_method: 'average' }, { id: 'c' }])).toEqual({ a: 'fifo' })
  })

  it('#40: FIFO sells the oldest lots first, average uses the mean', () => {
    const txs = [...buys, tx({ type: 'sell', date: '2026-03-01', quantity: 5, price: 30 })]
    const avg = activity(txs, {}).events[0]
    expect(avg.cost_basis).toBeCloseTo(75)
    const f = activity(txs, {}, fifo).events[0]
    expect(f.cost_basis).toBeCloseTo(50)
    expect(f.realized).toBeCloseTo(100)
    expect(f.held_days).toBe(59)
    expect(holdings(txs, {}, undefined, fifo)[0].cost).toBeCloseTo(250)
    expect(holdings(txs, {})[0].cost).toBeCloseTo(225)
  })

  it('#40: a partial sell spans lots, a split scales them', () => {
    const txs = [
      buys[0],
      tx({ type: 'split', date: '2026-01-15', quantity: 2 }),
      buys[1],
      tx({ type: 'sell', date: '2026-03-01', quantity: 25, price: 10 }),
    ]
    const e = activity(txs, {}, fifo).events[0]
    // 20 Stück aus Posten 1 (Einstand 100) + 5 aus Posten 2 (Einstand 100 von 200)
    expect(e.cost_basis).toBeCloseTo(200)
    expect(holdings(txs, {}, undefined, fifo)[0]).toMatchObject({ quantity: 5, cost: expect.closeTo(100, 6) })
  })

  it('#40: transfer_out takes the oldest lots with it', () => {
    const txs = [...buys, tx({ type: 'transfer_out', date: '2026-03-01', quantity: 10 })]
    expect(holdings(txs, {}, undefined, fifo)[0].cost).toBeCloseTo(200)
    expect(holdings(txs, {})[0].cost).toBeCloseTo(150)
  })

  it('#40: both methods give the same total once the position is closed', () => {
    const txs = [...buys, tx({ type: 'sell', date: '2026-03-01', quantity: 12, price: 30 }), tx({ type: 'sell', date: '2026-04-01', quantity: 8, price: 25 })]
    const sum = (m?: Record<string, 'fifo'>) => activity(txs, {}, m).closed[0].realized
    expect(sum(fifo)).toBeCloseTo(sum())
  })

  it('#40: depots without FIFO stay on average cost', () => {
    const txs = [...buys, tx({ type: 'sell', date: '2026-03-01', quantity: 5, price: 30 })]
    expect(activity(txs, {}, { other: 'fifo' }).events[0].cost_basis).toBeCloseTo(75)
  })
})
