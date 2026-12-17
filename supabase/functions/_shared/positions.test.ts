// All data in this file is made up.
import { describe, expect, it } from 'vitest'
import { holdings, type Tx } from './positions.ts'

const tx = (o: Partial<Tx>): Tx => ({ portfolio_id: 'p1', symbol: 'ABC', type: 'buy', date: '2026-01-02', quantity: 1, price: 10, currency: 'EUR', fees: 0, taxes: 0, ...o })

describe('holdings ISIN (#66)', () => {
  it('carries the ISIN of the transactions', () => {
    const [h] = holdings([tx({ isin: 'US0000000001' })], {})
    expect(h.isin).toBe('US0000000001')
  })

  it('takes the newest ISIN after an ISIN change under the same symbol', () => {
    const [h] = holdings(
      [
        tx({ isin: 'US0000000001', quantity: 5 }),
        tx({ type: 'transfer_out', isin: 'US0000000001', date: '2026-02-01', quantity: 5 }),
        tx({ type: 'transfer_in', isin: 'US0000000002', date: '2026-02-01', quantity: 5 }),
      ],
      {},
    )
    expect(h.quantity).toBe(5)
    expect(h.isin).toBe('US0000000002')
  })

  it('is null when no transaction has an ISIN', () => {
    expect(holdings([tx({ isin: null }), tx({})], {})[0].isin).toBeNull()
  })
})
