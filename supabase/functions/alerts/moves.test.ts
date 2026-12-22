import { describe, expect, it } from 'vitest'
import { toSeries, type Series } from '../_shared/closeSeries.ts'
import type { Quote, Rule } from './evaluate.ts'
import { evaluateMoves, mismatched, quoteDay, reference } from './moves.ts'

// Mo 14.12. bis Fr 18.12., Mo 21.12.2026
const series: Series = { gmtoffset: 3600, closes: [['2026-12-14', 100], ['2026-12-15', 99], ['2026-12-16', 97], ['2026-12-17', 95], ['2026-12-18', 94]] }
const quote = (price: number, extra: Partial<Quote> = {}): Quote => ({ price, change: 0, change_pct: 0, prev_close: 94, quote_time: '2026-12-21T14:00:00Z', currency: 'EUR', ...extra })
const rule = (r: Partial<Rule> = {}): Rule => ({ id: 'single', user_id: 'u1', kind: 'change_pct_days', symbol: 'SAP.DE', threshold: 8, params: { days: 5 }, ...r })
const run = (rules: Rule[], price: number, o: Partial<Parameters<typeof evaluateMoves>[0]> = {}) =>
  evaluateMoves({ rules, quotes: { 'SAP.DE': quote(price) }, closes: { 'SAP.DE': series }, recent: [], langOf: new Map(), watchlists: new Map([['u1', ['SAP.DE', 'NEW']]]), ...o })

describe('#77 reference day', () => {
  it('counts completed trading days before the quote day', () => {
    expect(reference(series, '2026-12-21', 1)).toEqual(['2026-12-18', 94])
    expect(reference(series, '2026-12-21', 5)).toEqual(['2026-12-14', 100])
    expect(reference(series, '2026-12-18', 2)).toEqual(['2026-12-16', 97])
    expect(reference(series, '2026-12-21', 6)).toBeNull()
  })
  it('takes the day of the exchange', () => {
    expect(quoteDay(quote(1, { quote_time: '2026-12-21T23:30:00Z' }), 9 * 3600)).toBe('2026-12-22')
    expect(quoteDay(quote(1, { quote_time: null }), 0)).toBeNull()
  })
  it('keeps only completed days of a chart, weekends included for crypto', () => {
    const bar = (d: string, c: number) => ({ t: Date.parse(`${d}T00:00:00Z`) / 1000, c })
    const s = toSeries({ gmtoffset: 0, bars: [bar('2026-12-19', 1), bar('2026-12-20', 2), bar('2026-12-21', 3)] }, Date.parse('2026-12-21T12:00:00Z'))
    expect(s.closes).toEqual([['2026-12-19', 1], ['2026-12-20', 2]])
  })
})

describe('#77 move alert', () => {
  it('fires at exactly the threshold and not just above it', () => {
    expect(run([rule()], 92)).toHaveLength(1)
    expect(run([rule()], 92.01)).toHaveLength(0)
    expect(run([rule()], 92)[0]).toMatchObject({ title: 'SAP.DE −8 % in 5 Handelstagen', body: 'Jetzt 92 EUR, Alarm bei −8 %.', dedupe_key: 'move:SAP.DE:2026-12-21' })
  })
  it('respects the direction', () => {
    expect(run([rule()], 110)).toHaveLength(0)
    expect(run([rule({ params: { days: 5, dir: 'up' } })], 110)).toHaveLength(1)
    expect(run([rule({ params: { days: 5, dir: 'up' } })], 90)).toHaveLength(0)
    expect(run([rule({ params: { dir: 'both' } })], 90)).toHaveLength(1)
  })
  it('does nothing without quote or with too few closes', () => {
    expect(run([rule()], 50, { quotes: {} })).toHaveLength(0)
    expect(run([rule({ params: { days: 30 } })], 50)).toHaveLength(0)
    expect(run([rule({ symbol: 'NEW' })], 50)).toHaveLength(0)
  })
  it('stays silent for n trading days after a push', () => {
    const recent = (created_at: string, symbol = 'SAP.DE') => [{ rule_id: 'single', symbol, created_at }]
    expect(run([rule()], 90, { recent: recent('2026-12-18T10:00:00Z') })).toHaveLength(0)
    expect(run([rule()], 90, { recent: recent('2026-12-14T10:00:00Z') })).toHaveLength(1)
    expect(run([rule()], 90, { recent: recent('2026-12-18T10:00:00Z', 'AAPL') })).toHaveLength(1)
  })
  it('sends one push when both rules match, also while the single rule is silent', () => {
    const all = rule({ id: 'all', symbol: null })
    expect(run([all, rule()], 90).map((e) => e.rule_id)).toEqual(['single'])
    expect(run([all, rule()], 90, { recent: [{ rule_id: 'single', symbol: 'SAP.DE', created_at: '2026-12-18T10:00:00Z' }] })).toHaveLength(0)
    expect(run([all, rule({ threshold: 20 })], 90).map((e) => e.rule_id)).toEqual(['all'])
  })
  it('skips a split day when the stored closes do not fit', () => {
    const split = quote(9.2, { prev_close: 9.4 })
    expect(mismatched(split, series, 'SAP.DE')).toBe(true)
    expect(run([rule()], 9.2, { quotes: { 'SAP.DE': split } })).toHaveLength(0)
    expect(mismatched(quote(92), series, 'SAP.DE')).toBe(false)
  })
  it('waits for yesterday’s close of a coin, even if the price barely moved (#77)', () => {
    const gap: Series = { gmtoffset: 0, closes: [['2026-12-19', 100], ['2026-12-20', 100]] }
    const q = quote(91, { prev_close: 100, quote_time: '2026-12-22T07:00:00Z' })
    expect(mismatched(q, gap, 'BTC-USD')).toBe(true)
    const closes = { 'BTC-USD': gap }
    expect(run([rule({ symbol: 'BTC-USD', params: { days: 1 } })], 91, { quotes: { 'BTC-USD': q }, closes })).toHaveLength(0)
    const full: Series = { gmtoffset: 0, closes: [...gap.closes, ['2026-12-21', 100]] }
    expect(mismatched(q, full, 'BTC-USD')).toBe(false)
    expect(mismatched(quote(92), series, 'SAP.DE')).toBe(false)
  })
})
