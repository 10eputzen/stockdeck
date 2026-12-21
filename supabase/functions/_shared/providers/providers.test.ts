import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { selectProvider } from './select.ts'
import type { MarketProvider } from './types.ts'

// Die Anbieter-Module laufen unter Deno; für die Tests reicht ein kleiner Ersatz
vi.stubGlobal('Deno', { env: { get: () => undefined } })

let PROVIDERS: Record<string, MarketProvider>
beforeAll(async () => {
  PROVIDERS = (await import('./index.ts')).PROVIDERS
})
afterEach(() => vi.unstubAllGlobals())

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

function stubFetch(routes: [RegExp, unknown][]) {
  const calls: string[] = []
  vi.stubGlobal('Deno', { env: { get: () => undefined } })
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input)
    calls.push(url)
    const hit = routes.find(([re]) => re.test(url))
    return hit ? json(hit[1]) : new Response('not found', { status: 404 })
  })
  return calls
}

describe('selectProvider', () => {
  const a = { id: 'default' } as MarketProvider
  const b = { id: 'other' } as MarketProvider
  it('uses the default without a name', () => {
    expect(selectProvider(undefined, { default: a, other: b })).toBe(a)
    expect(selectProvider('  ', { default: a, other: b })).toBe(a)
  })
  it('picks the named provider', () => {
    expect(selectProvider('other', { default: a, other: b })).toBe(b)
  })
  it('fails loudly on an unknown name', () => {
    expect(() => selectProvider('nope', { default: a })).toThrow(/MARKET_PROVIDER "nope" unknown, available: default/)
  })
})

