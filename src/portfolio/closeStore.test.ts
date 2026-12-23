import { describe, expect, it } from 'vitest'
import type { Tx } from '../../supabase/functions/_shared/positions.ts'
import { closedSince, mergeStored, staleCloses, type StoredCloses } from './closeStore'

const tx = (p: Partial<Tx>): Tx => ({ portfolio_id: 'p', symbol: 'AAA', type: 'buy', date: '2026-01-02', quantity: 1, price: 10, currency: 'EUR', fees: 0, taxes: 0, ...p })
const row = { d: ['2026-01-02'], c: [1] }

describe('closedSince', () => {
  it('nennt nur ganz verkaufte Werte, auch über mehrere Depots', () => {
    const txs = [
      tx({ symbol: 'SOLD' }),
      tx({ symbol: 'SOLD', type: 'sell', date: '2026-02-03' }),
      tx({ symbol: 'HELD' }),
      tx({ symbol: 'HALF' }),
      tx({ symbol: 'HALF', portfolio_id: 'q' }),
      tx({ symbol: 'HALF', type: 'sell', date: '2026-02-03' }),
    ]
    expect(closedSince(txs)).toEqual({ SOLD: '2026-02-03' })
  })
})

describe('staleCloses', () => {
  const stored: StoredCloses = {
    v: 3,
    day: '2026-03-01',
    first: '2026-01-02',
    series: {
      TODAY: { ...row, u: '2026-03-02' },
      HELD: { ...row, u: '2026-03-01' },
      SOLD: { ...row, u: '2026-03-01' },
      SOLD_SAME_DAY: { ...row, u: '2026-03-01' },
      SOLD_PARTIAL: { ...row, u: '2026-03-01', partial: true },
      SOLD_EMPTY: { d: [], c: [], u: '2026-03-01' },
      SOLD_OLD_FORMAT: row,
    },
  }
  const closed = { SOLD: '2026-02-01', SOLD_SAME_DAY: '2026-03-01', SOLD_PARTIAL: '2026-02-01', SOLD_EMPTY: '2026-02-01', SOLD_OLD_FORMAT: '2026-02-01' }
  const all = [...Object.keys(stored.series), 'NEW']

  it('lädt verkaufte Werte nicht mehr, gehaltene und lückenhafte schon', () => {
    expect(staleCloses(all, stored, '2026-01-02', '2026-03-02', closed)).toEqual(['HELD', 'SOLD_SAME_DAY', 'SOLD_PARTIAL', 'SOLD_EMPTY', 'SOLD_OLD_FORMAT', 'NEW'])
  })
  it('lädt alles neu, wenn die Historie früher beginnt oder nichts gemerkt ist', () => {
    expect(staleCloses(all, stored, '2025-01-02', '2026-03-02', closed)).toEqual(all)
    expect(staleCloses(all, null, '2026-01-02', '2026-03-02', closed)).toEqual(all)
  })
})

describe('mergeStored', () => {
  const old: StoredCloses = { v: 3, day: '2026-03-01', first: '2026-01-02', series: { A: row, B: { ...row, u: '2026-02-01', f: '2026-01-02' }, C: row } }
  it('behält bei gescheiterten Abrufen den alten Stand samt Tag', () => {
    const next = mergeStored(old, { series: { A: { d: ['2026-03-02'], c: [2] } }, failed: ['B'] }, ['A', 'B', 'C', 'D'], '2026-01-02', '2026-03-02')
    expect(next.series.A).toEqual({ d: ['2026-03-02'], c: [2], u: '2026-03-02', f: '2026-01-02' })
    expect(next.series.B).toEqual(old.series.B)
    // Ohne Antwort vom Anbieter: heute nicht noch einmal, morgen wieder
    expect(next.series.C).toEqual({ ...row, partial: true, u: '2026-03-02', f: '2026-01-02' })
    expect(next.series.D).toEqual({ d: [], c: [], partial: true, u: '2026-03-02', f: '2026-01-02' })
  })
  it('merkt den Beginn je Wert: eine zu kurze Reihe lädt neu, auch wenn andere weiter zurückreichen', () => {
    const a = mergeStored(null, { series: { X: row }, failed: [] }, ['X'], '2024-01-01', '2026-03-01')
    const b = mergeStored(a, { series: { Y: row }, failed: [] }, ['Y'], '2020-01-01', '2026-03-01')
    expect(staleCloses(['X', 'Y'], b, '2020-01-01', '2026-03-05', { X: '2025-01-01', Y: '2025-01-01' })).toEqual(['X'])
  })
  it('eine spät eintreffende Anfrage verkürzt keine weiter zurückreichende Reihe', () => {
    const long = mergeStored(null, { series: { X: { d: ['2020-01-01'], c: [1] } }, failed: [] }, ['X'], '2020-01-01', '2026-03-01')
    expect(mergeStored(long, { series: { X: row }, failed: [] }, ['X'], '2024-01-01', '2026-03-01').series.X.f).toBe('2020-01-01')
  })
  it('wirft Reihen gelöschter Buchungen weg', () => {
    expect(Object.keys(mergeStored(old, { series: {}, failed: [] }, [], '2026-01-02', '2026-03-02', ['A']).series)).toEqual(['A'])
  })
})
