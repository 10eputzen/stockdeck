import { describe, expect, it } from 'vitest'
import { holdings, type Tx, type TxType } from '../../supabase/functions/_shared/positions.ts'
import { buildHistory, closeAt } from './history'

// Größe eines echten, mehrjährigen Depots: ein paar Hundert Buchungen über gut 1000 Kurstage
const DAYS = Array.from({ length: 1100 }, (_, i) => new Date(Date.parse('2022-01-03') + i * 864e5).toISOString().slice(0, 10))
const SYMBOLS = Array.from({ length: 40 }, (_, i) => `S${i}`)

function randomTxs(count: number): Tx[] {
  let seed = 11
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const types: TxType[] = ['buy', 'buy', 'buy', 'sell', 'transfer_in', 'transfer_out', 'split']
  return Array.from({ length: count }, (_, i) => {
    const type = types[rnd(types.length)]
    return { portfolio_id: `p${rnd(2)}`, symbol: SYMBOLS[rnd(SYMBOLS.length)], type, date: DAYS[rnd(DAYS.length)], quantity: type === 'split' ? 2 : 1 + rnd(9), price: type === 'split' ? 0 : 10 + rnd(50), currency: rnd(2) ? 'EUR' : 'USD', fees: rnd(3), taxes: 0, created_at: String(i) }
  })
}

const closes = Object.fromEntries(SYMBOLS.map((s, k) => [s, DAYS.map((date, i) => ({ date, close: 20 + ((i * (k + 3)) % 37) }))]))
const fx = { EUR: 1, USD: 1.1 }

describe('buildHistory bei vielen Buchungen', () => {
  it('liefert an jedem Tag dasselbe wie eine Rechnung von vorn, auch mit FIFO', () => {
    const txs = randomTxs(330)
    const methods = { p1: 'fifo' as const }
    const pts = buildHistory(txs, closes, fx, () => 'EUR', DAYS, undefined, Object.fromEntries(SYMBOLS.map((s) => [s, []])), methods)
    expect(pts.length).toBeGreaterThan(1000)
    for (const p of pts) {
      const hs = holdings(txs.filter((t) => t.date <= p.date), fx, undefined, methods).filter((h) => h.quantity >= 1e-6)
      expect(p.invested).toBeCloseTo(hs.reduce((s, h) => s + h.cost, 0), 6)
      expect(p.value).toBeCloseTo(hs.reduce((s, h) => s + h.quantity * closeAt(closes[h.symbol], p.date)!, 0), 6)
    }
  })

  it('fasst jede Buchung nur wenige Male an, nicht einmal je Tag', () => {
    let reads = 0
    const txs = randomTxs(330).map((t) => Object.defineProperty({ ...t }, 'type', { enumerable: true, get: () => (reads++, t.type) }))
    buildHistory(txs, closes, fx, () => 'EUR', DAYS)
    expect(reads / txs.length).toBeLessThan(100)
  })
})
