import { useTranslation } from 'react-i18next'
import type { PfParams } from '../lib/nav'
import type { Portfolio } from '../lib/supabase'
import { TYPE_FILTERS } from './activityFilter'

/** Filter für Depot, Jahr, Typ und Text; die Werte stehen in der Adresse. */
export function ActivityToolbar({
  portfolios,
  years,
  params,
  setParams,
  disabled,
  onNew,
}: {
  portfolios: Portfolio[]
  years: string[]
  params: PfParams
  setParams: (p: PfParams) => void
  disabled: boolean
  onNew: () => void
}) {
  const { t } = useTranslation()
  const set = (k: keyof PfParams) => (v: string) => setParams({ ...params, [k]: v || undefined })
  const field = (k: keyof PfParams, label: string, all: string, options: [string, string][]) => (
    <select aria-label={label} value={params[k] ?? ''} disabled={disabled} onChange={(e) => set(k)(e.target.value)}>
      <option value="">{all}</option>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  )
  return (
    <div className="act-toolbar">
      {field('pf', t('portfolio.activity.filterDepot'), t('portfolio.activity.allDepots'), portfolios.map((p) => [p.id, p.archived ? `${p.name} (${t('portfolio.archivedTag')})` : p.name]))}
      {field('y', t('portfolio.activity.filterYear'), t('portfolio.activity.allYears'), years.map((y) => [y, y]))}
      {field(
        't',
        t('portfolio.activity.filterType'),
        t('portfolio.activity.allTypes'),
        TYPE_FILTERS.map((f) => [f, t(`portfolio.activity.type_${f}`)]),
      )}
      <input
        type="search"
        className="act-search"
        aria-label={t('portfolio.activity.search')}
        placeholder={t('portfolio.activity.search')}
        value={params.q ?? ''}
        disabled={disabled}
        onChange={(e) => set('q')(e.target.value)}
      />
      <button className="ghost act-new" onClick={onNew} disabled={disabled}>
        {t('portfolio.addTxShort')}
      </button>
    </div>
  )
}
