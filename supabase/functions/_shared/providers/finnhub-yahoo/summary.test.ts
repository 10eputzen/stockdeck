import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('Deno', { env: { get: () => 'key' } })

let lib: typeof import('./summary.ts')
let provider: typeof import('./fundamentals.ts')
beforeAll(async () => {
  lib = await import('./summary.ts')
  provider = await import('./fundamentals.ts')
})
afterEach(() => vi.unstubAllGlobals())

// Gekürzte Antworten von quoteSummary (Step 0 zu #74)
const raw = (v: number) => ({ raw: v, fmt: String(v) })
const at = (iso: string) => raw(Date.parse(iso) / 1000)
const SAP = {
  price: { currency: 'EUR' },
  summaryDetail: { marketCap: raw(219483488256), trailingPE: raw(27.44), priceToSalesTrailing12Months: raw(5.57), dividendYield: raw(0.0136), beta: raw(0.728) },
  defaultKeyStatistics: { priceToBook: raw(4.76), trailingEps: raw(6.93) },
  financialData: { financialCurrency: 'EUR', grossMargins: raw(0.73583), profitMargins: raw(0.20413), revenueGrowth: raw(0.132), returnOnEquity: raw(0.18178) },
  calendarEvents: { earnings: { earningsDate: [at('2027-01-28T06:00:00Z')], isEarningsDateEstimate: false } },
  quoteType: { timeZoneFullName: 'Europe/Berlin' },
}
const VOD = {
  price: { currency: 'GBp' },
  summaryDetail: { marketCap: raw(29102366720), priceToSalesTrailing12Months: raw(0.68) },
  defaultKeyStatistics: { priceToBook: raw(80.86), trailingEps: raw(-0.22) },
  financialData: { financialCurrency: 'EUR' },
}
const TSCO = { ...VOD, defaultKeyStatistics: { priceToBook: raw(284.6), trailingEps: raw(0.3) }, financialData: { financialCurrency: 'GBP' } }

describe('#74 key figures outside the US', () => {
  it('maps figures, percentages and millions', () => {
    expect(lib.summaryFigures(SAP)).toMatchObject({ market_cap: 219483.4883, pe: 27.44, ps: 5.57, pb: 4.76, eps: 6.93, dividend_yield: 1.36, gross_margin: 73.583, net_margin: 20.413, revenue_growth: 13.2, roe: 18.178, operating_margin: null, eps_growth: null })
  })
  it('leaves out per-share figures when the reporting currency differs', () => {
    expect(lib.summaryFigures(VOD)).toMatchObject({ market_cap: 29102.3667, ps: null, pb: null, eps: null })
  })
  it('counts pence as pounds and corrects the price-to-book ratio', () => {
    expect(lib.summaryFigures(TSCO)).toMatchObject({ pb: 2.846, eps: 0.3 })
  })
  it('copes with an empty answer (ETF)', () => {
    expect(Object.values(lib.summaryFigures({})).every((v) => v == null)).toBe(true)
  })
})

describe('#74 earnings date outside the US', () => {
  const now = new Date('2026-12-21T12:00:00Z')
  const cal = (dates: string[], isEstimate = false, tz = 'Europe/Berlin') => ({ calendarEvents: { earnings: { earningsDate: dates.map(at), isEarningsDateEstimate: isEstimate } }, quoteType: { timeZoneFullName: tz } })

  it('takes a single confirmed date', () => {
    expect(lib.summaryEarnings(SAP, now)).toMatchObject({ next_date: '2027-01-28', estimated: false, hour: null })
  })
  it('marks ranges and estimates', () => {
    expect(lib.summaryEarnings(cal(['2027-02-01T06:00:00Z', '2027-02-05T06:00:00Z']), now)).toMatchObject({ next_date: '2027-02-01', estimated: true })
    expect(lib.summaryEarnings(cal(['2027-02-01T06:00:00Z'], true), now)?.estimated).toBe(true)
  })
  it('ignores past dates and missing dates', () => {
    expect(lib.summaryEarnings(cal(['2026-11-01T06:00:00Z']), now)).toBeNull()
    expect(lib.summaryEarnings({}, now)).toBeNull()
  })
  it('uses the calendar day of the exchange', () => {
    expect(lib.summaryEarnings(cal(['2027-02-03T22:30:00Z'], false, 'Asia/Tokyo'), now)?.next_date).toBe('2027-02-04')
  })
})

describe('#74 throttled summary', () => {
  it('falls back to the 52-week range and lets the earnings request fail', async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'key' } })
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = String(input)
      if (url.includes('/v8/finance/chart/')) return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 190, currency: 'EUR', fiftyTwoWeekHigh: 260, fiftyTwoWeekLow: 150 } }] } }))
      if (new URL(url).hostname === 'fc.yahoo.com') return new Response('', { headers: { 'set-cookie': 'A=1' } })
      return new Response('Too Many Requests', { status: 429 })
    })
    expect(await provider.metrics('SAP.DE')).toMatchObject({ source: 'yahoo-range', week52_high: 260, pe: null })
    await expect(provider.earnings('SAP.DE')).rejects.toThrow('429')
  })
  it('asks nothing for crypto earnings', async () => {
    expect(await provider.earnings('BTC-EUR')).toBeNull()
  })
})
