import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chart, Range } from './providers/index.ts'

vi.mock('./providers/index.ts', () => ({ SYMBOL_RE: /^[A-Z0-9.\-:]{1,20}$/ }))
const { extend, getCloseHistory, MAX_HISTORY_SYMBOLS, trim } = await import('./closeHistory.ts')

const DAY = 86400
const today = Math.floor(Date.now() / 1000 / DAY) * DAY
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)
const daysAgo = (n: number) => iso(today - n * DAY)

let calls: string[] = []
let fail: (symbol: string, range: Range, before?: number) => boolean = () => false
let splits: { t: number; factor: number }[] = []
let price = (_daysAgo: number) => 100

/** Anbieter mit Tageskerzen für 1y (auch der Block davor) und Wochenkerzen für 5y/max. */
const load = async (symbol: string, range: Range, before?: number): Promise<Chart> => {
  calls.push(`${symbol}|${range}${before ? '|before' : ''}`)
  if (fail(symbol, range, before)) throw new Error('down')
  const step = range === '1y' ? 1 : 7
  const [from, to] = before ? [1090, 361] : range === '1y' ? [365, 0] : [2000, 0]
  const bars = []
  for (let n = from; n >= to; n -= step) bars.push({ t: today - n * DAY, o: 1, h: 1, l: 1, c: price(n), v: 0 })
  return { symbol, range, interval: '1d', gmtoffset: 0, prev_close: null, more: false, bars, currency: 'USD', splits }
}

type Row = { symbol: string; first: string; day: string; data: { d: string[]; c: number[] } }
function fakeAdmin(rows: Row[], error: unknown = null) {
  const saved: Row[] = []
  const admin = {
    from: () => ({
      select: () => ({ in: async (_: string, s: string[]) => ({ data: error ? null : rows.filter((r) => s.includes(r.symbol)), error }) }),
      upsert: async (r: Row[]) => (saved.push(...r), { error }),
    }),
  } as never
  return { admin, saved }
}

beforeEach(() => {
  calls = []
  fail = () => false
  splits = []
  price = () => 100
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('getCloseHistory', () => {
  const from = daysAgo(1500)
  const first = async () => {
    const db = fakeAdmin([])
    await getCloseHistory(db.admin, ['AAA'], from, load)
    return db.saved[0]
  }

  it('lädt beim ersten Mal alle Zeiträume und merkt sie', async () => {
    const { admin, saved } = fakeAdmin([])
    const out = await getCloseHistory(admin, ['AAA', 'aaa', 'kaputt!'], from, load)
    expect(Object.keys(out)).toEqual(['AAA'])
    expect(calls.sort()).toEqual(['AAA|1y', 'AAA|1y|before', 'AAA|5y'])
    expect(saved).toHaveLength(1)
    expect(out.AAA.d[0] <= from).toBe(true)
    expect(out.AAA.d.at(-1)).toBe(iso(today))
  })
  it('fragt am selben Tag den Anbieter nicht noch einmal', async () => {
    const row = await first()
    calls = []
    const { admin, saved } = fakeAdmin([row])
    expect((await getCloseHistory(admin, ['AAA'], from, load)).AAA.d).toEqual(row.data.d)
    expect(calls).toEqual([])
    expect(saved).toEqual([])
  })
  it('holt am nächsten Tag nur das letzte Jahr', async () => {
    const row = { ...(await first()), day: daysAgo(1) }
    calls = []
    const { admin, saved } = fakeAdmin([row])
    const out = await getCloseHistory(admin, ['AAA'], from, load)
    expect(calls).toEqual(['AAA|1y'])
    expect(saved[0].day).toBe(iso(today))
    expect(out.AAA.d).toEqual(row.data.d)
  })
  it('lädt nach einem Split alles neu', async () => {
    const row = { ...(await first()), day: daysAgo(1) }
    calls = []
    splits = [{ t: today, factor: 2 }]
    price = () => 50
    const out = await getCloseHistory(fakeAdmin([row]).admin, ['AAA'], from, load)
    expect(calls).toHaveLength(4)
    expect(new Set(out.AAA.c)).toEqual(new Set([50]))
  })
  it('merkt lückenhafte Reihen nicht und kennzeichnet sie', async () => {
    fail = (_s, range) => range === '5y'
    const { admin, saved } = fakeAdmin([])
    const out = await getCloseHistory(admin, ['AAA'], from, load)
    expect(out.AAA.partial).toBe(true)
    expect(saved).toEqual([])
  })
  it('zeigt bei gestörtem Anbieter den letzten Stand; ganz ohne Kurse fehlt der Wert', async () => {
    const row = { ...(await first()), day: daysAgo(1) }
    fail = () => true
    const { admin, saved } = fakeAdmin([row])
    const out = await getCloseHistory(admin, ['AAA', 'BBB'], from, load)
    expect(Object.keys(out)).toEqual(['AAA'])
    expect(out.AAA).toMatchObject({ d: row.data.d, partial: true })
    expect(saved).toEqual([])
  })
  it('läuft ohne die Tabelle weiter und begrenzt die Zahl der Werte', async () => {
    const { admin } = fakeAdmin([], { message: 'relation does not exist' })
    const many = Array.from({ length: MAX_HISTORY_SYMBOLS + 5 }, (_, i) => `S${i}`)
    expect(Object.keys(await getCloseHistory(admin, many, from, load))).toHaveLength(MAX_HISTORY_SYMBOLS)
  })
  it('lädt neu, wenn die gemerkte Reihe später beginnt als verlangt', async () => {
    const row = { ...(await first()), first: daysAgo(100) }
    calls = []
    await getCloseHistory(fakeAdmin([row]).admin, ['AAA'], from, load)
    expect(calls).toHaveLength(3)
  })
})

describe('extend', () => {
  it('passt nicht, wenn alte Kurse rückwirkend anders sind, eine Lücke bleibt oder nichts da ist', async () => {
    const year = await load('AAA', '1y')
    const old = (from: number, to: number, c: number) => {
      const d = Array.from({ length: from - to + 1 }, (_, i) => daysAgo(from - i))
      return { d, c: d.map(() => c), cur: 'USD', sp: [] }
    }
    expect(extend(old(500, 1, 100), year)?.d).toHaveLength(501)
    expect(extend(old(500, 1, 90), year)).toBeNull()
    expect(extend(old(500, 400, 100), year)).toBeNull()
    expect(extend({ d: [], c: [] }, year)).toBeNull()
  })
})

describe('trim', () => {
  const s = { d: ['2026-01-01', '2026-01-02', '2026-01-05'], c: [1, 2, 3] }
  it('behält den letzten Kurs am oder vor dem Beginn', () => {
    expect(trim(s, '2026-01-04').d).toEqual(['2026-01-02', '2026-01-05'])
    expect(trim(s, '2026-01-02').d).toEqual(['2026-01-02', '2026-01-05'])
    expect(trim(s, '2025-01-01').d).toEqual(s.d)
    expect(trim(s, '2027-01-01').d).toEqual(['2026-01-05'])
  })
})
