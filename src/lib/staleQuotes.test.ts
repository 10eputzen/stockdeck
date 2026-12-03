import { describe, expect, it } from 'vitest'
import { FRESH_MS, staleSymbols } from './staleQuotes'

describe('staleSymbols', () => {
  const now = Date.parse('2026-12-03T15:00:00Z')
  const at = (ms: number) => new Date(now - ms).toISOString()

  it('meldet alte und fehlende Kurse, frische nicht', () => {
    const quotes = [
      { symbol: 'AAPL', fetched_at: at(10_000) },
      { symbol: 'MSFT', fetched_at: at(FRESH_MS + 1) },
    ]
    expect(staleSymbols(['AAPL', 'MSFT', 'SAP.DE'], quotes, now)).toEqual(['MSFT', 'SAP.DE'])
  })

  it('behandelt einen unlesbaren Zeitstempel als veraltet', () => {
    expect(staleSymbols(['AAPL'], [{ symbol: 'AAPL', fetched_at: 'kaputt' }], now)).toEqual(['AAPL'])
  })
})
