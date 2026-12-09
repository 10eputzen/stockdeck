import { describe, expect, it } from 'vitest'
import { asTraded, needsLogScale, splitLabel } from './chartScale'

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

describe('asTraded', () => {
  const splits = [
    { t: 100, factor: 1 / 20 },
    { t: 200, factor: 1 / 30 },
  ]
  const bar = (t: number, c: number) => ({ t, o: c, h: c, l: c, c })
  it('rechnet Kurse vor Reverse-Splits auf den damaligen Preis zurück (SLS: 210.300 → 7,01)', () => {
    const out = asTraded([bar(50, 600), bar(150, 30), bar(250, 5)], splits)
    expect(out[0].c).toBeCloseTo(1)
    expect(out[1].c).toBeCloseTo(1)
    expect(out[2].c).toBe(5)
  })
  it('lässt Kurse ohne Splits unverändert', () => {
    const b = [bar(1, 3)]
    expect(asTraded(b, undefined)).toBe(b)
    expect(asTraded(b, [])).toBe(b)
  })
})

describe('splitLabel', () => {
  it('beschriftet Reverse- und normale Splits', () => {
    expect(splitLabel(1 / 30)).toBe('1:30')
    expect(splitLabel(2)).toBe('2:1')
  })
})
