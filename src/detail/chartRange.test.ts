import { describe, expect, it } from 'vitest'
import { DEFAULT_RANGE, loadRange, saveRange } from './chartRange'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe('chart range memory', () => {
  it('falls back to the default when nothing is stored', () => {
    expect(loadRange(mem())).toBe(DEFAULT_RANGE)
  })
  it('returns the last saved range', () => {
    const s = mem()
    saveRange('6mo', s)
    expect(loadRange(s)).toBe('6mo')
  })
  it('ignores invalid values', () => {
    const s = mem()
    s.setItem('stockdeck.chartRange', 'bogus')
    expect(loadRange(s)).toBe(DEFAULT_RANGE)
  })
  it('survives a throwing storage', () => {
    const bad = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(loadRange(bad)).toBe(DEFAULT_RANGE)
    expect(() => saveRange('1y', bad)).not.toThrow()
  })
})
