import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ClosedPosition } from '../../supabase/functions/_shared/positions.ts'
import { useAmounts } from '../lib/amounts'
import { isoDate } from '../lib/format'
import type { PfParams } from '../lib/nav'
import { filterClosed, type NameOf } from './activityFilter'
import { pfDir as dirOf } from './format'

/** Aufklappbare Liste der geschlossenen Positionen; Umbuchungen zwischen Depots gedämpft ohne Ergebnis. */
export function ClosedPositions({
  closed,
  params,
  nameOf,
  pfName,
  oneDepot,
}: {
  closed: ClosedPosition[]
  params: PfParams
  nameOf: NameOf
  pfName: Map<string, string>
  oneDepot: boolean
}) {
  const { t } = useTranslation()
  const { eur, eurSigned } = useAmounts()
  const [open, setOpen] = useState(false)
  const rows = filterClosed(closed, params, nameOf)
  return (
    <div className="mcard act-closed">
      <button className="act-closed-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="grow">{t('portfolio.activity.closedTitle')}</span>
        <span className="muted small">{rows.length}</span>
      </button>
      {open &&
        (rows.length === 0 ? (
          <p className="muted small pf-none">{t('portfolio.activity.closedNone')}</p>
        ) : (
          <div className="txtable-wrap">
            <table className="txtable">
              <thead>
                <tr>
                  <th>{t('portfolio.colSecurity')}</th>
                  {!oneDepot && <th className="hide-sm">{t('portfolio.colDepot')}</th>}
                  <th>{t('portfolio.activity.colPeriod')}</th>
                  <th className="num">{t('portfolio.activity.colRealized')}</th>
                  <th className="num hide-sm">{t('portfolio.activity.sumDividends')}</th>
                  <th className="num hide-sm">{t('portfolio.activity.colTotal')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const moved = c.ended_by === 'transfer_out'
                  return (
                    <tr key={`${c.portfolio_id}|${c.symbol}|${c.closed}`} className={moved ? 'muted' : ''}>
                      <td>
                        <span className="sym">{c.symbol}</span> <span className="muted">{nameOf(c.symbol, c.name) !== c.symbol ? nameOf(c.symbol, c.name) : ''}</span>
                      </td>
                      {!oneDepot && <td className="hide-sm">{pfName.get(c.portfolio_id)}</td>}
                      <td>
                        {isoDate(c.opened)} – {isoDate(c.closed)}
                      </td>
                      {moved ? (
                        <td className="num" colSpan={3}>
                          {t('portfolio.activity.transferred')}
                        </td>
                      ) : (
                        <>
                          <td className={`num ${dirOf(c.realized)}`}>{eurSigned.format(c.realized)}</td>
                          <td className="num hide-sm">{eur.format(c.dividends)}</td>
                          <td className={`num hide-sm ${dirOf(c.realized + c.dividends)}`}>{eurSigned.format(c.realized + c.dividends)}</td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ))}
    </div>
  )
}
