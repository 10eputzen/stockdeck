import { describe, expect, it } from 'vitest'
import { applyExt, withExt } from './extQuote'
import type { Quote } from './supabase'

const base: Quote = {
  symbol: 'ABC',
  price: 100,
  change: 2,
  change_pct: 2.04,
  prev_close: 98,
  day_high: 101,
  day_low: 97,
  quote_time: null,
  fetched_at: '2026-11-30T10:00:00Z',
  ext_session: null,
  ext_price: null,
  ext_change_pct: null,
  ext_time: null,
  currency: 'USD',
}

describe('withExt', () => {
  it('rechnet vorbörslich gegen den letzten Schlusskurs', () => {
    const q = withExt({ ...base, ext_session: 'pre', ext_price: 105, ext_change_pct: 5 })
    expect(q).toMatchObject({ price: 105, change: 5, change_pct: 5, prev_close: 100, ext_applied: 'pre', close_price: 100 })
  })
  it('rechnet nachbörslich gegen den Schluss des Vortags', () => {
    const q = withExt({ ...base, ext_session: 'post', ext_price: 95, ext_change_pct: -5 })
    expect(q).toMatchObject({ price: 95, change: -3, change_pct: -3.06, prev_close: 98, ext_applied: 'post', close_price: 100 })
  })
  it('lässt Kurse ohne vor-/nachbörslichen Preis unverändert', () => {
    expect(withExt(base)).toBe(base)
    expect(withExt({ ...base, ext_session: 'pre' })).toEqual({ ...base, ext_session: 'pre' })
  })
  it('wendet sich nicht doppelt an', () => {
    const once = withExt({ ...base, ext_session: 'pre', ext_price: 105 })
    expect(withExt(once)).toBe(once)
  })
})

describe('applyExt', () => {
  const quotes = { ABC: { ...base, ext_session: 'pre' as const, ext_price: 110 } }
  it('ändert ausgeschaltet nichts', () => {
    expect(applyExt(quotes, false)).toBe(quotes)
  })
  it('stellt eingeschaltet alle Kurse um', () => {
    expect(applyExt(quotes, true).ABC.price).toBe(110)
  })
})
