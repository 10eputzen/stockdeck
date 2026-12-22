import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import { useFxRates } from '../lib/useFxRates'
import { supabase, type Group, type Quote } from '../lib/supabase'
import { quoteIn } from '../portfolio/currency'

/** Anzeigewährung der Watchlist-Gruppen: Kurse umrechnen und die Wahl speichern. */
export function useGroupCurrency({
  groups,
  setGroups,
  setError,
  loadAll,
}: {
  groups: Group[]
  setGroups: Dispatch<SetStateAction<Group[]>>
  setError: (text: string) => void
  loadAll: () => unknown
}) {
  const { t } = useTranslation()
  const fx = useFxRates(groups.some((g) => g.currency))
  const currencyOf = useCallback((groupId: string | null | undefined) => groups.find((g) => g.id === groupId)?.currency ?? null, [groups])
  /** Kurs in der Gruppenwährung; `undefined` (Platzhalter), solange die Devisenkurse noch laden. */
  const convert = useCallback(
    (q: Quote | undefined, cur: string | null) => {
      if (!q || !cur || (q.currency ?? 'USD') === cur) return q
      return fx === undefined ? undefined : quoteIn(q, cur, fx)
    },
    [fx],
  )
  async function setCurrency(g: Group, currency: string | null) {
    setGroups((list) => list.map((x) => (x.id === g.id ? { ...x, currency } : x)))
    const { error } = await supabase.from('watchlist_groups').update({ currency }).eq('id', g.id)
    if (error) {
      setError(t('watchlist.errSave'))
      loadAll()
    }
  }
  return { currencyOf, convert, setCurrency }
}
