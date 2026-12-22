import { useEffect, useState } from 'react'
import type { FxRates } from '../../supabase/functions/_shared/positions.ts'
import { readCache, writeCache } from './cache'
import { fetchFx } from './supabase'

/**
 * Heutige EZB-Kurse für Watchlist und Detailseite: erst aus dem Browser, dann frisch. Ohne Bedarf keine Anfrage.
 * `undefined`: lädt noch; `null`: Abruf gescheitert und nichts gespeichert (dann bleibt die Handelswährung).
 */
export function useFxRates(needed: boolean): FxRates | null | undefined {
  const [rates, setRates] = useState<FxRates | null | undefined>(() => readCache<FxRates>('fx') ?? undefined)
  useEffect(() => {
    if (!needed) return
    let live = true
    fetchFx().then(
      (r) => {
        if (!live) return
        writeCache('fx', r.rates)
        setRates(r.rates)
      },
      () => live && setRates((old) => old ?? null),
    )
    return () => {
      live = false
    }
  }, [needed])
  return needed ? rates : null
}
