import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('Deno', { env: { get: () => undefined } })

let yahoo: typeof import('./yahoo.ts')
let wkn: typeof import('./wkn.ts')
let search: typeof import('./quotes.ts').search
beforeAll(async () => {
  yahoo = await import('./yahoo.ts')
  wkn = await import('./wkn.ts')
  search = (await import('./quotes.ts')).search
})
afterEach(() => vi.unstubAllGlobals())

const figi = (ticker: string, exchCode: string, name: string) => ({ ticker, exchCode, name })
// Gekürzte OpenFIGI-Antworten für die vier geprüften WKNs
const RHM = [figi('RNMBY', 'US', 'RHEINMETALL'), figi('RNMBY', 'UV', 'RHEINMETALL'), figi('RHM', 'GR', 'RHEINMETALL'), figi('RHM', 'GY', 'RHEINMETALL')]
const APPLE = [figi('AAPL', 'US', 'APPLE INC'), figi('AAPL', 'UW', 'APPLE INC'), figi('APC', 'GY', 'APPLE INC')]
const WORLD = [figi('EUNL', 'GY', 'ISHARES CORE MSCI WORLD')]

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const quote = { chart: { result: [{ meta: { regularMarketPrice: 10, currency: 'EUR' } }] } }

function stub(figiReply: () => Response, yahooHits: object[] = []) {
  const calls: string[] = []
  vi.stubGlobal('Deno', { env: { get: () => undefined } })
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('openfigi')) return figiReply()
    if (url.includes('/v1/finance/search')) return json({ quotes: yahooHits })
    if (url.includes('/v8/finance/chart/')) return json(quote)
    return json({ result: [] })
  })
  return calls
}

describe('#79 WKN search', () => {
  it('recognizes a WKN', () => {
    expect(['703000', 'a0rpwh', ' 865 985 '].map(wkn.wknQuery)).toEqual(['703000', 'A0RPWH', '865985'])
    for (const q of ['GOOGLE', 'SAP.DE', 'BTC-EUR', 'DE0007030009', '70300', '7030000', '']) expect(wkn.wknQuery(q)).toBeNull()
  })

  it('splits an OpenFIGI answer into the US and German listings', () => {
    // nur außerbörslich in den USA: kein US-Treffer
    expect(yahoo.figiListings(RHM).us).toBeNull()
    expect(yahoo.figiListings(RHM).german.map((l) => l.symbol)).toEqual(['RHM.DE', 'RHM.DE'])
    expect(yahoo.figiListings(APPLE).us?.symbol).toBe('AAPL')
    expect(yahoo.figiListings(APPLE).german.map((l) => l.symbol)).toEqual(['APC.DE'])
    expect(yahoo.figiListings(WORLD)).toMatchObject({ us: null, german: [{ symbol: 'EUNL.DE' }] })
    expect(yahoo.figiListings([])).toEqual({ us: null, german: [] })
  })

  it('lists WKN hits first without duplicates and remembers them', async () => {
    const calls = stub(() => json([{ data: APPLE }]), [
      { symbol: 'APC.DE', shortname: 'Apple', exchDisp: 'XETRA', quoteType: 'EQUITY' },
      { symbol: 'APC.F', shortname: 'Apple', exchDisp: 'Frankfurt', quoteType: 'EQUITY' },
    ])
    const hits = await search('865985')
    expect(hits.map((h) => h.symbol)).toEqual(['AAPL', 'APC.DE', 'APC.F'])
    expect(hits[0].name).toBe('APPLE INC · WKN 865985')
    await search('865985')
    expect(calls.filter((u) => u.includes('openfigi'))).toHaveLength(1)
  })

  it.each([
    ['limit reached', () => json({}, 429)],
    ['server error', () => json({}, 500)],
  ])('returns the normal results on %s and asks again next time', async (_, reply) => {
    const calls = stub(reply, [{ symbol: 'ABC1.DE', shortname: 'Abc', quoteType: 'EQUITY' }])
    expect((await search('111111')).map((h) => h.symbol)).toEqual(['ABC1.DE'])
    await search('111111')
    expect(calls.filter((u) => u.includes('openfigi'))).toHaveLength(2)
  })

  it('remembers an unknown WKN', async () => {
    const calls = stub(() => json([{ warning: 'No identifier found.' }]))
    expect(await search('999999')).toEqual([])
    await search('999999')
    expect(calls.filter((u) => u.includes('openfigi'))).toHaveLength(1)
  })
})
