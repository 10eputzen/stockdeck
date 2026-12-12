import { describe, expect, it } from 'vitest'
import type { Tx } from '../_shared/positions.ts'
import { buildTaxReport, TAX_REPORT_TOOL } from './taxReport.ts'

const base = { currency: 'EUR', fees: 0, taxes: 0, name: 'Abc', isin: 'US0000000001' }
const txs: Tx[] = [
  { ...base, portfolio_id: 'p1', symbol: 'AAA', type: 'buy', date: '2025-03-01', quantity: 10, price: 10 },
  { ...base, portfolio_id: 'p1', symbol: 'AAA', type: 'buy', date: '2025-04-01', quantity: 10, price: 20 },
  { ...base, portfolio_id: 'p1', symbol: 'AAA', type: 'sell', date: '2026-02-01', quantity: 10, price: 15, fees: 1, taxes: 2 },
  { ...base, portfolio_id: 'p2', symbol: 'BBB', type: 'buy', date: '2026-01-01', quantity: 1, price: 100, currency: 'USD' },
  { ...base, portfolio_id: 'p2', symbol: 'BBB', type: 'sell', date: '2026-03-01', quantity: 1, price: 100, currency: 'USD' },
  { ...base, portfolio_id: 'p2', symbol: 'BBB', type: 'dividend', date: '2026-01-05', quantity: 0, price: 4, currency: 'USD' },
]
const names = new Map([
  ['p1', 'Depot One'],
  ['p2', 'Depot Two'],
])
const series = { '2026-01-01': { USD: 1 }, '2026-02-15': { USD: 2 } }

describe('tax_report', () => {
  it('is announced as a read-only tool with a required year', () => {
    expect(TAX_REPORT_TOOL.name).toBe('tax_report')
    expect(TAX_REPORT_TOOL.annotations.readOnlyHint).toBe(true)
    expect(TAX_REPORT_TOOL.inputSchema.required).toEqual(['year'])
  })

  it('sums FIFO gains per portfolio and asset class for the year', () => {
    const r = buildTaxReport(txs, names, series, {}, {}, { year: 2026 })
    expect(r.method).toBe('FIFO')
    const one = r.portfolios.find((p) => p.portfolio === 'Depot One')!
    // FIFO: oldest lot at 10 → 150 − 1 − 100
    expect(one.classes.stock).toMatchObject({ gains: 49, net: 49, sales: 1, taxes_withheld: 2 })
    const two = r.portfolios.find((p) => p.portfolio === 'Depot Two')!
    // bought for 100 EUR (rate 1), sold for 50 EUR (rate 2)
    expect(two.classes.stock).toMatchObject({ losses: -50 })
    expect(two.dividends).toMatchObject({ gross: 4, count: 1 })
    expect(r).not.toHaveProperty('sales')
  })

  it('filters one portfolio, honours own asset classes and lists sales on request', () => {
    const r = buildTaxReport(txs, names, series, {}, { BBB: 'derivative' }, { year: 2026, portfolioId: 'p2', detail: 'sales' })
    expect(r.portfolios).toHaveLength(1)
    expect(r.portfolios[0].classes.derivative).toBeTruthy()
    expect(r.sales).toHaveLength(1)
    expect(r.sales![0]).toMatchObject({ symbol: 'BBB', asset_class: 'derivative', proceeds: 50, cost: 100, gain: -50 })
    expect(r.dividends).toHaveLength(1)
  })
})
