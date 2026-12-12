import { describe, expect, it } from 'vitest'
import { guessClass, overOneYear, rateLookup, realize, taxYears, type TaxContext } from '../../supabase/functions/_shared/fifo.ts'
import { activity, type Tx } from '../../supabase/functions/_shared/positions.ts'

let n = 0
const tx = (o: Partial<Tx> & Pick<Tx, 'type' | 'date'>): Tx => ({
  id: `t${n}`,
  portfolio_id: 'p1',
  symbol: 'ABC',
  name: 'Abc Corp',
  isin: 'US0000000001',
  quantity: 0,
  price: 0,
  currency: 'EUR',
  fees: 0,
  taxes: 0,
  created_at: String(1000 + n++),
  ...o,
})
const ctx: TaxContext = { rateAt: rateLookup({ '2025-01-02': { USD: 1 }, '2026-01-02': { USD: 2 } }), fallback: { USD: 4 } }

describe('realize (FIFO)', () => {
  it('consumes the oldest lots first and splits a partial lot pro rata', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2025-01-10', quantity: 10, price: 10 }),
        tx({ type: 'buy', date: '2025-06-10', quantity: 10, price: 20 }),
        tx({ type: 'sell', date: '2026-02-01', quantity: 15, price: 30 }),
      ],
      ctx,
    )
    const [s] = r.sales
    expect(s.cost_eur).toBeCloseTo(100 + 100)
    expect(s.gain_eur).toBeCloseTo(450 - 200)
    expect(s.lots.map((l) => l.quantity)).toEqual([10, 5])
    expect(s.held_days_max).toBe(387)
  })

  it('#49: differs from average cost where lots have different prices', () => {
    const txs = [
      tx({ type: 'buy', date: '2025-01-10', quantity: 10, price: 10 }),
      tx({ type: 'buy', date: '2025-06-10', quantity: 10, price: 20 }),
      tx({ type: 'sell', date: '2026-02-01', quantity: 10, price: 30 }),
    ]
    expect(realize(txs, ctx).sales[0].gain_eur).toBeCloseTo(200)
    expect(activity(txs, {}).events[0].realized).toBeCloseTo(150)
  })

  it('adds buy fees to the cost, subtracts sell fees from the proceeds and does not subtract withheld taxes', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2026-01-10', quantity: 10, price: 10, fees: 1 }),
        tx({ type: 'sell', date: '2026-02-01', quantity: 10, price: 20, fees: 1, taxes: 25 }),
      ],
      ctx,
    )
    const [s] = r.sales
    expect(s.cost_eur).toBeCloseTo(101)
    expect(s.proceeds_eur).toBeCloseTo(199)
    expect(s.gain_eur).toBeCloseTo(98)
    expect(s.taxes_withheld_eur).toBeCloseTo(25)
    expect(s.fees_eur).toBeCloseTo(1)
  })

  it('applies a split to the open lots without changing their cost', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2026-01-10', quantity: 10, price: 100 }),
        tx({ type: 'split', date: '2026-02-01', quantity: 4 }),
        tx({ type: 'sell', date: '2026-03-01', quantity: 40, price: 30 }),
      ],
      ctx,
    )
    expect(r.sales[0].cost_eur).toBeCloseTo(1000)
    expect(r.sales[0].gain_eur).toBeCloseTo(200)
    expect(r.sales[0].flags).toEqual([])
  })

  it('converts each leg at the rate of its own trade date and prefers a stored rate', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2025-03-01', quantity: 10, price: 10, currency: 'USD' }),
        tx({ type: 'sell', date: '2026-03-01', quantity: 5, price: 10, currency: 'USD' }),
        tx({ type: 'sell', date: '2026-03-02', quantity: 5, price: 10, currency: 'USD', fx_rate: 5 }),
      ],
      ctx,
    )
    // buy at 1 USD/EUR: 100 EUR; first sale at 2 → 25 EUR for half the lot costing 50
    expect(r.sales[0].gain_eur).toBeCloseTo(25 - 50)
    expect(r.sales[1].gain_eur).toBeCloseTo(10 - 50)
  })

  it('flags a missing rate and falls back to the current rate', () => {
    const none: TaxContext = { rateAt: () => undefined, fallback: { USD: 4 } }
    const r = realize([tx({ type: 'buy', date: '2026-01-10', quantity: 1, price: 8, currency: 'USD' }), tx({ type: 'sell', date: '2026-02-01', quantity: 1, price: 8, currency: 'USD' })], none)
    expect(r.sales[0].flags).toContain('missing_fx')
    expect(r.sales[0].gain_eur).toBeCloseTo(0)
  })

  it('moves lots with their date and cost between portfolios, also when the inflow is booked first', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2024-05-01', quantity: 10, price: 10, portfolio_id: 'a' }),
        tx({ type: 'transfer_in', date: '2026-01-05', quantity: 10, price: 50, portfolio_id: 'b' }),
        tx({ type: 'transfer_out', date: '2026-01-05', quantity: 10, price: 50, portfolio_id: 'a' }),
        tx({ type: 'sell', date: '2026-02-01', quantity: 10, price: 60, portfolio_id: 'b' }),
      ],
      ctx,
    )
    expect(r.sales).toHaveLength(1)
    expect(r.sales[0].portfolio_id).toBe('b')
    expect(r.sales[0].cost_eur).toBeCloseTo(100)
    expect(r.sales[0].lots[0].date).toBe('2024-05-01')
    expect(r.sales[0].flags).toEqual([])
  })

  it('moves lots at the outbound booking, so an earlier sale in the source uses them first', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2025-01-01', quantity: 5, price: 100, portfolio_id: 'a' }),
        tx({ type: 'buy', date: '2025-02-01', quantity: 5, price: 200, portfolio_id: 'a' }),
        tx({ type: 'transfer_in', date: '2026-01-05', quantity: 5, price: 300, portfolio_id: 'b' }),
        tx({ type: 'sell', date: '2026-01-05', quantity: 5, price: 300, portfolio_id: 'a' }),
        tx({ type: 'transfer_out', date: '2026-01-05', quantity: 5, price: 300, portfolio_id: 'a' }),
      ],
      ctx,
    )
    expect(r.sales[0].cost_eur).toBeCloseTo(500)
  })

  it('carries cost and date through a reverse split with a new ISIN in the same portfolio', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2023-01-01', quantity: 200, price: 10, symbol: 'OLD' }),
        tx({ type: 'transfer_out', date: '2025-01-15', quantity: 200, price: 0, symbol: 'OLD' }),
        tx({ type: 'transfer_in', date: '2025-01-15', quantity: 200 / 6, price: 60, symbol: 'NEW' }),
        tx({ type: 'sell', date: '2025-12-12', quantity: 200 / 6, price: 6, symbol: 'NEW' }),
      ],
      ctx,
    )
    expect(r.sales[0].cost_eur).toBeCloseTo(2000)
    expect(r.sales[0].lots[0].date).toBe('2023-01-01')
    expect(r.sales[0].flags).toEqual([])
  })

  it('ignores a rounding remainder of an imported sale', () => {
    const r = realize([tx({ type: 'buy', date: '2025-08-05', quantity: 154.90153, price: 45 }), tx({ type: 'sell', date: '2025-10-17', quantity: 154.9153, price: 46 })], ctx)
    expect(r.sales[0].flags).toEqual([])
  })

  it('flags a derivative sale without an opening lot as unsupported short', () => {
    const r = realize([tx({ type: 'sell', date: '2026-02-01', quantity: 1, price: 10, name: 'Demo CFD' })], ctx)
    expect(r.sales[0].asset_class).toBe('derivative')
    expect(r.sales[0].flags).toContain('unsupported_short')
  })

  it('uses the price of an unmatched inflow as cost and flags it', () => {
    const r = realize([tx({ type: 'transfer_in', date: '2025-01-05', quantity: 2, price: 50 }), tx({ type: 'sell', date: '2026-02-01', quantity: 2, price: 60 })], ctx)
    expect(r.sales[0].cost_eur).toBeCloseTo(100)
    expect(r.sales[0].flags).toContain('transfer_cost')
  })

  it('counts an uncovered sale with cost 0 and flags it', () => {
    const r = realize([tx({ type: 'buy', date: '2026-01-10', quantity: 2, price: 10 }), tx({ type: 'sell', date: '2026-02-01', quantity: 5, price: 10 })], ctx)
    expect(r.sales[0].flags).toContain('missing_buys')
    expect(r.sales[0].cost_eur).toBeCloseTo(20)
    expect(r.sales[0].gain_eur).toBeCloseTo(30)
  })

  it('treats crypto lots held more than one year as tax-free and splits mixed lots', () => {
    const c = { symbol: 'BTC-EUR', name: 'Bitcoin EUR' }
    const r = realize(
      [
        tx({ ...c, type: 'buy', date: '2024-03-01', quantity: 1, price: 100 }),
        tx({ ...c, type: 'buy', date: '2025-09-01', quantity: 1, price: 200 }),
        tx({ ...c, type: 'sell', date: '2026-03-02', quantity: 2, price: 300 }),
      ],
      ctx,
    )
    const [s] = r.sales
    expect(s.asset_class).toBe('crypto')
    expect(s.gain_tax_free_eur).toBeCloseTo(200)
    expect(s.gain_eur).toBeCloseTo(100)
  })

  it('books a buy and a sale on the same day in the right order', () => {
    const r = realize([tx({ type: 'sell', date: '2026-02-01', quantity: 1, price: 12, created_at: '1' }), tx({ type: 'buy', date: '2026-02-01', quantity: 1, price: 10, created_at: '2' })], ctx)
    expect(r.sales[0].gain_eur).toBeCloseTo(2)
    expect(r.sales[0].flags).toEqual([])
  })

  it('lists dividends gross, with withheld tax, and standalone fees', () => {
    const r = realize([tx({ type: 'dividend', date: '2026-04-01', price: 10, taxes: 2 }), tx({ type: 'fee', date: '2026-05-01', price: 3 })], ctx)
    expect(r.dividends[0]).toMatchObject({ gross_eur: 10, taxes_eur: 2, net_eur: 8 })
    expect(r.fees[0].amount_eur).toBeCloseTo(3)
  })
})

