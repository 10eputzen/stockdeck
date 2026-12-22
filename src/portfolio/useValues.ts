import { useMemo } from 'react'
import { dayKey, startOfToday, type CostMethods, type FxRates, type PriceInfo, type Tx } from '../../supabase/functions/_shared/positions.ts'
import { displayCurrency, valuateAll, type DisplayCurrency } from './currency'
import { useFxHistory } from './useHistory'

const norm = (c: string) => (c === 'GBX' || c === 'GBp' ? 'GBP' : c)

/**
 * `valuateAll` samt der nötigen Devisen-Tageskurse: nur, wenn eine Rechnung nicht in Euro läuft und Buchungen in
 * anderer Währung enthält. `pending`: Depots, deren Einstand und Gewinn noch auf diese Kurse warten.
 */
export function useValues({
  txs,
  quotes,
  fx,
  total,
  depots,
  methods,
  live,
}: {
  txs?: Tx[]
  quotes?: Record<string, PriceInfo | undefined>
  fx?: FxRates
  total: string
  depots: { id: string; currency?: string | null }[]
  methods?: CostMethods
  /** Mit „Heute“-Rechnung (Depotseite) */
  live?: boolean
}) {
  const totalCur: DisplayCurrency = fx ? displayCurrency(total, fx) : 'EUR'
  const need = useMemo(() => {
    const foreign = (base: DisplayCurrency, depot?: string) =>
      base !== 'EUR' && !!txs?.some((t) => (depot == null || t.portfolio_id === depot) && t.currency !== base)
    const ids = fx ? depots.filter((d) => foreign(displayCurrency(d.currency, fx), d.id)).map((d) => d.id) : []
    return { total: foreign(totalCur), ids }
  }, [txs, fx, depots, totalCur])
  const wanted = need.total || need.ids.length > 0
  const from = wanted ? (txs ?? []).reduce<string | null>((m, t) => (m == null || t.date < m ? t.date : m), null) : null
  const currencies = useMemo(() => {
    if (!wanted) return []
    const all = [...(txs ?? []).map((t) => norm(t.currency)), 'USD']
    return [...new Set(all.filter((c) => c !== 'EUR' && /^[A-Z]{3}$/.test(c)))].sort()
  }, [wanted, txs])
  const hist = useFxHistory(from, currencies)
  const view = useMemo(
    () =>
      txs && quotes && fx
        ? valuateAll({ txs, quotes, fx, hist: hist ?? {}, total: totalCur, depots, methods, today: live ? dayKey(new Date()) : undefined, dayStart: live ? startOfToday() : undefined })
        : null,
    [txs, quotes, fx, hist, totalCur, depots, methods, live],
  )
  const waiting = wanted && !hist
  return { view, total: totalCur, totalPending: waiting && need.total, pending: new Set(waiting ? need.ids : []) }
}
