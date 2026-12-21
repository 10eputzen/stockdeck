import { describe, expect, it } from 'vitest'
import type { Tx } from '../../supabase/functions/_shared/positions.ts'
import { benchmark, maxDrawdown } from './benchmark'
import { buildHistory, slice, type HistPoint } from './history'

const p = (date: string, value: number, netIn: number): HistPoint => ({ date, value, invested: netIn, netIn })
const closes = [
  { date: '2026-01-02', close: 10 },
  { date: '2026-01-05', close: 11 },
  { date: '2026-01-06', close: 9 },
  { date: '2026-01-08', close: 12 },
]
const ok = (r: ReturnType<typeof benchmark>) => {
  if (!r.ok) throw new Error(r.reason)
  return r
}

describe('#75 index comparison', () => {
  it('follows the index without cash flows', () => {
    const r = ok(benchmark([p('2026-01-02', 100, 100), p('2026-01-05', 105, 100), p('2026-01-08', 90, 100)], closes))
    expect(r.line.map((x) => x.value)).toEqual([100, 110, 120])
    expect(r.gain).toBe(20)
  })
  it('buys and sells units on the day of a deposit or withdrawal', () => {
    const r = ok(benchmark([p('2026-01-02', 100, 100), p('2026-01-05', 215, 210), p('2026-01-06', 100, 120), p('2026-01-08', 100, 120)], closes))
    // 10 Stück + 10 (110 € zu 11) − 10 (90 € zu 9)
    expect(r.line.map((x) => x.value)).toEqual([100, 220, 90, 120])
    expect(r.gain).toBe(0)
  })
  it('handles a full withdrawal and a new start', () => {
    const r = ok(benchmark([p('2026-01-02', 100, 100), p('2026-01-05', 0, -10), p('2026-01-06', 90, 80)], closes))
    expect(r.line.map((x) => x.value)).toEqual([100, 0, 90])
  })
  it('gives up when more is withdrawn than the index holds', () => {
    expect(benchmark([p('2026-01-02', 100, 100), p('2026-01-05', 50, -60)], closes)).toEqual({ ok: false, reason: 'withdrawals' })
  })
  it('names the start of a younger ETF', () => {
    expect(benchmark([p('2025-06-01', 100, 100)], closes)).toEqual({ ok: false, reason: 'too-old', since: '2026-01-02' })
  })
  it('takes the last price on a holiday, copes with one point and with nothing', () => {
    expect(ok(benchmark([p('2026-01-07', 90, 90), p('2026-01-08', 120, 90)], closes)).gain).toBe(30)
    expect(ok(benchmark([p('2026-01-05', 100, 100)], closes)).gain).toBeCloseTo(0, 6)
    expect(benchmark([], closes)).toEqual({ ok: false, reason: 'no-data' })
    expect(benchmark([p('2026-01-05', 100, 100)], [])).toEqual({ ok: false, reason: 'no-data' })
  })
  it('shows no difference for a portfolio that holds only the ETF', () => {
    const buy = (date: string, quantity: number, price: number) =>
      ({ id: date, portfolio_id: 'a', symbol: 'EUNL.DE', name: 'x', type: 'buy', date, quantity, price, fees: 0, taxes: 0, currency: 'EUR', fx_rate: null }) as unknown as Tx
    const points = buildHistory([buy('2026-01-02', 10, 10), buy('2026-01-06', 5, 9)], { 'EUNL.DE': closes }, {}, () => 'EUR', closes.map((c) => c.date))
    const view = slice(points, '2026-01-02')
    expect(ok(benchmark(view.points, closes)).gain).toBeCloseTo(view.gain!, 6)
  })
})

describe('#75 largest drop', () => {
  it('finds the deepest fall from a previous high', () => {
    const points = [p('d1', 100, 100), p('d2', 120, 100), p('d3', 90, 100), p('d4', 130, 100), p('d5', 117, 100)]
    expect(maxDrawdown(points)).toEqual({ pct: -0.25, from: 'd2', to: 'd3' })
  })
  it('ignores deposits and withdrawals', () => {
    expect(maxDrawdown([p('d1', 100, 100), p('d2', 300, 300), p('d3', 50, 50)])).toBeNull()
  })
  it('is null for a rise only, one point and no points', () => {
    expect(maxDrawdown([p('d1', 100, 100), p('d2', 101, 100)])).toBeNull()
    expect(maxDrawdown([p('d1', 100, 100)])).toBeNull()
    expect(maxDrawdown([])).toBeNull()
  })
  it('skips days without any value', () => {
    expect(maxDrawdown([p('d1', 0, 0), p('d2', 0, 0), p('d3', 100, 100), p('d4', 80, 100)])).toEqual({ pct: expect.closeTo(-0.2), from: 'd3', to: 'd4' })
  })
})
