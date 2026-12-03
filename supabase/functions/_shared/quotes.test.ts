import { beforeEach, describe, expect, it, vi } from 'vitest'

// Anbieter durch einen Zähler ersetzen: so sieht der Test, welche Kurse frisch geholt werden
const fetched: string[] = []
vi.mock('./providers/index.ts', () => ({
  SYMBOL_RE: /^[A-Z0-9.\-:]{1,20}$/,
  provider: () => ({
    quote: async (symbol: string) => {
      fetched.push(symbol)
      return { symbol, price: 2, fetched_at: new Date().toISOString() }
    },
  }),
}))

const { getQuotes } = await import('./finnhub.ts')

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

/** Minimaler Service-Client: liest die gespeicherten Kurse, schreibt nichts weg. */
function fakeAdmin(rows: { symbol: string; price: number; fetched_at: string }[]) {
  return {
    from: () => ({
      select: () => ({ in: async () => ({ data: rows }) }),
      upsert: async () => ({ error: null }),
    }),
  } as never
}

describe('getQuotes', () => {
  beforeEach(() => {
    fetched.length = 0
  })

  const rows = [
    { symbol: 'AAPL', price: 1, fetched_at: ago(10_000) },
    { symbol: 'MSFT', price: 1, fetched_at: ago(5 * 60_000) },
    { symbol: 'SAP.DE', price: 1, fetched_at: ago(24 * 3600_000) },
  ]

  it('start: liefert jeden gespeicherten Kurs sofort und wartet nur auf fehlende', async () => {
    const qs = await getQuotes(fakeAdmin(rows), ['AAPL', 'MSFT', 'SAP.DE', 'NVDA'], { start: true })
    expect(Object.fromEntries(qs.map((q) => [q.symbol, q.price]))).toEqual({ AAPL: 1, MSFT: 1, 'SAP.DE': 1, NVDA: 2 })
    // Veraltete laufen im Hintergrund nach; NVDA (fehlt) wird im Aufruf geholt
    expect(fetched).toContain('NVDA')
  })

  it('swr: ein Tag alter Kurs wird abgewartet', async () => {
    const qs = await getQuotes(fakeAdmin(rows), ['AAPL', 'SAP.DE'], { swr: true })
    expect(Object.fromEntries(qs.map((q) => [q.symbol, q.price]))).toEqual({ AAPL: 1, 'SAP.DE': 2 })
  })

  it('ohne Option: alles älter als 60 s wird frisch geholt', async () => {
    const qs = await getQuotes(fakeAdmin(rows), ['AAPL', 'MSFT'])
    expect(Object.fromEntries(qs.map((q) => [q.symbol, q.price]))).toEqual({ AAPL: 1, MSFT: 2 })
  })
})
