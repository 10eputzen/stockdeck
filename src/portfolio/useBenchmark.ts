import { useEffect, useState } from 'react'
import { readCache, writeCache } from '../lib/cache'
import { neededRanges, type Closes } from './history'
import { loadSeries } from './useHistory'

type Stored = { day: string; first: string; closes: Closes }

/**
 * Kurse des gewählten Vergleichs-ETF ab `first`, einen Tag gemerkt. Ohne Auswahl wird nichts geladen.
 * `closes`: undefined = lädt, null = nicht verfügbar.
 */
export function useBenchmark(symbol: string | null, first: string | null): Closes | null | undefined {
  const [got, setGot] = useState<{ key: string; closes: Closes | null }>()
  const day = new Date().toISOString().slice(0, 10)
  const key = symbol && first ? `pfbench:${symbol}:${first}:${day}` : ''
  const cached = key ? readCache<Stored>(`pfbench:${symbol}`) : null
  const fresh = cached && cached.day === day && cached.first <= first! ? cached.closes : undefined

  useEffect(() => {
    if (!key || !symbol || !first || fresh) return
    let off = false
    loadSeries(symbol, neededRanges(first, day), day)
      .then((s) => {
        if (off) return
        const closes = s?.d.length ? s.d.map((date, i) => ({ date, close: s.c[i] })) : null
        if (closes) writeCache(`pfbench:${symbol}`, { day, first, closes } satisfies Stored)
        setGot({ key, closes })
      })
      .catch(() => !off && setGot({ key, closes: null }))
    return () => {
      off = true
    }
    // symbol, first und day stecken im Schlüssel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return fresh ?? (got?.key === key ? got.closes : undefined)
}
