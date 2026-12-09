import { describe, expect, it } from 'vitest'
import { needsLogScale } from './chartScale'

const bar = (h: number, l: number) => ({ h, l })

describe('needsLogScale', () => {
  it('bleibt linear bei normaler Spanne', () => {
    expect(needsLogScale([bar(120, 90), bar(150, 100)])).toBe(false)
  })
  it('wird logarithmisch bei riesiger Spanne (Reverse-Splits, 300.000 → 18)', () => {
    expect(needsLogScale([bar(300000, 280000), bar(20, 17)])).toBe(true)
  })
  it('ignoriert Nullkurse und leere Daten', () => {
    expect(needsLogScale([])).toBe(false)
    expect(needsLogScale([bar(10, 0), bar(12, 9)])).toBe(false)
  })
})
