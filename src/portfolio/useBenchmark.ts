import { useEffect, useMemo, useState } from 'react'
import { readCache, writeCache } from '../lib/cache'
import { fetchCloses } from '../lib/supabase'
import type { Closes } from './history'

type Stored = { day: string; first: string; closes: Closes }

/**
 * Kurse des gewählten Vergleichs-ETF ab `first`, einen Tag gemerkt. Ohne Auswahl wird nichts geladen.
 * `closes`: undefined = lädt, null = nicht verfügbar.
 */
export function useBenchmark(symbol: string | null, first: string | null): Closes | null | undefined {
  const [got, setGot] = useState<{ key: string; closes: Closes | null }>()
  const day = new Date().toISOString().slice(0, 10)
  const key = symbol && first ? `pfbench:${symbol}:${first}:${day}` : ''
  // Nicht bei jedem Zeichnen neu lesen (das passiert bei jeder Mausbewegung im Diagramm)
  const cached = useMemo(() => (key ? readCache<Stored>(`pfbench:${symbol}`) : null), [key, symbol])
  const fresh = cached && cached.day === day && cached.first <= first! ? cached.closes : undefined

  useEffect(() => {
    if (!key || !symbol || !first || fresh) return
    let off = false
    fetchCloses([symbol], first)
      .then(({ series }) => {
        if (off) return
        const s = series[symbol]
        const closes = s?.d.length ? s.d.map((date, i) => ({ date, close: s.c[i] })) : null
        if (closes && !s.partial) writeCache(`pfbench:${symbol}`, { day, first, closes } satisfies Stored)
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
