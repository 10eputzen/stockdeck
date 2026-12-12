import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fxNeeds, rateLookup, realize, type AssetClass, type TaxResult } from '../../supabase/functions/_shared/fifo.ts'
import { readCache, writeCache } from '../lib/cache'
import { fetchFxSeries, supabase, type Transaction } from '../lib/supabase'

type Series = Record<string, Record<string, number>>

/**
 * FIFO-Rechnung für den Steuerreport: lädt die EZB-Zeitreihe der benötigten Währungen
 * (im Browser einen Tag gemerkt) und die eigenen Anlageklassen, rechnet dann alles im Browser.
 */
export function useTaxReport(userId: string, txs: Transaction[] | undefined, fx: Record<string, number> | undefined) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const need = useMemo(() => (txs ? fxNeeds(txs) : null), [txs])
  const seriesKey = need ? `fxs:${need.from}:${need.currencies.join(',')}:${today}` : ''
  const [series, setSeries] = useState<{ key: string; rates: Series } | null>(() => {
    const c = seriesKey ? readCache<Series>(seriesKey) : null
    return c ? { key: seriesKey, rates: c } : null
  })
  const [classes, setClasses] = useState<Record<string, AssetClass> | null>(() => readCache(`ac:${userId}`))
  const [error, setError] = useState(false)
  /** Vom Nutzer geänderte Symbole: eine spät eintreffende erste Abfrage überschreibt sie nicht */
  const touched = useRef(new Set<string>())

  useEffect(() => {
    if (!need || series?.key === seriesKey) return
    const cached = readCache<Series>(seriesKey)
    if (cached) return setSeries({ key: seriesKey, rates: cached })
    if (!need.from || need.currencies.length === 0) return setSeries({ key: seriesKey, rates: {} })
    let off = false
    fetchFxSeries(need.from, need.currencies)
      .then((rates) => {
        if (off) return
        writeCache(seriesKey, rates)
        setSeries({ key: seriesKey, rates })
      })
      .catch(() => {
        if (off) return
        // Ohne Zeitreihe rechnen alle Fremdwährungsbuchungen mit dem aktuellen Kurs und sind markiert
        setError(true)
        setSeries({ key: seriesKey, rates: {} })
      })
    return () => {
      off = true
    }
  }, [need, seriesKey, series?.key])

  useEffect(() => {
    let off = false
    supabase
      .from('asset_classes')
      .select('symbol, asset_class')
      .then(({ data, error: e }) => {
        if (off) return
        // Ohne Tabelle (Migration fehlt) oder bei Fehlern: nur die Schätzung
        const map = e ? {} : Object.fromEntries((data ?? []).map((r) => [r.symbol as string, r.asset_class as AssetClass]))
        setClasses((cur) => {
          const next: Record<string, AssetClass> = { ...map }
          for (const sym of touched.current) {
            if (cur?.[sym]) next[sym] = cur[sym]
            else delete next[sym]
          }
          writeCache(`ac:${userId}`, next)
          return next
        })
      })
    return () => {
      off = true
    }
  }, [userId])

  const setClass = useCallback(
    async (symbol: string, cls: AssetClass | null) => {
      const apply = (value: AssetClass | null | undefined) =>
        setClasses((c) => {
          const next = { ...(c ?? {}) }
          if (value) next[symbol] = value
          else delete next[symbol]
          writeCache(`ac:${userId}`, next)
          return next
        })
      const before = classes?.[symbol]
      touched.current.add(symbol)
      apply(cls)
      const { error: e } = cls
        ? await supabase.from('asset_classes').upsert({ symbol, asset_class: cls, updated_at: new Date().toISOString() })
        : await supabase.from('asset_classes').delete().eq('symbol', symbol)
      // Nicht gespeichert: alten Stand zurück, damit der Report nicht mit einer verlorenen Zuordnung rechnet
      if (e) apply(before)
      return !e
    },
    [userId, classes],
  )

  const result: TaxResult | null = useMemo(() => {
    if (!txs || !fx || !series || series.key !== seriesKey || !classes) return null
    return realize(txs, { rateAt: rateLookup(series.rates), fallback: fx, classes })
  }, [txs, fx, series, seriesKey, classes])

  return { result, classes, setClass, error }
}
