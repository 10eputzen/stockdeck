import { describe, expect, it, vi } from 'vitest'
import { holdings, valuate, type Tx } from '../../supabase/functions/_shared/positions.ts'
import type { Quote } from '../lib/supabase'
import { closesIn, displayCurrency, originCurrency, quoteIn, rebaseFx, rebaseHistory, txsIn, valuateAll } from './currency'
import { buildHistory, type FxHistory } from './history'
import { benchmark } from './benchmark'
import { rowData } from '../watchlist/rowData'
import { DEFAULT_COLUMNS } from '../lib/columns'

vi.mock('../lib/supabase', () => ({ supabase: {} }))

const tx = (t: Partial<Tx>): Tx => ({ portfolio_id: 'a', symbol: 'AAPL', type: 'buy', date: '2026-01-02', quantity: 10, price: 100, currency: 'USD', fees: 0, taxes: 0, ...t })
const quote = (q: Partial<Quote>) => ({ price: 120, change: 2, change_pct: 1.69, prev_close: 118, day_high: 121, day_low: 117, currency: 'USD', ...q }) as Quote
const fx = { USD: 1, GBP: 0.8 }
const series = (usd: [string, number][], gbp: [string, number][] = []): FxHistory => ({
  USD: usd.map(([date, close]) => ({ date, close })),
  ...(gbp.length ? { GBP: gbp.map(([date, close]) => ({ date, close })) } : {}),
})
const run = (txs: Tx[], quotes: Record<string, Quote>, rates: Record<string, number>, hist: FxHistory, total: 'EUR' | 'USD', depots = [{ id: 'a', currency: total as string }]) =>
  valuateAll({ txs, quotes, fx: rates, hist, total, depots })

