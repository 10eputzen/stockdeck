import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetClass, TaxYearSummary } from '../../supabase/functions/_shared/fifo.ts'
import { eur, eurSigned, isoDate } from '../lib/format'
import { perShare, qtyExact } from './format'
import { CLASS_ORDER, classesOf, type TaxScope } from './taxView'

/**
 * Drucklayout des Steuerreports (nur beim Drucken sichtbar, „Als PDF speichern“ ergibt die Datei
 * für den Steuerberater): Deckblatt mit Summen je Depot und Verlusttopf, danach jeder Verkauf.
 */
export function TaxPrint({
  year,
  scope,
  pfName,
  foreign,
  clsLabel,
  depotFilter,
}: {
  year: number
  scope: TaxScope
  pfName: (id: string) => string
  foreign: Set<string>
  clsLabel: (c: AssetClass) => string
  depotFilter: string | null
}) {
  const { t } = useTranslation()
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  return (
    <div className="tax-print" aria-hidden="true">
      <header className="tp-cover">
        <h1>{t('portfolio.tax.pdfTitle', { year })}</h1>
        <p>
          {t('portfolio.tax.pdfScope')}: {depotFilter ?? scope.depots.map((d) => pfName(d.portfolio_id)).join(', ')}
        </p>
        <p>
          {t('portfolio.tax.pdfCreated')}: {isoDate(today)} · {t('portfolio.tax.pdfMethod')}
        </p>
        <p className="tp-note">{t('portfolio.tax.disclaimer')}</p>
      </header>

      <h2>{t('portfolio.tax.pdfOverview')}</h2>
      {scope.depots.map((d) => (
        <section key={d.portfolio_id} className="tp-block">
          <h3>
            {pfName(d.portfolio_id)}
            {foreign.has(d.portfolio_id) && <span className="tp-foreign"> · {t('portfolio.tax.foreignTip')}</span>}
          </h3>
          <SumTable s={d} clsLabel={clsLabel} />
        </section>
      ))}
      {scope.depots.length > 1 && (
        <section className="tp-block">
          <h3>{t('portfolio.tax.pdfAllDepots')}</h3>
          <SumTable s={scope.total} clsLabel={clsLabel} />
        </section>
      )}
      {scope.total.flagged > 0 && <p className="tp-note">{t('portfolio.tax.flagBanner', { count: scope.total.flagged })}</p>}

      {scope.depots.map((d) => {
        const sales = scope.sales.filter((s) => s.portfolio_id === d.portfolio_id)
        const divs = scope.dividends.filter((x) => x.portfolio_id === d.portfolio_id)
        return (
          <section key={d.portfolio_id} className="tp-detail">
            <h2>
              {t('portfolio.tax.pdfSales')} · {pfName(d.portfolio_id)}
            </h2>
            {CLASS_ORDER.filter((c) => sales.some((s) => s.asset_class === c)).map((c) => (
              <table key={c} className="tp-table">
                <caption>{clsLabel(c)}</caption>
                <thead>
                  <tr>
                    <th>{t('portfolio.colDate')}</th>
                    <th>{t('portfolio.colSecurity')}</th>
                    <th>ISIN</th>
                    <th className="num">{t('portfolio.colShares')}</th>
                    <th className="num">{t('portfolio.tax.colProceeds')}</th>
                    <th className="num">{t('portfolio.tax.colCost')}</th>
                    <th className="num">{t('portfolio.tax.colGain')}</th>
                    <th className="num">{t('portfolio.tax.colTaxes')}</th>
                    <th>{t('portfolio.tax.colLots')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sales
                    .filter((s) => s.asset_class === c)
                    .map((s, i) => (
                      <tr key={s.sell_tx_id ?? i}>
                        <td>{isoDate(s.sale_date)}</td>
                        <td>
                          {s.name ?? s.symbol}
                          {s.flags.length > 0 && ' *'}
                        </td>
                        <td>{s.isin ?? ''}</td>
                        <td className="num">{qtyExact.format(s.quantity)}</td>
                        <td className="num">
                          {eur.format(s.proceeds_eur)}
                          {s.quantity > 0 && <div className="tp-sub">{perShare.format(s.proceeds_eur / s.quantity)} / {t('portfolio.tax.perShareShort')}</div>}
                        </td>
                        <td className="num">{eur.format(s.cost_eur)}</td>
                        <td className="num">
                          {eurSigned.format(s.gain_eur)}
                          {s.gain_tax_free_eur !== 0 && ` (+${t('portfolio.tax.taxFree')} ${eurSigned.format(s.gain_tax_free_eur)})`}
                        </td>
                        <td className="num">{s.taxes_withheld_eur ? eur.format(s.taxes_withheld_eur) : ''}</td>
                        <td className="tp-lots">{s.lots.map((l) => `${isoDate(l.date)}: ${qtyExact.format(l.quantity)} × ${l.quantity > 0 ? perShare.format(l.cost_eur / l.quantity) : '–'} = ${eur.format(l.cost_eur)}`).join('; ')}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ))}
            {divs.length > 0 && (
              <table className="tp-table">
                <caption>{t('portfolio.tax.dividends')}</caption>
                <thead>
                  <tr>
                    <th>{t('portfolio.colDate')}</th>
                    <th>{t('portfolio.colSecurity')}</th>
                    <th>ISIN</th>
                    <th className="num">{t('portfolio.tax.gross')}</th>
                    <th className="num">{t('portfolio.tax.colTaxes')}</th>
                    <th className="num">{t('portfolio.tax.net')}</th>
                  </tr>
                </thead>
                <tbody>
                  {divs.map((x, i) => (
                    <tr key={x.tx_id ?? i}>
                      <td>{isoDate(x.date)}</td>
                      <td>{x.name ?? x.symbol}</td>
                      <td>{x.isin ?? ''}</td>
                      <td className="num">{eur.format(x.gross_eur)}</td>
                      <td className="num">{eur.format(x.taxes_eur)}</td>
                      <td className="num">{eur.format(x.net_eur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )
      })}
      <footer className="tp-note">{t('portfolio.tax.pdfFootnote')}</footer>
    </div>
  )
}

function SumTable({ s, clsLabel }: { s: TaxYearSummary; clsLabel: (c: AssetClass) => string }) {
  const { t } = useTranslation()
  return (
    <table className="tp-table">
      <thead>
        <tr>
          <th>{t('portfolio.tax.colClass')}</th>
          <th className="num">{t('portfolio.activity.sumGains')}</th>
          <th className="num">{t('portfolio.activity.sumLosses')}</th>
          <th className="num">{t('portfolio.activity.sumNet')}</th>
          <th className="num">{t('portfolio.tax.colTaxes')}</th>
        </tr>
      </thead>
      <tbody>
        {classesOf(s).map((c) => {
          const x = s.classes[c]!
          return (
            <tr key={c}>
              <td>
                {clsLabel(c)}
                {c === 'crypto' && x.tax_free !== 0 && ` (${t('portfolio.tax.taxFree')} ${eurSigned.format(x.tax_free)})`}
              </td>
              <td className="num">{eurSigned.format(x.gains)}</td>
              <td className="num">{eurSigned.format(x.losses)}</td>
              <td className="num">{eurSigned.format(x.net)}</td>
              <td className="num">{eur.format(x.taxes_withheld)}</td>
            </tr>
          )
        })}
        <tr>
          <td>{t('portfolio.tax.dividends')}</td>
          <td className="num">{eur.format(s.dividends.gross)}</td>
          <td />
          <td className="num">{eur.format(s.dividends.net)}</td>
          <td className="num">{eur.format(s.dividends.taxes)}</td>
        </tr>
        <tr className="tp-sum">
          <td>{t('portfolio.tax.taxesWithheld')}</td>
          <td colSpan={3} />
          <td className="num">{eur.format(s.taxes_withheld)}</td>
        </tr>
      </tbody>
      {s.fees > 0 && (
        <tfoot>
          <tr>
            <td colSpan={5}>
              {t('portfolio.tax.feeBookings')}: {eur.format(s.fees)}
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  )
}