describe('taxYears', () => {
  it('sums per year, portfolio and asset class; a sale on 31 Dec counts in that year', () => {
    const r = realize(
      [
        tx({ type: 'buy', date: '2025-01-10', quantity: 10, price: 10 }),
        tx({ type: 'sell', date: '2025-12-31', quantity: 5, price: 20 }),
        tx({ type: 'sell', date: '2026-01-02', quantity: 5, price: 6, taxes: 1 }),
        tx({ type: 'dividend', date: '2026-04-01', price: 10, taxes: 2 }),
        tx({ type: 'buy', date: '2025-01-10', quantity: 1, price: 100, symbol: 'ETF1', name: 'World UCITS ETF' }),
        tx({ type: 'sell', date: '2026-02-10', quantity: 1, price: 150, symbol: 'ETF1', name: 'World UCITS ETF' }),
      ],
      ctx,
    )
    const [y2026, y2025] = taxYears(r)
    expect(y2025.year).toBe(2025)
    expect(y2025.classes.stock).toMatchObject({ gains: 50, sales: 1 })
    expect(y2026.classes.stock).toMatchObject({ losses: -20, net: -20, taxes_withheld: 1 })
    expect(y2026.classes.fund).toMatchObject({ gains: 50 })
    expect(y2026.dividends).toMatchObject({ gross: 10, taxes: 2, net: 8, count: 1 })
    expect(y2026.taxes_withheld).toBeCloseTo(3)
    expect(taxYears(r, 2025)).toHaveLength(1)
  })
})