describe('#92 display currency', () => {
  it('keeps the dollar cost of a dollar purchase although the euro rate moved', () => {
    const v = run([tx({ fx_rate: 1.2 })], { AAPL: quote({}) }, fx, {}, 'USD')
    expect(v.totals).toMatchObject({ cost: 1000, value: 1200, gain: 200, gain_pct: 0.2 })
  })

  it('converts a euro purchase at the rate of its day, today’s rate without one', () => {
    const txs = [tx({ currency: 'EUR' })]
    const rates = { USD: 1.1 }
    expect(run(txs, { AAPL: quote({}) }, rates, series([['2026-01-02', 1.2]]), 'USD').totals.cost).toBeCloseTo(1200)
    expect(run(txs, { AAPL: quote({}) }, rates, {}, 'USD').totals.cost).toBeCloseTo(1100)
  })

  it('handles pounds, pence and exact dollars', () => {
    const hist = series([['2026-01-02', 1.25]], [['2026-01-02', 0.8]])
    const gbp = txsIn([tx({ currency: 'GBP', price: 80 })], 'USD', fx, hist)[0]
    const pence = txsIn([tx({ currency: 'GBX', price: 8000 })], 'USD', fx, hist)[0]
    expect(gbp.price).toBeCloseTo(125)
    expect(pence.price).toBeCloseTo(125)
    expect(txsIn([tx({ price: 0.1, fees: 0.3, fx_rate: 1.234 })], 'USD', fx, hist)[0]).toMatchObject({ price: 0.1, fees: 0.3, fx_rate: null })
  })

  it('leaves euro users with the same references and numbers', () => {
    const txs = [tx({})]
    const rates = { USD: 1.1 }
    const hist = series([['2026-01-02', 1.2]])
    expect(rebaseFx(rates, 'EUR')).toBe(rates)
    expect(rebaseHistory(hist, 'EUR')).toBe(hist)
    expect(txsIn(txs, 'EUR', rates, hist)).toBe(txs)
    expect(closesIn([], 'EUR', rates, hist)).toEqual([])
    const old = valuate(holdings(txs, rates), { AAPL: quote({}) }, rates)
    expect(run(txs, { AAPL: quote({}) }, rates, hist, 'EUR').totals).toEqual(old.totals)
  })

  it.each(['average', 'fifo'] as const)('%s: partial sale, split, transfer, fee and a stock without price', (method) => {
    const txs = [
      tx({ fees: 10 }),
      tx({ type: 'split', date: '2026-01-03', quantity: 2, price: 0 }),
      tx({ type: 'sell', date: '2026-01-04', quantity: 5, price: 60, fees: 1 }),
      tx({ type: 'transfer_out', date: '2026-01-05', quantity: 5, price: 50 }),
      tx({ type: 'fee', date: '2026-01-06', quantity: 0, price: 3 }),
      tx({ symbol: 'NOQUOTE' }),
    ]
    const v = valuateAll({ txs, quotes: { AAPL: quote({ price: 60 }) }, fx, hist: {}, total: 'USD', depots: [], methods: { a: method } })
    const aapl = v.positions.find((p) => p.symbol === 'AAPL')!
    expect(aapl.quantity).toBe(10)
    expect(aapl.cost).toBeCloseTo(505)
    expect(v.totals.value).toBe(600)
    expect(v.positions.find((p) => p.symbol === 'NOQUOTE')!.value).toBeNull()
  })

  it('values the same stock in two portfolios, each in its currency, with shares of the whole', () => {
    const rates = { USD: 1.25 }
    const txs = [tx({}), tx({ portfolio_id: 'b' })]
    const v = run(txs, { AAPL: quote({}) }, rates, {}, 'EUR', [{ id: 'a', currency: 'EUR' }, { id: 'b', currency: 'USD' }])
    expect(v.byDepot.a.totals.value).toBeCloseTo(960)
    expect(v.byDepot.b.totals.value).toBe(1200)
    expect(v.byDepot.a.positions[0].share! + v.byDepot.b.positions[0].share!).toBeCloseTo(1)
  })

  it('falls back to euros without a dollar rate or with an unknown value', () => {
    expect(displayCurrency('USD', {})).toBe('EUR')
    expect(displayCurrency('CHF', fx)).toBe('EUR')
    expect(displayCurrency(null, fx)).toBe('EUR')
    expect(run([tx({ currency: 'EUR' })], {}, {}, {}, 'EUR', [{ id: 'a', currency: 'USD' }]).byDepot.a.currency).toBe('EUR')
  })

  it('history in dollars: constant dollar price gives no gain although the euro rate moves, same for the index', () => {
    const rates = { USD: 1.5 }
    const hist = series([['2026-01-02', 1], ['2026-01-05', 1.25], ['2026-01-06', 1.5]])
    const dates = ['2026-01-02', '2026-01-05', '2026-01-06']
    const closes = { AAPL: dates.map((date) => ({ date, close: 100 })) }
    const points = buildHistory(txsIn([tx({})], 'USD', rates, hist), closes, rebaseFx(rates, 'USD'), () => 'USD', dates, { AAPL: { price: 100, currency: 'USD' } }, {}, undefined, rebaseHistory(hist, 'USD'))
    expect(points.map((p) => p.value)).toEqual([1000, 1000, 1000])
    expect(points[2].value).toBe(run([tx({})], { AAPL: quote({ price: 100 }) }, rates, hist, 'USD').totals.value)
    expect(points[2].value - points[0].value - (points[2].netIn - points[0].netIn)).toBe(0)
    // Index in Euro, der in Dollar gleich bleibt
    const index = closesIn([{ date: '2026-01-02', close: 100 }, { date: '2026-01-05', close: 80 }, { date: '2026-01-06', close: 100 / 1.5 }], 'USD', rates, hist)
    const b = benchmark(points, index)
    expect(b.ok && b.gain).toBeCloseTo(0)
  })

  it('converts all price fields of a quote and keeps percentages', () => {
    const q = quote({ ext_price: 122, close_price: 119, ext_change_pct: 1 })
    const e = quoteIn(q, 'EUR', { USD: 2 })
    expect(e).toMatchObject({ price: 60, change: 1, prev_close: 59, day_high: 60.5, day_low: 58.5, ext_price: 61, close_price: 59.5, change_pct: 1.69, ext_change_pct: 1, currency: 'EUR' })
    expect(q.price).toBe(120)
    expect(quoteIn(q, 'USD', fx)).toBe(q)
    expect(quoteIn(q, null, fx)).toBe(q)
    expect(quoteIn(q, 'EUR', null)).toBe(q)
    expect(quoteIn(q, 'EUR', {})).toBe(q)
  })

  it('a row waiting for exchange rates stays a placeholder instead of showing the original price', () => {
    const d = { quotes: { AAPL: quote({}) }, profiles: {}, events: {}, signals: {} }
    expect(rowData('AAPL', 'Apple', DEFAULT_COLUMNS, d, undefined).q).toBeUndefined()
  })

  it('picks the currency of the stock page by its origin', () => {
    const pf = {
      portfolios: [{ id: 'a', currency: 'EUR' }, { id: 'b', currency: 'USD' }, { id: 'c', currency: 'EUR', archived: true }],
      txs: [tx({ quantity: 1 }), tx({ portfolio_id: 'b', quantity: 5 }), tx({ portfolio_id: 'c', quantity: 50 })],
    }
    expect(originCurrency('EUR', 'AAPL', pf, 'USD')).toBe('EUR')
    expect(originCurrency(null, 'AAPL', pf, 'USD')).toBeNull()
    expect(originCurrency(undefined, 'AAPL', pf, 'EUR')).toBe('USD')
    expect(originCurrency(undefined, 'MSFT', pf, 'USD')).toBe('USD')
    expect(originCurrency(undefined, 'MSFT', null, undefined)).toBeNull()
  })
})
