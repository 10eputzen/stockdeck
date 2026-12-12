import { describe, expect, it } from 'vitest'
import type { MarketItem, MarketSector } from '../lib/supabase'
import { layoutMarket } from './layout'

const item = (symbol: string, sector: MarketSector, cap: number): MarketItem => ({ symbol, name: symbol, sector, cap, price: 1, change_pct: 0, logo: null })
const items = [item('A', 'tech', 500), item('B', 'tech', 300), item('C', 'health', 400), item('D', 'energy', 100)]
const box = { x: 0, y: 0, w: 800, h: 440 }

describe('layoutMarket', () => {
  it('orders sectors by summed cap and keeps tiles inside their sector', () => {
    const s = layoutMarket(items, box, 40)
    expect(s.map((x) => x.sector)).toEqual(['tech', 'health', 'energy'])
    for (const sec of s)
      for (const t of sec.tiles) {
        expect(t.x).toBeGreaterThanOrEqual(sec.x - 1e-6)
        expect(t.x + t.w).toBeLessThanOrEqual(sec.x + sec.w + 1e-6)
        expect(t.y).toBeGreaterThanOrEqual(sec.y - 1e-6)
        expect(t.y + t.h).toBeLessThanOrEqual(sec.y + sec.h + 1e-6)
      }
  })
  it('every stock gets a tile', () => {
    expect(layoutMarket(items, box, 40).flatMap((s) => s.tiles).map((t) => t.symbol).sort()).toEqual(['A', 'B', 'C', 'D'])
  })
  it('hides the label of narrow sectors', () => {
    const narrow = layoutMarket(items, { x: 0, y: 0, w: 200, h: 440 }, 1000)
    expect(narrow.every((s) => !s.label)).toBe(true)
  })
})
