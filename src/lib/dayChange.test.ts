import { describe, expect, it } from 'vitest'
import type { Tx } from '../../supabase/functions/_shared/positions.ts'
import { changeToday, dayStartIn, holdings, valuate } from '../../supabase/functions/_shared/positions.ts'

// 3. Dezember, 00:00 in Berlin = 2. Dezember 23:00 UTC
const dayStart = Date.parse('2026-12-02T23:00:00Z')

describe('changeToday', () => {
  it('counts the change of a value that traded today', () => {
    expect(changeToday({ price: 110, change: 10, quote_time: '2026-12-03T15:00:00Z' }, dayStart)).toBe(10)
  })

  it('ignores the previous session for a value that has not traded today', () => {
    // US-Aktie am Vormittag: Finnhub liefert noch die Bewegung von gestern
    expect(changeToday({ price: 110, change: 10, quote_time: '2026-12-02T21:00:00Z' }, dayStart)).toBe(0)
  })

  it('uses a pre-market price from today against the last close', () => {
    const q = { price: 115, change: 5, quote_time: '2026-12-02T21:00:00Z', ext_applied: 'pre' as const, ext_time: '2026-12-03T10:00:00Z', close_price: 110 }
    expect(changeToday(q, dayStart)).toBe(5)
  })

  it('ignores a post-market price from yesterday', () => {
    const q = { price: 112, change: 12, quote_time: '2026-12-02T21:00:00Z', ext_applied: 'post' as const, ext_time: '2026-12-02T22:30:00Z', close_price: 110 }
    expect(changeToday(q, dayStart)).toBe(0)
  })

  it('keeps the old behaviour without a day start or quote time', () => {
    expect(changeToday({ price: 110, change: 10, quote_time: '2026-12-02T21:00:00Z' })).toBe(10)
    expect(changeToday({ price: 110, change: 10 }, dayStart)).toBe(10)
  })
})

describe('dayStartIn', () => {
  it('finds midnight in winter and summer time', () => {
    expect(new Date(dayStartIn(new Date('2026-12-03T18:00:00Z'), 'Europe/Berlin')).toISOString()).toBe('2026-12-02T23:00:00.000Z')
    expect(new Date(dayStartIn(new Date('2026-07-01T22:30:00Z'), 'Europe/Berlin')).toISOString()).toBe('2026-07-01T22:00:00.000Z')
    expect(new Date(dayStartIn(new Date('2026-12-03T00:30:00Z'), 'America/New_York')).toISOString()).toBe('2026-12-02T05:00:00.000Z')
  })
})

describe('valuate day total', () => {
  it('sums only today\'s moves into the day total', () => {
    const txs = [
      { portfolio_id: 'p', symbol: 'US', type: 'buy' as const, date: '2026-01-01', quantity: 10, price: 100, currency: 'EUR', fees: 0, taxes: 0 },
      { portfolio_id: 'p', symbol: 'DE', type: 'buy' as const, date: '2026-01-01', quantity: 10, price: 100, currency: 'EUR', fees: 0, taxes: 0 },
    ]
    const quotes = {
      US: { price: 120, change: 20, currency: 'EUR', quote_time: '2026-12-02T21:00:00Z' },
      DE: { price: 105, change: 5, currency: 'EUR', quote_time: '2026-12-03T09:00:00Z' },
    }
    const { totals } = valuate(holdings(txs, { EUR: 1 }), quotes, { EUR: 1 }, dayStart)
    expect(totals.day).toBe(50)
    expect(totals.value).toBe(2250)
  })
})

describe('valuate day total with purchases made today', () => {
  const buy = (date: string, quantity: number, price: number): Tx =>
    ({ portfolio_id: 'p', symbol: 'DE', type: 'buy' as const, date, quantity, price, currency: 'EUR', fees: 0, taxes: 0 })
  const quote = { DE: { price: 105, change: 5, currency: 'EUR', quote_time: '2026-12-03T09:00:00Z' } }
  const run = (txs: Tx[]) =>
    valuate(holdings(txs, { EUR: 1 }, '2026-12-03'), quote, { EUR: 1 }, dayStart).totals.day

  it('counts a position bought today only since the purchase price', () => {
    expect(run([buy('2026-12-03', 10, 103)])).toBe(20)
  })

  it('splits a partial purchase today: old shares full move, new shares since purchase', () => {
    expect(run([buy('2026-01-01', 10, 100), buy('2026-12-03', 10, 104)])).toBe(50 + 10)
  })

  it('a sale today reduces the shares bought today first', () => {
    const sell = { ...buy('2026-12-03', 5, 105), type: 'sell' as const }
    expect(run([buy('2026-01-01', 10, 100), buy('2026-12-03', 10, 104), sell])).toBe(50 + 5)
  })

  it('counts nothing for a purchase today when the value has not traded today', () => {
    const stale = { DE: { price: 105, change: 5, currency: 'EUR', quote_time: '2026-12-02T21:00:00Z' } }
    const { totals } = valuate(holdings([buy('2026-12-03', 10, 103)], { EUR: 1 }, '2026-12-03'), stale, { EUR: 1 }, dayStart)
    expect(totals.day).toBe(0)
  })
})
