import { describe, expect, it } from 'vitest'
import { squarify, type Rect } from './treemap'

const box: Rect = { x: 10, y: 20, w: 600, h: 330 }
const values = [40, 25, 12, 9, 7, 4, 2, 1]
const items = values.map((v, i) => ({ id: i, v }))
const lay = () => squarify(items, (t) => t.v, box)

const overlap = (a: Rect, b: Rect) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01

describe('squarify', () => {
  it('areas are proportional to the values', () => {
    const total = values.reduce((s, v) => s + v, 0)
    for (const r of lay()) expect(Math.abs(r.w * r.h - (r.v / total) * box.w * box.h)).toBeLessThan(box.w + box.h)
    // the whole box is used
    expect(lay().reduce((s, r) => s + r.w * r.h, 0)).toBeCloseTo(box.w * box.h, 3)
  })
  it('tiles stay inside the box and never overlap', () => {
    const r = lay()
    for (const t of r) {
      expect(t.x).toBeGreaterThanOrEqual(box.x - 1e-6)
      expect(t.y).toBeGreaterThanOrEqual(box.y - 1e-6)
      expect(t.x + t.w).toBeLessThanOrEqual(box.x + box.w + 1e-6)
      expect(t.y + t.h).toBeLessThanOrEqual(box.y + box.h + 1e-6)
    }
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) expect(overlap(r[i], r[j])).toBe(false)
  })
  it('keeps aspect ratios better than slice-and-dice', () => {
    const aspect = (r: Rect) => Math.max(r.w / r.h, r.h / r.w)
    const squarified = lay().reduce((s, r) => s + aspect(r), 0) / values.length
    // slice-and-dice: one strip per value across the full width
    const total = values.reduce((s, v) => s + v, 0)
    const sliced = values.reduce((s, v) => s + aspect({ x: 0, y: 0, w: box.w, h: (v / total) * box.h }), 0) / values.length
    expect(squarified).toBeLessThan(sliced)
  })
  it('keeps the input order and the other fields', () => {
    expect(lay().map((r) => r.id)).toEqual(items.map((i) => i.id))
  })
  it('handles empty, zero and single inputs', () => {
    expect(squarify([], () => 1, box)).toEqual([])
    expect(squarify([{ v: 0 }], (t) => t.v, box)).toEqual([])
    expect(squarify([{ v: 5 }], (t) => t.v, box)).toEqual([{ v: 5, ...box }])
    expect(squarify([{ v: 5 }], (t) => t.v, { x: 0, y: 0, w: 0, h: 10 })).toEqual([])
  })
})
