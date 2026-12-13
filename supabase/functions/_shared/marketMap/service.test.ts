import { beforeEach, describe, expect, it, vi } from 'vitest'

// The service talks to the database and the provider; both are replaced by small fakes
vi.stubGlobal('Deno', { env: { get: () => undefined } })

type Row = Record<string, unknown>
const state = { snapshot: null as Row | null, profiles: [] as Row[], upserts: [] as Row[], fillCalls: [] as string[][], failing: new Set<string>() }
const changes = vi.fn()

vi.mock('../finnhub.ts', () => ({
  // a fill adds the given symbols with shares
  getProfiles: async (_a: unknown, symbols: string[]) => {
    state.fillCalls.push(symbols)
    for (const symbol of symbols.filter((s) => !state.failing.has(s))) state.profiles.push({ symbol, name: symbol, logo_url: null, shares_out: 1000 })
    return []
  },
}))
vi.mock('../providers/index.ts', () => ({
  provider: () => ({ dayChanges: changes, profile: async () => ({ name: null, logo_url: null, shares_out: 1000 }) }),
}))

const admin = {
  from: (table: string) => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: table === 'market_snapshot' ? state.snapshot : null }) }),
      in: async (_c: string, symbols: string[]) => ({ data: state.profiles.filter((p) => symbols.includes(p.symbol as string)) }),
    }),
    update: () => ({ eq: async () => ({}) }),
    upsert: async (row: Row) => void state.upserts.push(row),
  }),
}

const { getMarketMap } = await import('./service.ts')
const { UNIVERSE } = await import('./universe.ts')
const { SNAPSHOT_TTL_MS } = await import('./hours.ts')

const quotes = (symbols: string[]) => symbols.map((symbol) => ({ symbol, price: 10, prev_close: 9, time: new Date().toISOString() }))

beforeEach(() => {
  state.snapshot = null
  state.profiles = []
  state.upserts = []
  state.fillCalls = []
  state.failing = new Set()
  changes.mockReset()
  changes.mockImplementation(async (symbols: string[]) => quotes(symbols))
})

describe('getMarketMap', () => {
  it('cold start fills at most 40 profiles per rebuild and marks the snapshot partial and short-lived', async () => {
    const map = await getMarketMap(admin as never)
    expect(state.fillCalls).toHaveLength(1)
    expect(state.fillCalls[0]).toHaveLength(40)
    expect(map?.items).toHaveLength(40)
    expect(map?.partial).toBe(true)
    // stored as stale soon, not for 5 minutes: the next request continues the fill
    const stored = state.upserts[0]
    expect(Date.now() - new Date(stored.fetched_at as string).getTime()).toBeGreaterThan(SNAPSHOT_TTL_MS - 60_000)
  })

  it('the next rebuilds finish the fill; the last one is complete (not partial)', async () => {
    let map = null
    for (let i = 0; i < Math.ceil(UNIVERSE.length / 40); i++) {
      state.snapshot = null // as if the snapshot had gone stale
      map = await getMarketMap(admin as never)
    }
    expect(map?.items).toHaveLength(UNIVERSE.length)
    expect(map?.partial).toBeUndefined()
    expect(map?.items.length).toBeGreaterThan(100) // enough for the top 100
  })

  it('profiles that failed to load (rate limit) keep the snapshot partial, so they are retried soon', async () => {
    const few = UNIVERSE.slice(0, 40).map((u) => u.symbol)
    state.profiles = UNIVERSE.slice(40).map((u) => ({ symbol: u.symbol, name: u.symbol, logo_url: null, shares_out: 1000 }))
    state.failing = new Set([few[3], few[7]])
    let map = await getMarketMap(admin as never)
    expect(map?.partial).toBe(true)
    expect(map?.items).toHaveLength(UNIVERSE.length - 2)
    // the retry succeeds: complete, and all 11 sectors are there
    state.failing = new Set()
    state.snapshot = null
    map = await getMarketMap(admin as never)
    expect(map?.partial).toBeUndefined()
    expect(map?.items).toHaveLength(UNIVERSE.length)
  })

  it('a stock the provider has no shares for does not keep the map partial', async () => {
    state.profiles = UNIVERSE.map((u) => ({ symbol: u.symbol, name: u.symbol, logo_url: null, shares_out: u.symbol === 'MMC' ? null : 1000 }))
    const map = await getMarketMap(admin as never)
    expect(map?.partial).toBeUndefined()
    expect(map?.items.map((i) => i.symbol)).not.toContain('MMC')
  })

  it('returns a fresh snapshot without touching any provider', async () => {
    const data = { as_of: new Date().toISOString(), session: 'closed', items: [] }
    state.snapshot = { data, fetched_at: new Date().toISOString() }
    // fresh outside the session if built after the last close; inside it only for 5 minutes: both hold for "now"
    const map = await getMarketMap(admin as never)
    expect(map).toEqual(data)
    expect(changes).not.toHaveBeenCalled()
  })

  it('keeps the old snapshot when the rebuild fails or the provider has no data', async () => {
    const old = { as_of: '2026-12-11T21:00:00.000Z', session: 'closed', items: [] }
    state.snapshot = { data: old, fetched_at: '2026-01-01T00:00:00.000Z' }
    changes.mockRejectedValueOnce(new Error('yahoo down'))
    expect(await getMarketMap(admin as never)).toEqual(old)
    changes.mockResolvedValueOnce([])
    expect(await getMarketMap(admin as never)).toEqual(old)
  })

  it('provider without day changes gives no map instead of an error', async () => {
    changes.mockResolvedValue([])
    expect(await getMarketMap(admin as never)).toBeNull()
  })
})