describe('helpers', () => {
  it('guesses asset classes', () => {
    expect(guessClass('BTC-EUR', null, 'Bitcoin').cls).toBe('crypto')
    expect(guessClass('VWCE.DE', 'IE00BK5BQT80', 'Vanguard FTSE All-World UCITS ETF').cls).toBe('fund')
    expect(guessClass('TSLA', 'US88160R1014', 'Tesla').cls).toBe('stock')
    expect(guessClass('XYZ', null, 'Xyz')).toEqual({ cls: 'stock', guessed: true })
    expect(guessClass('SDCB', 'IE0000000009', 'iShares Short Duration Corp Bond UCITS ETF').cls).toBe('fund')
    expect(guessClass('TURB', 'DE0000000009', 'Turbo Long Demo').cls).toBe('derivative')
  })
  it('applies the one-year rule strictly, also for a purchase on 29 February', () => {
    expect(overOneYear('2025-03-01', '2026-03-01')).toBe(false)
    expect(overOneYear('2025-03-01', '2026-03-02')).toBe(true)
    expect(overOneYear('2024-02-29', '2025-02-28')).toBe(false)
    expect(overOneYear('2024-02-29', '2025-03-01')).toBe(true)
  })
  it('looks up the last published rate on or before a date', () => {
    const r = rateLookup({ '2026-01-02': { USD: 1.1 }, '2026-01-05': { USD: 1.2 } })
    expect(r('USD', '2026-01-04')).toBe(1.1)
    expect(r('USD', '2026-01-05')).toBe(1.2)
    expect(r('USD', '2025-12-31')).toBeUndefined()
  })
})

