import { describe, expect, it } from 'vitest'
import type { MarketItem, MarketMapData } from '../lib/supabase'
import { tileContent } from './layout'
import { sameSnapshot, topItems } from './snapshot'

const item = (n: number): MarketItem => ({ symbol: `S${n}`, name: null, sector: 'tech', cap: 1000 - n, price: 1, change_pct: 0, logo: null })
const snap = (n: number, extra: Partial<MarketMapData> = {}): MarketMapData => ({ as_of: '2026-12-11T21:00:00Z', session: 'closed', items: Array.from({ length: n }, (_, i) => item(i)), ...extra })

describe('top 50 / top 100', () => {
  it('top 100 shows 100 stocks, top 50 shows 50', () => {
    expect(topItems(snap(170), 100, false)).toHaveLength(100)
    expect(topItems(snap(170), 50, false)).toHaveLength(50)
  })
  it('keeps the market cap order', () => {
    expect(topItems(snap(170), 100, false).map((i) => i.symbol).slice(0, 3)).toEqual(['S0', 'S1', 'S2'])
  })
  it('phones always show 50, whatever was chosen', () => {
    expect(topItems(snap(170), 100, true)).toHaveLength(50)
  })
  it('with fewer candidates than asked (profiles still filling) it shows what exists', () => {
    expect(topItems(snap(80), 100, false)).toHaveLength(80)
    expect(topItems(null, 100, false)).toEqual([])
  })
})

describe('incomplete profiles (cold start)', () => {
  it('a snapshot with more stocks at the same quote time is a new snapshot, so the map grows', () => {
    expect(sameSnapshot(snap(40, { partial: true }), snap(80, { partial: true }))).toBe(false)
    expect(sameSnapshot(snap(80, { partial: true }), snap(170))).toBe(false)
  })
  it('an unchanged snapshot is kept (no re-render, no moving tiles)', () => {
    expect(sameSnapshot(snap(50), snap(50))).toBe(true)
    expect(sameSnapshot(null, snap(50))).toBe(false)
  })
  it('a new quote time is a change', () => {
    expect(sameSnapshot(snap(50), snap(50, { as_of: '2026-12-14T15:00:00Z' }))).toBe(false)
  })
})

describe('small tiles', () => {
  it('large tiles show text, logo and bigger type', () => {
    expect(tileContent(160, 100, 'AAPL')).toEqual({ text: true, tickerOnly: false, logo: true, step: 'l' })
    expect(tileContent(100, 70, 'AAPL')).toMatchObject({ text: true, logo: true, step: 'm' })
    expect(tileContent(60, 40, 'AAPL')).toMatchObject({ text: true, logo: false, step: 's' })
  })
  it('tiles too small for the change still show the ticker when it fits', () => {
    expect(tileContent(40, 20, 'GE')).toMatchObject({ text: false, tickerOnly: true })
    expect(tileContent(40, 20, 'AAPL')).toMatchObject({ text: false, tickerOnly: true })
    expect(tileContent(33, 20, 'AAPL')).toMatchObject({ tickerOnly: false })
  })
  it('slivers stay empty (name and change are in the tooltip)', () => {
    expect(tileContent(30, 10, 'GE')).toMatchObject({ text: false, tickerOnly: false })
    expect(tileContent(100, 12, 'GE')).toMatchObject({ tickerOnly: false })
  })
})
