import { describe, expect, it } from 'vitest'
import { buildMarketMap } from './build.ts'
import { lastCloseBefore, snapshotFresh, usSessionOpen } from './hours.ts'
import { SECTORS, UNIVERSE } from './universe.ts'
import { SYMBOL_RE } from '../providers/types.ts'
import de from '../../../../src/locales/de.json'
import en from '../../../../src/locales/en.json'

const prof = (name: string, shares_out: number | null) => ({ name, logo_url: null, shares_out })

describe('buildMarketMap', () => {
  const universe = [
    { symbol: 'AAA', sector: 'tech' as const },
    { symbol: 'BBB', sector: 'health' as const },
    { symbol: 'CCC', sector: 'energy' as const },
    { symbol: 'DDD', sector: 'energy' as const },
    { symbol: 'EEE', sector: 'energy' as const },
  ]
  const profiles = new Map([
    ['AAA', prof('A Inc', 1_000_000)],
    ['BBB', prof('B Inc', 5_000_000)],
    ['CCC', prof('C Inc', null)],
    ['EEE', prof('E Inc', 10)],
  ])
  const changes = [
    { symbol: 'AAA', price: 110, prev_close: 100, time: '2026-12-11T20:59:00.000Z' },
    { symbol: 'BBB', price: 50, prev_close: 51, time: '2026-12-11T21:00:00.000Z' },
    { symbol: 'CCC', price: 10, prev_close: 10, time: '2026-12-11T21:00:00.000Z' },
    { symbol: 'EEE', price: 0, prev_close: 5, time: '2026-12-11T21:00:00.000Z' },
  ]
  const map = buildMarketMap(universe, profiles, changes, 'closed')

  it('cap = shares x price, ranked by cap', () => {
    expect(map.items.map((i) => [i.symbol, i.cap])).toEqual([['BBB', 250_000_000], ['AAA', 110_000_000]])
  })
  it('skips candidates without shares, price or day change', () => {
    expect(map.items.map((i) => i.symbol)).not.toContain('CCC') // no shares
    expect(map.items.map((i) => i.symbol)).not.toContain('DDD') // no profile or change
    expect(map.items.map((i) => i.symbol)).not.toContain('EEE') // price 0
  })
  it('change comes from the previous close', () => {
    expect(map.items.find((i) => i.symbol === 'AAA')?.change_pct).toBe(10)
    expect(map.items.find((i) => i.symbol === 'BBB')?.change_pct).toBe(-1.96)
  })
  it('as_of is the newest quote time', () => {
    expect(map.as_of).toBe('2026-12-11T21:00:00.000Z')
    expect(map.session).toBe('closed')
  })
})

describe('US session and freshness', () => {
  // 2026-12-14 is a Monday; New York is on standard time (UTC-5)
  const at = (iso: string) => Date.parse(iso)
  it('knows the regular session', () => {
    expect(usSessionOpen(at('2026-12-14T14:29:00Z'))).toBe(false) // 9:29
    expect(usSessionOpen(at('2026-12-14T14:30:00Z'))).toBe(true) // 9:30
    expect(usSessionOpen(at('2026-12-14T20:59:00Z'))).toBe(true)
    expect(usSessionOpen(at('2026-12-14T21:00:00Z'))).toBe(false) // 16:00
    expect(usSessionOpen(at('2026-12-12T16:00:00Z'))).toBe(false) // Saturday
  })
  it('finds the last close, also over a weekend and in summer time', () => {
    expect(new Date(lastCloseBefore(at('2026-12-14T12:00:00Z'))).toISOString()).toBe('2026-12-11T21:00:00.000Z')
    expect(new Date(lastCloseBefore(at('2026-12-12T12:00:00Z'))).toISOString()).toBe('2026-12-11T21:00:00.000Z')
    expect(new Date(lastCloseBefore(at('2026-07-15T12:00:00Z'))).toISOString()).toBe('2026-07-14T20:00:00.000Z')
  })
  it('a snapshot is fresh for 5 minutes during the session', () => {
    const now = at('2026-12-14T16:00:00Z')
    expect(snapshotFresh(now - 4 * 60_000, now)).toBe(true)
    expect(snapshotFresh(now - 6 * 60_000, now)).toBe(false)
  })
  it('outside the session a snapshot built after the close stays fresh', () => {
    expect(snapshotFresh(at('2026-12-11T21:05:00Z'), at('2026-12-14T09:00:00Z'))).toBe(true)
    expect(snapshotFresh(at('2026-12-11T19:00:00Z'), at('2026-12-14T09:00:00Z'))).toBe(false)
  })
})

describe('universe', () => {
  it('has no duplicates and only valid symbols', () => {
    const symbols = UNIVERSE.map((u) => u.symbol)
    expect(new Set(symbols).size).toBe(symbols.length)
    for (const s of symbols) expect(s).toMatch(SYMBOL_RE)
  })
  it('keeps one share class per company', () => {
    const symbols = UNIVERSE.map((u) => u.symbol)
    expect(symbols).toContain('GOOGL')
    expect(symbols).not.toContain('GOOG')
  })
  it('covers every sector, each with a label in all locale files', () => {
    for (const s of SECTORS) {
      expect(UNIVERSE.some((u) => u.sector === s), s).toBe(true)
      expect((de.market.sector as Record<string, string>)[s], `de:${s}`).toBeTruthy()
      expect((en.market.sector as Record<string, string>)[s], `en:${s}`).toBeTruthy()
    }
  })
})