describe('tax CSV', async () => {
  const { salesCsv, dividendsCsv, csvNum } = await import('./taxExport')
  const labels = { sales: ['a', 'b'], dividends: ['c'], classes: { stock: 'Aktien' }, flags: { missing_buys: 'Käufe fehlen' } }
  it('writes German numbers without thousands separators and quotes semicolons', () => {
    expect(csvNum(1234.5, true)).toBe('1234,50')
    expect(csvNum(-0.456, false)).toBe('-0.46')
    const r = realize([tx({ type: 'buy', date: '2026-01-10', quantity: 2, price: 10, name: 'A; B' }), tx({ type: 'sell', date: '2026-02-01', quantity: 3, price: 1000, name: 'A; B' })], ctx)
    const lines = salesCsv(r.sales, () => 'Depot', labels, true).trim().split('\r\n')
    expect(lines[0]).toBe('a;b')
    expect(lines[1]).toBe('2026-02-01;Depot;Aktien;"A; B";US0000000001;ABC;3;3000,00;20,00;2980,00;;0,00;2026-01-10:2:20.00|2026-02-01:1:0.00;Käufe fehlen')
    const evil = realize([tx({ type: 'buy', date: '2026-01-10', quantity: 1, price: 1, name: '=HYPERLINK(1)' }), tx({ type: 'sell', date: '2026-02-01', quantity: 1, price: 1, name: '=HYPERLINK(1)' })], ctx)
    expect(salesCsv(evil.sales, () => '+Depot', labels, true).split('\r\n')[1]).toMatch(/^2026-02-01;'\+Depot;Aktien;'=HYPERLINK\(1\);/)
    const d = realize([tx({ type: 'dividend', date: '2026-04-01', price: 10, taxes: 2 })], ctx)
    expect(dividendsCsv(d.dividends, () => 'Depot', labels, false).split('\r\n')[1]).toBe('2026-04-01;Depot;Aktien;Abc Corp;US0000000001;10.00;2.00;8.00;')
  })
})
