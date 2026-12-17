// All data in this file is made up.
import { describe, expect, it } from 'vitest'
import { reconcile } from './reconcile.ts'

const book = (isin: string | null, quantity: number, symbol = 'S' + isin?.slice(-2)) => ({ isin, symbol, name: null, quantity })

describe('reconcile (#66)', () => {
  it('reports only matches when all quantities are equal', () => {
    const rows = reconcile([{ isin: 'US0000000001', quantity: 3 }], [book('US0000000001', 3)])
    expect(rows.map((r) => r.status)).toEqual(['match'])
  })

  it('matches by ISIN, never by equal quantity', () => {
    const rows = reconcile(
      [
        { isin: 'US0000000001', quantity: 33 },
        { isin: 'US0000000002', quantity: 33 },
      ],
      [book('US0000000001', 33)],
    )
    expect(rows.map((r) => [r.status, 'isin' in r ? r.isin : ''])).toEqual([
      ['missing_in_stockdeck', 'US0000000002'],
      ['match', 'US0000000001'],
    ])
  })

  it('uses a tolerance for fractional quantities', () => {
    expect(reconcile([{ isin: 'US0000000001', quantity: 33 }], [book('US0000000001', 33.0000000001)])[0].status).toBe('match')
    expect(reconcile([{ isin: 'US0000000001', quantity: 33 }], [book('US0000000001', 33.5)])[0].status).toBe('differs')
  })

  it('sums the same ISIN on both sides', () => {
    const rows = reconcile(
      [
        { isin: 'US0000000001', quantity: 2 },
        { isin: 'US0000000001', quantity: 3 },
      ],
      [book('US0000000001', 1, 'A'), book('US0000000001', 4, 'B')],
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'match', bank: 5, stockdeck: 5 })
  })

  it('flags stockdeck positions without ISIN and ignores closed ones', () => {
    const rows = reconcile([], [book(null, 2, 'X'), book('US0000000009', 0)])
    expect(rows).toEqual([{ status: 'no_isin', symbol: 'X', name: null, stockdeck: 2 }])
  })

  it('reports positions only in stockdeck, and handles empty lists', () => {
    expect(reconcile([], [book('US0000000001', 1)])[0].status).toBe('missing_at_bank')
    expect(reconcile([], [])).toEqual([])
    expect(reconcile([{ isin: 'US0000000001', quantity: 1 }], [])[0].status).toBe('missing_in_stockdeck')
  })

  it('sorts differences first, matches last', () => {
    const rows = reconcile(
      [
        { isin: 'US0000000001', quantity: 1 },
        { isin: 'US0000000002', quantity: 1 },
      ],
      [book('US0000000001', 1), book('US0000000002', 2)],
    )
    expect(rows.map((r) => r.status)).toEqual(['differs', 'match'])
  })
})
