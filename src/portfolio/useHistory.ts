import { useEffect, useMemo, useState } from 'react'
import { readCache, writeCache } from '../lib/cache'
import { fetchCloses, fetchFxSeries, storedUser, type CostMethods, type FxRates, type Quote, type Transaction } from '../lib/supabase'
import { displayCurrency, rebaseFx, rebaseHistory, txsIn } from './currency'
import { closedSince, mergeStored, staleCloses, type StoredCloses, type StoredSeries } from './closeStore'
import { buildHistory, fxSeriesToHistory, tradingDays, type FxHistory, type HistPoint } from './history'

const today = () => new Date().toISOString().slice(0, 10)

/**
 * Der gemerkte Stand ist groß (über 100 Werte, mehrere Jahre): je Seitenaufruf nur einmal aus dem Browser-Speicher lesen
 * und zerlegen, danach gilt die Kopie hier.
 */
let memo: { key: string; stored: StoredCloses | null } | null = null
function readStored(key: string): StoredCloses | null {
  if (memo?.key !== key) memo = { key, stored: readCache<StoredCloses>(key) }
  return memo.stored
}
function writeStored(key: string, stored: StoredCloses) {
  memo = { key, stored }
  writeCache(key, stored)
}

type FxSeries = Record<string, Record<string, number>>

/**
 * EZB-Tageskurse ab `from` für die Währungen der Kurse und Buchungen (im Browser einen Tag gemerkt, gleicher Schlüssel
 * wie der Steuerreport). Fehlt die Reihe, rechnet der Verlauf mit dem heutigen Kurs weiter.
 */
export function useFxHistory(from: string | null, currencies: string[]) {
  const day = today()
  const key = from && currencies.length ? `fxs:${from}:${currencies.join(',')}:${day}` : ''
  const [got, setGot] = useState<{ key: string; hist: FxHistory } | null>(null)
  useEffect(() => {
    if (!key || !from || got?.key === key) return
    const cached = readCache<FxSeries>(key)
    if (cached) return setGot({ key, hist: fxSeriesToHistory(cached) })
    let off = false
    fetchFxSeries(from, currencies)
      .then((rates) => {
        if (off) return
        writeCache(key, rates)
        setGot({ key, hist: fxSeriesToHistory(rates) })
      })
      .catch(() => !off && setGot({ key, hist: {} }))
    return () => {
      off = true
    }
    // currencies steckt im Schlüssel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, from])
  return got?.key === key ? got.hist : undefined
}

/**
 * Depotverlauf: lädt historische Kurse aller jemals gehaltenen Werte (pro Tag einmal, aus dem Cache sofort)
 * und rechnet daraus Wert und Einstand je Handelstag. Der letzte Punkt nutzt die Live-Kurse.
 */
export function useHistory(userId: string, txs: Transaction[] | undefined, fx: FxRates | undefined, quotes: Record<string, Quote> | undefined, methods?: CostMethods, total = 'EUR') {
  const base = fx ? displayCurrency(total, fx) : 'EUR'
  // pfhist3: ältere Einträge enthalten Londoner Kurse in Pence (#80)
  const key = `pfhist3:${userId}`
  const [series, setSeries] = useState<Record<string, StoredSeries> | null>(() => readStored(key)?.series ?? null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  const relevant = useMemo(() => (txs ?? []).filter((t) => t.type !== 'dividend' && t.type !== 'fee'), [txs])
  const first = relevant.reduce<string | null>((m, t) => (m == null || t.date < m ? t.date : m), null)
  const symbolKey = useMemo(() => [...new Set(relevant.map((t) => t.symbol))].sort().join(','), [relevant])

  // Als Text, damit neu geladene, aber gleiche Buchungen eine laufende Anfrage nicht abbrechen und wiederholen
  const closedKey = useMemo(() => JSON.stringify(closedSince(relevant)), [relevant])

  useEffect(() => {
    if (!first || !symbolKey) return
    const day = today()
    const stored = readStored(key)
    const symbols = symbolKey.split(',')
    const missing = staleCloses(symbols, stored, first, day, JSON.parse(closedKey))
    if (!missing.length) return
    let cancelled = false
    setLoading(true)
    setFailed(false)
    fetchCloses(missing, first).then((res) => {
      // Auch nach einem Tab-Wechsel merken, damit der nächste Besuch nicht von vorn lädt (nach dem Abmelden nicht)
      if (cancelled && storedUser()?.id !== userId) return
      const next = mergeStored(readStored(key), res, missing, first, day, cancelled ? undefined : symbols)
      writeStored(key, next)
      if (cancelled) return
      setSeries(next.series)
      setFailed(!Object.values(next.series).some((s) => s.d.length))
      setLoading(false)
    })
    return () => {
      cancelled = true
      setLoading(false)
    }
  }, [key, userId, first, symbolKey, closedKey])

  // Devisenkurse je Tag für alle Fremdwährungen der Kurse und Buchungen (Pence laufen über GBP)
  const currencies = useMemo(() => {
    const all = [...relevant.map((t) => t.currency), ...Object.values(series ?? {}).map((s) => s.cur), base]
    const norm = all.map((c) => (c === 'GBX' || c === 'GBp' ? 'GBP' : c?.toUpperCase())).filter((c): c is string => !!c && c !== 'EUR' && /^[A-Z]{3}$/.test(c))
    return [...new Set(norm)].sort()
  }, [relevant, series, base])
  const fxHist = useFxHistory(first, currencies)

  const points = useMemo<HistPoint[] | null>(() => {
    // Erst mit den Devisenkursen rechnen, sonst spränge der Zeitraumgewinn, sobald sie da sind
    if (!series || !first || !fx || !txs || (currencies.length > 0 && !fxHist)) return null
    // Nur Werte aus den Buchungen: gemerkte Reihen gelöschter Buchungen brächten fremde Kurstage in die Kurve
    const used = new Set(symbolKey.split(','))
    const entries = Object.entries(series).filter(([s]) => used.has(s))
    const closes = Object.fromEntries(entries.map(([k, v]) => [k, v.d.map((date, i) => ({ date, close: v.c[i] }))]))
    const splits = Object.fromEntries(entries.map(([k, v]) => [k, v.sp]))
    const live = Object.fromEntries(Object.entries(quotes ?? {}).map(([s, q]) => [s, { price: q.price, currency: q.currency }]))
    // Währung: aktueller Kurs, sonst Kursdaten (auch für verkaufte Werte), sonst die der Transaktion
    const cur = (symbol: string, fallback: string) => quotes?.[symbol]?.currency ?? series[symbol]?.cur ?? fallback
    const hist = fxHist ?? {}
    return buildHistory(txsIn(txs, base, fx, hist), closes, rebaseFx(fx, base), cur, tradingDays(closes, first, today()), live, splits, methods, rebaseHistory(hist, base))
  }, [series, symbolKey, first, fx, txs, quotes, methods, fxHist, currencies, base])

  const fxPending = currencies.length > 0 && !fxHist && !!first
  // Buchungen und Kurse in der Währung des Verlaufs, für Dividenden und Index-Vergleich der Karte
  const money = useMemo(
    () => (fx && txs ? { base, txs: txsIn(txs, base, fx, fxHist ?? {}), fx: rebaseFx(fx, base), eurFx: fx, hist: fxHist ?? {} } : null),
    [base, fx, txs, fxHist],
  )
  return { points, first, loading: (loading || fxPending) && !points?.length, failed, empty: txs != null && !first, money }
}
