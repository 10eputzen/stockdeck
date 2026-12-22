import { describe, expect, it } from 'vitest'
import { openedCurrency, parse, parsePortfolioHash, portfolioHash } from './nav'

describe('portfolio routes', () => {
  it('keeps the old routes working', () => {
    expect(parse('#/portfolio')).toEqual({ route: 'portfolio', symbol: null })
    expect(parse('#/konto')).toEqual({ route: 'konto', symbol: null })
    expect(parse('#/s/AAPL')).toEqual({ route: 'liste', symbol: 'AAPL' })
    expect(parse('')).toEqual({ route: 'liste', symbol: null })
  })
  it('treats the activity view as the portfolio route', () => {
    expect(parse('#/portfolio/activity')).toEqual({ route: 'portfolio', symbol: null })
    expect(parse('#/portfolio/activity?y=2026&t=sell')).toEqual({ route: 'portfolio', symbol: null })
  })
  it('parses view and filters', () => {
    expect(parsePortfolioHash('#/portfolio')).toEqual({ view: 'positions', params: {} })
    expect(parsePortfolioHash('#/portfolio/activity')).toEqual({ view: 'activity', params: {} })
    expect(parsePortfolioHash('#/portfolio/activity?pf=abc&y=2026&t=sell&q=sap%20se&x=1')).toEqual({
      view: 'activity',
      params: { pf: 'abc', y: '2026', t: 'sell', q: 'sap se' },
    })
  })
  it('round-trips filters', () => {
    const p = { pf: 'abc', y: '2026', t: 'sell', q: 'sap se' }
    expect(parsePortfolioHash(portfolioHash('activity', p)).params).toEqual(p)
    expect(portfolioHash('positions', p)).toBe('#/portfolio')
    expect(portfolioHash('activity', {})).toBe('#/portfolio/activity')
  })
  it('#49: parses the tax report view and keeps the portfolio route', () => {
    expect(parsePortfolioHash('#/portfolio/tax?y=2026&pf=abc')).toEqual({ view: 'tax', params: { y: '2026', pf: 'abc' } })
    expect(portfolioHash('tax', { y: '2025' })).toBe('#/portfolio/tax?y=2025')
    expect(parse('#/portfolio/tax').route).toBe('portfolio')
  })
})

describe('#92 origin currency in the history state', () => {
  it('keeps null (trading currency) apart from undefined (no origin)', () => {
    expect(openedCurrency({ cur: 'USD' })).toBe('USD')
    expect(openedCurrency({ cur: null })).toBeNull()
    expect(openedCurrency({ stockdeckInApp: true })).toBeUndefined()
    expect(openedCurrency(null)).toBeUndefined()
  })
})
