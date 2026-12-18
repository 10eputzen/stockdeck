import { useEffect, useMemo, useState } from 'react'
import { readCache, writeCache } from '../lib/cache'
import { fetchChart, type CostMethods, type FxRates, type Quote, type Transaction } from '../lib/supabase'
import { buildHistory, mergeCloses, neededRanges, prependBars, tradingDays, type Closes, type HistPoint, type Split } from './history'

/** Kursdaten je Symbol: Datum und Kurs als Spalten (kompakt), Kurswährung und Splits laut Yahoo. */
type Series = { d: string[]; c: number[]; cur?: string | null; sp?: Split[] }
/** Einmal pro Tag geladen; Symbole ohne Daten stehen mit leeren Spalten drin, damit sie nicht bei jedem Besuch neu laden. */
type Stored = { v: 3; day: string; first: string; series: Record<string, Series> }

const PARALLEL = 6

const today = () => new Date().toISOString().slice(0, 10)
const toCloses = (s: Series): Closes => s.d.map((date, i) => ({ date, close: s.c[i] }))
const isoDay = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)

/** Aufgaben mit begrenzter Parallelität abarbeiten (schont die Edge Function und Yahoo). */
async function pool<T>(items: T[], run: (item: T) => Promise<void>) {
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
      while (i < items.length) await run(items[i++])
    }),
  )
}

/** Beginn des Nachlade-Blocks vor dem Jahr Tagesdaten: auf den Tag gerundet, damit der Server-Cache greift. */
const olderBefore = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000 - 360 * 86400

async function loadSeries(symbol: string, ranges: ('1y' | '5y' | 'max')[], day: string): Promise<Series | null> {
  // Reicht die Historie über ein Jahr zurück, zusätzlich zwei Jahre Tageskurse davor: sonst stammt der Ausgangspunkt
  // von „1J“ (der Tag vor dem Zeitraum) aus Wochenkerzen, also aus einem Schlusskurs Tage später.
  const [sets, older] = await Promise.all([
    Promise.all(ranges.map((r) => fetchChart(symbol, r).catch(() => null))),
    ranges.length > 1 ? fetchChart(symbol, '1y', olderBefore(day)).catch(() => null) : null,
  ])
  const got = sets.filter((s) => s != null)
  if (!got.length) return null
  if (sets[0] && older) sets[0] = prependBars(sets[0], older)
  const all = sets.filter((s) => s != null)
  const merged = mergeCloses(all)
  // Splits aus allen Zeiträumen (gleicher Tag nur einmal); ältere Edge Functions liefern keine
  const withSplits = all.filter((s) => Array.isArray(s.splits))
  const sp = withSplits.length
    ? [...new Map(withSplits.flatMap((s) => s.splits!).map((x) => [isoDay(x.t), { date: isoDay(x.t), factor: x.factor }])).values()]
    : undefined
  return { d: merged.map((c) => c.date), c: merged.map((c) => c.close), cur: all.find((s) => s.currency)?.currency ?? null, sp }
}

/**
 * Depotverlauf: lädt historische Kurse aller jemals gehaltenen Werte (pro Tag einmal, aus dem Cache sofort)
 * und rechnet daraus Wert und Einstand je Handelstag. Der letzte Punkt nutzt die Live-Kurse.
 */
export function useHistory(userId: string, txs: Transaction[] | undefined, fx: FxRates | undefined, quotes: Record<string, Quote> | undefined, methods?: CostMethods) {
  const key = `pfhist2:${userId}`
  const [series, setSeries] = useState<Record<string, Series> | null>(() => readCache<Stored>(key)?.series ?? null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  const relevant = useMemo(() => (txs ?? []).filter((t) => t.type !== 'dividend' && t.type !== 'fee'), [txs])
  const first = relevant.reduce<string | null>((m, t) => (m == null || t.date < m ? t.date : m), null)
  const symbolKey = useMemo(() => [...new Set(relevant.map((t) => t.symbol))].sort().join(','), [relevant])

  useEffect(() => {
    if (!first || !symbolKey) return
    const day = today()
    const stored = readCache<Stored>(key)
    const fresh = stored && stored.v === 3 && stored.day === day && stored.first <= first ? stored.series : {}
    const missing = symbolKey.split(',').filter((s) => !fresh[s])
    if (!missing.length) return
    let cancelled = false
    setLoading(true)
    setFailed(false)
    const ranges = neededRanges(first, day)
    const got: Record<string, Series> = { ...fresh }
    let errors = 0
    pool(missing, async (symbol) => {
      const s = await loadSeries(symbol, ranges, day)
      if (!s) errors++
      got[symbol] = s ?? { d: [], c: [] }
    }).then(() => {
      if (cancelled) return
      writeCache(key, { v: 3, day, first, series: got } satisfies Stored)
      setSeries(got)
      setFailed(errors === missing.length)
      setLoading(false)
    })
    return () => {
      cancelled = true
      setLoading(false)
    }
  }, [key, first, symbolKey])

  const points = useMemo<HistPoint[] | null>(() => {
    if (!series || !first || !fx || !txs) return null
    const closes = Object.fromEntries(Object.entries(series).map(([k, v]) => [k, toCloses(v)]))
    const splits = Object.fromEntries(Object.entries(series).map(([k, v]) => [k, v.sp]))
    const live = Object.fromEntries(Object.entries(quotes ?? {}).map(([s, q]) => [s, { price: q.price, currency: q.currency }]))
    // Währung: aktueller Kurs, sonst Kursdaten (auch für verkaufte Werte), sonst die der Transaktion
    const cur = (symbol: string, fallback: string) => quotes?.[symbol]?.currency ?? series[symbol]?.cur ?? fallback
    return buildHistory(txs, closes, fx, cur, tradingDays(closes, first, today()), live, splits, methods)
  }, [series, first, fx, txs, quotes, methods])

  return { points, first, loading: loading && !points?.length, failed, empty: txs != null && !first }
}
