import { describe, expect, it } from 'vitest'
import type { Dividend, EarningsEvent } from '../lib/supabase'
import { upcomingDates } from './upcoming'

const div = (symbol: string, ex_date: string | null, last_amount: number | null = 1, currency = 'EUR'): Dividend => ({ symbol, ex_date, pay_date: null, last_amount, last_date: null, currency })
const ev = (symbol: string, next_date: string | null, estimated = false) => ({ symbol, next_date, estimated }) as EarningsEvent
const today = '2026-12-21'
const held = [{ symbol: 'A', quantity: 10 }, { symbol: 'A', quantity: 5 }, { symbol: 'B', quantity: 2 }, { symbol: 'SOLD', quantity: 0 }]

describe('#78 upcoming dates', () => {
  it('sorts both types, sums depots and converts to euros', () => {
    const rows = upcomingDates(held, [div('A', '2027-01-10', 2, 'USD'), div('B', today)], [ev('B', '2027-01-05', true)], { USD: 1.25 }, today)
    expect(rows).toEqual([
      { symbol: 'B', date: today, type: 'ex', amount: 2, estimated: false },
      { symbol: 'B', date: '2027-01-05', type: 'earnings', amount: null, estimated: true },
      { symbol: 'A', date: '2027-01-10', type: 'ex', amount: 24, estimated: false },
    ])
  })
  it('limits to 60 days and held stocks', () => {
    expect(upcomingDates(held, [div('A', '2027-02-19'), div('B', '2027-02-20'), div('SOLD', '2027-01-01'), div('X', '2027-01-01')], [ev('A', '2026-12-20')], {}, today).map((r) => r.symbol)).toEqual(['A'])
  })
  it('leaves the amount out when payment or rate are missing', () => {
    const rows = upcomingDates(held, [div('A', today, null), div('B', today, 1, 'CHF')], [], {}, today)
    expect(rows.map((r) => r.amount)).toEqual([null, null])
  })
  it('is empty without data', () => {
    expect(upcomingDates([], [], [], {}, today)).toEqual([])
    expect(upcomingDates(held, [div('A', null)], [ev('A', null)], {}, today)).toEqual([])
  })
})