describe('default provider (Finnhub + Yahoo)', () => {
  it('implements every method of the interface', () => {
    const p = PROVIDERS.default
    expect(p.id).toBe('default')
    for (const m of ['quote', 'search', 'chart', 'news', 'profile', 'earnings', 'metrics', 'dividends', 'signals', 'isins', 'dayChanges'] as const) {
      expect(typeof p[m]).toBe('function')
    }
  })

  it('maps a Finnhub quote for US stocks', async () => {
    stubFetch([
      [/finnhub\.io\/api\/v1\/quote\?symbol=AAPL/, { c: 200, d: 2, dp: 1.01, pc: 198, h: 201, l: 197, t: 1764000000 }],
      [/query1\.finance\.yahoo\.com/, { chart: { result: [] } }],
    ])
    const q = await PROVIDERS.default.quote('AAPL')
    expect(q).toMatchObject({ symbol: 'AAPL', price: 200, change: 2, change_pct: 1.01, prev_close: 198, currency: 'USD', ext_session: null })
    expect(q?.quote_time).toBe(new Date(1764000000 * 1000).toISOString())
  })

  it("uses Yahoo's previous close when Finnhub's is stale (new listing showed the gain since IPO as today's move)", async () => {
    stubFetch([
      [/finnhub\.io\/api\/v1\/quote\?symbol=ANT/, { c: 117.95, d: 34.95, dp: 42.1084, pc: 83, h: 120, l: 113, t: 1764000000 }],
      [/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/ANT/, { chart: { result: [{ meta: { regularMarketPrice: 118.5, chartPreviousClose: 126 } }] } }],
    ])
    const q = await PROVIDERS.default.quote('ANT')
    expect(q).toMatchObject({ price: 117.95, prev_close: 126, change: -8.05, change_pct: -6.39 })
  })

  it("keeps Finnhub's previous close when Yahoo shows another session or agrees", async () => {
    const { previousClose } = await import('./finnhub-yahoo/quotes.ts')
    // Yahoo-Kurs weicht ab (andere Sitzung): Finnhub bleibt
    expect(previousClose(100, 90, { y_price: 110, y_prev: 105 })).toBe(90)
    // Abweichung unter 2 %: Finnhub bleibt
    expect(previousClose(100, 98, { y_price: 100.2, y_prev: 98.5 })).toBe(98)
    // Ohne Yahoo-Daten: Finnhub bleibt
    expect(previousClose(100, 98, { y_price: null, y_prev: null })).toBe(98)
  })

  it('returns null for symbols Finnhub does not know', async () => {
    stubFetch([[/finnhub\.io\/api\/v1\/quote/, { c: 0, pc: 0 }], [/yahoo/, {}]])
    expect(await PROVIDERS.default.quote('ZZZZ')).toBeNull()
  })

  it('quotes other exchanges via Yahoo and converts pence to pounds', async () => {
    const calls = stubFetch([
      [/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/VOD\.L/, {
        chart: { result: [{ meta: { regularMarketPrice: 7000, chartPreviousClose: 6900, currency: 'GBp', regularMarketDayHigh: 7100, regularMarketDayLow: 6950 } }] },
      }],
    ])
    const q = await PROVIDERS.default.quote('VOD.L')
    expect(q).toMatchObject({ symbol: 'VOD.L', price: 70, prev_close: 69, currency: 'GBP', day_high: 71 })
    expect(calls.some((u) => u.includes('finnhub'))).toBe(false)
  })

  it('converts chart prices in pence to pounds, like the quote (#80)', async () => {
    const quote = { open: [120], high: [126], low: [119], close: [125], volume: [1000] }
    const body = (currency: string) => ({
      chart: { result: [{ meta: { currency, gmtoffset: 0, chartPreviousClose: 118 }, timestamp: [1764000000], indicators: { quote: [quote] } }] },
    })
    stubFetch([[/chart\/VOD\.L/, body('GBp')], [/chart\/SAP\.DE/, body('EUR')]])
    expect(await PROVIDERS.default.chart('VOD.L', '1y')).toMatchObject({
      currency: 'GBP', prev_close: 1.18, bars: [{ o: 1.2, h: 1.26, l: 1.19, c: 1.25, v: 1000 }],
    })
    expect(await PROVIDERS.default.chart('SAP.DE', '1y')).toMatchObject({ currency: 'EUR', prev_close: 118, bars: [{ c: 125 }] })
  })

  it('reads price and previous close of many symbols for the market map, skipping unknown ones', async () => {
    stubFetch([
      [/chart\/AAPL\?/, { chart: { result: [{ meta: { regularMarketPrice: 200, chartPreviousClose: 198, regularMarketTime: 1764000000 } }] } }],
      [/chart\/BRK-B\?/, { chart: { result: [{ meta: { regularMarketPrice: 500, chartPreviousClose: 490, regularMarketTime: 1764000100 } }] } }],
    ])
    expect(await PROVIDERS.default.dayChanges(['AAPL', 'BRK.B', 'ZZZZ'])).toEqual([
      { symbol: 'AAPL', price: 200, prev_close: 198, time: new Date(1764000000 * 1000).toISOString() },
      { symbol: 'BRK.B', price: 500, prev_close: 490, time: new Date(1764000100 * 1000).toISOString() },
    ])
  })

  it('reads shares outstanding (millions) from the Finnhub profile', async () => {
    stubFetch([[/stock\/profile2\?symbol=AAPL/, { name: 'Apple Inc', logo: 'https://x/a.png', shareOutstanding: 14776.35 }]])
    expect(await PROVIDERS.default.profile('AAPL')).toEqual({ name: 'Apple Inc', logo_url: 'https://x/a.png', shares_out: 14776350000 })
  })

  it('has no earnings dates for crypto and asks nobody', async () => {
    const calls = stubFetch([])
    expect(await PROVIDERS.default.earnings('BTC-EUR')).toBeNull()
    expect(calls).toEqual([])
  })

  it('reads the next earnings date from Finnhub', async () => {
    stubFetch([[/calendar\/earnings/, { earningsCalendar: [{ date: '2027-02-01', hour: 'amc', quarter: 4, year: 2026, epsEstimate: 1.5 }] }]])
    expect(await PROVIDERS.default.earnings('AAPL')).toEqual({
      next_date: '2027-02-01', hour: 'amc', quarter: 4, fiscal_year: 2026, eps_estimate: 1.5, revenue_estimate: null, estimated: false,
    })
  })
})

describe('functions outside providers/', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) return p.endsWith('providers') ? [] : files(p)
      return p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : []
    })

  it('talk to market data only through the provider', () => {
    const direct = files(root).filter((f) => /finnhub\.io|finance\.yahoo\.com|FINNHUB_API_KEY|openfigi/i.test(readFileSync(f, 'utf8')))
    expect(direct).toEqual([])
  })
})
