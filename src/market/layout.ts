import { squarify, type Rect } from './treemap'
import type { MarketItem, MarketSector } from '../lib/supabase'

export type Tile = MarketItem & Rect
export type SectorBox = Rect & { sector: MarketSector; cap: number; label: boolean; tiles: Tile[] }

/** Height of the sector label above its tiles. */
export const LABEL_H = 18
/** Gap between tiles and between sectors, in px (halved on each side of a rectangle). */
const TILE_GAP = 1
const SECTOR_GAP = 3

const inset = (r: Rect, d: number): Rect => ({ x: r.x + d / 2, y: r.y + d / 2, w: Math.max(0, r.w - d), h: Math.max(0, r.h - d) })

/** Sectors in the full box (largest first), then the stocks inside each sector. `items` must be sorted by market cap. */
export function layoutMarket(items: MarketItem[], box: Rect, minLabelW: number): SectorBox[] {
  const bySector = new Map<MarketSector, MarketItem[]>()
  for (const i of items) bySector.set(i.sector, [...(bySector.get(i.sector) ?? []), i])
  const sectors = [...bySector].map(([sector, list]) => ({ sector, list, cap: list.reduce((s, i) => s + i.cap, 0) }))
  sectors.sort((a, b) => b.cap - a.cap)
  return squarify(sectors, (s) => s.cap, box).map(({ list, ...s }) => {
    const outer = inset(s, SECTOR_GAP)
    const label = outer.w >= minLabelW && outer.h > LABEL_H * 2
    const inner: Rect = label ? { ...outer, y: outer.y + LABEL_H, h: outer.h - LABEL_H } : outer
    const tiles = squarify(list, (i) => i.cap, inner).map((t) => ({ ...t, ...inset(t, TILE_GAP) }))
    return { sector: s.sector, cap: s.cap, label, x: outer.x, y: outer.y, w: outer.w, h: outer.h, tiles }
  })
}

/** Height of the map for a given width: 0.55 on the desktop (capped to the viewport), portrait on phones. */
export function mapHeight(width: number, narrow: boolean, viewportH: number, top: number): number {
  if (narrow) return Math.round(width * 1.3);
  return Math.round(Math.max(320, Math.min(width * 0.55, viewportH - top - 24)));
}

export type TileContent = { text: boolean; tickerOnly: boolean; logo: boolean; step: "s" | "m" | "l" }

/**
 * What a tile of this size shows: ticker and change from 48 x 32; below that the ticker alone when it fits
 * (11 px monospace, about 7 px per letter); from 72 x 56 also the logo; from 90 x 64 / 140 x 90 larger type (and price).
 */
export function tileContent(w: number, h: number, symbol: string): TileContent {
  const text = w >= 48 && h >= 32
  return {
    text,
    tickerOnly: !text && w >= symbol.length * 7 + 6 && h >= 16,
    logo: w >= 72 && h >= 56,
    step: w >= 140 && h >= 90 ? "l" : w >= 90 && h >= 64 ? "m" : "s",
  }
}
