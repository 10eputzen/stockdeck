import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ASSET_CLASSES, type AssetClass, type Realization, type TaxYearSummary } from '../../supabase/functions/_shared/fifo.ts'
import { lang } from '../i18n'
import { useAmounts } from '../lib/amounts'
import { isoDate } from '../lib/format'
import type { PfParams } from '../lib/nav'
import type { Portfolio, Profile, Transaction } from '../lib/supabase'
import { Logo } from '../ui/Logo'
import { Sk } from '../ui/Skeleton'
import { perShare, pfDir as dirOf } from './format'
import { dividendsCsv, download, salesCsv, type TaxCsvLabels } from './taxExport'
import { TaxPrint } from './TaxPrint'
import { CLASS_ORDER, classesOf, defaultYear, FLAGS, foreignDepots, taxScope, taxYearList } from './taxView'
import { useTaxReport } from './useTaxReport'

type Data = { portfolios: Portfolio[]; txs: Transaction[]; fx: Record<string, number>; profiles: Record<string, Profile> }

/** Steuerreport: realisierte Gewinne nach FIFO je Jahr, Depot und Anlageklasse, mit CSV- und PDF-Export. */
export function TaxTab({
  userId,
  data,
  params,
  setParams,
  narrow,
  onToast,
}: {
  userId: string
  data?: Data
  params: PfParams
  setParams: (p: PfParams) => void
  narrow: boolean
  onToast: (text: string) => void
}) {
  const { t } = useTranslation()
  const { result, classes, setClass, error } = useTaxReport(userId, data?.txs, data?.fx)
  const years = useMemo(() => (result ? taxYearList(result) : []), [result])
  const year = params.y ? Number(params.y) : defaultYear(years)
  const order = useMemo(() => (data?.portfolios ?? []).map((p) => p.id), [data])
  const scope = useMemo(() => (result && year ? taxScope(result, year, params.pf, order) : null), [result, year, params.pf, order])
  const foreign = useMemo(() => foreignDepots(data?.txs ?? []), [data])
  const pfName = (id: string) => data?.portfolios.find((p) => p.id === id)?.name ?? '–'
  const clsLabel = (c: AssetClass) => t(`portfolio.tax.class_${c}`)
  const loading = !scope && !(result && years.length === 0)

  function exportCsv(kind: 'sales' | 'dividends') {
    if (!scope || !year) return
    const labels: TaxCsvLabels = {
      sales: t('portfolio.tax.csvSales', { returnObjects: true }) as string[],
      dividends: t('portfolio.tax.csvDividends', { returnObjects: true }) as string[],
      classes: Object.fromEntries(ASSET_CLASSES.map((c) => [c, clsLabel(c)])),
      flags: Object.fromEntries(FLAGS.map((f) => [f, t(`portfolio.tax.flag_${f}`)])),
    }
    const comma = lang === 'de'
    const text = kind === 'sales' ? salesCsv(scope.sales, pfName, labels, comma) : dividendsCsv(scope.dividends, pfName, labels, comma)
    const slug = params.pf ? pfName(params.pf).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : 'alle'
    download(`stockdeck-${kind === 'sales' ? t('portfolio.tax.fileSales') : t('portfolio.tax.fileDividends')}-${year}-${slug}.csv`, text)
    onToast(t('portfolio.exported', { count: kind === 'sales' ? scope.sales.length : scope.dividends.length }))
  }
  function printPdf() {
    const before = document.title
    // Der Dokumenttitel wird beim Speichern als PDF zum Dateinamen
    document.title = `${t('portfolio.tax.pdfFile')}-${year}${params.pf ? '-' + pfName(params.pf) : ''}`
    window.print()
    document.title = before
  }

  return (
    <div className="act tax">
      <div className="act-toolbar">
        <select aria-label={t('portfolio.activity.filterYear')} value={year ?? ''} disabled={!years.length} onChange={(e) => setParams({ ...params, y: e.target.value || undefined })}>
          {years.length === 0 && <option value="">{t('portfolio.activity.allYears')}</option>}
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select aria-label={t('portfolio.activity.filterDepot')} value={params.pf ?? ''} disabled={!data} onChange={(e) => setParams({ ...params, pf: e.target.value || undefined })}>
          <option value="">{t('portfolio.activity.allDepots')}</option>
          {(data?.portfolios ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="tax-actions">
          <button className="ghost" onClick={() => exportCsv('sales')} disabled={!scope?.sales.length}>
            {t('portfolio.tax.csvSalesBtn')}
          </button>
          <button className="ghost" onClick={() => exportCsv('dividends')} disabled={!scope?.dividends.length}>
            {t('portfolio.tax.csvDividendsBtn')}
          </button>
          <button className="primary" onClick={printPdf} disabled={!scope}>
            {t('portfolio.tax.pdfBtn')}
          </button>
        </span>
      </div>
      <p className="muted small tax-note">{t('portfolio.tax.disclaimer')}</p>
      {error && <p className="error small">{t('portfolio.tax.fxError')}</p>}
      {scope && scope.total.flagged > 0 && <p className="tax-warn small">{t('portfolio.tax.flagBanner', { count: scope.total.flagged })}</p>}

      <SummaryCard s={scope?.total} clsLabel={clsLabel} />

      {result && years.length === 0 && (
        <div className="mcard pf-empty">
          <p>{t('portfolio.tax.empty')}</p>
        </div>
      )}
      {loading && (
        <div className="watch pf-list">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="row stock pf-row">
              <Sk w="60%" />
            </div>
          ))}
        </div>
      )}
      {scope?.depots.map((d) => (
        <DepotBlock
          key={d.portfolio_id}
          d={d}
          name={pfName(d.portfolio_id)}
          foreign={foreign.has(d.portfolio_id)}
          sales={scope.sales.filter((s) => s.portfolio_id === d.portfolio_id)}
          dividends={scope.dividends.filter((x) => x.portfolio_id === d.portfolio_id)}
          narrow={narrow}
          profiles={data?.profiles ?? {}}
          own={classes ?? {}}
          clsLabel={clsLabel}
          onClass={async (sym, c) => {
            if (!(await setClass(sym, c))) onToast(t('portfolio.tax.classError'))
          }}
        />
      ))}
      {scope && year && (
        <TaxPrint year={year} scope={scope} pfName={pfName} foreign={foreign} clsLabel={clsLabel} depotFilter={params.pf ? pfName(params.pf) : null} />
      )}
    </div>
  )
}

function SummaryCard({ s, clsLabel }: { s?: TaxYearSummary; clsLabel: (c: AssetClass) => string }) {
  const { t } = useTranslation()
  const { eur, eurSigned } = useAmounts()
  if (!s)
    return (
      <div className="mcard tax-sum" aria-busy="true">
        <Sk w="50%" />
      </div>
    )
  const cls = classesOf(s)
  return (
    <div className="mcard tax-sum">
      <table className="tax-table">
        <thead>
          <tr>
            <th>{t('portfolio.tax.colClass')}</th>
            <th className="num">{t('portfolio.activity.sumGains')}</th>
            <th className="num">{t('portfolio.activity.sumLosses')}</th>
            <th className="num">{t('portfolio.activity.sumNet')}</th>
            <th className="num">{t('portfolio.activity.sumSales')}</th>
          </tr>
        </thead>
        <tbody>
          {cls.length === 0 && (
            <tr>
              <td colSpan={5} className="muted">
                {t('portfolio.tax.noSales')}
              </td>
            </tr>
          )}
          {cls.map((c) => {
            const x = s.classes[c]!
            return (
              <tr key={c}>
                <td>
                  {clsLabel(c)}
                  {c === 'crypto' && x.tax_free !== 0 && <span className="muted small"> · {t('portfolio.tax.taxFree')} {eurSigned.format(x.tax_free)}</span>}
                </td>
                <td className="num up">{eurSigned.format(x.gains)}</td>
                <td className="num down">{eurSigned.format(x.losses)}</td>
                <td className={`num ${dirOf(x.net)}`}>{eurSigned.format(x.net)}</td>
                <td className="num">{x.sales}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="tax-facts">
        <span>
          <span className="lbl">{t('portfolio.tax.dividendsGross')}</span> <span className="num">{eur.format(s.dividends.gross)}</span>
        </span>
        <span>
          <span className="lbl">{t('portfolio.tax.taxesWithheld')}</span> <span className="num">{eur.format(s.taxes_withheld)}</span>
        </span>
        <span>
          <span className="lbl">{t('portfolio.tax.feeBookings')}</span> <span className="num">{eur.format(s.fees)}</span>
        </span>
      </div>
    </div>
  )
}

function DepotBlock({
  d,
  name,
  foreign,
  sales,
  dividends,
  narrow,
  profiles,
  own,
  clsLabel,
  onClass,
}: {
  d: TaxYearSummary
  name: string
  foreign: boolean
  sales: Realization[]
  dividends: { date: string; symbol: string; name: string | null; gross_eur: number; taxes_eur: number; net_eur: number; tx_id: string | null }[]
  narrow: boolean
  profiles: Record<string, Profile>
  own: Record<string, AssetClass>
  clsLabel: (c: AssetClass) => string
  onClass: (symbol: string, c: AssetClass | null) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<string | null>(null)
  const { eur, eurSigned, qtyExact } = useAmounts()
  const net = Object.values(d.classes).reduce((s, c) => s + (c?.net ?? 0), 0)
  return (
    <div className="watch pf-list tax-depot">
      <div className="grouphead pf-head">
        <span className="groupname static grow">
          {name}
          {foreign && <span className="badge tax-badge" title={t('portfolio.tax.foreignTip')}>{t('portfolio.tax.foreign')}</span>}
        </span>
        <span className={`num pf-headval ${dirOf(net)}`}>{eurSigned.format(net)}</span>
      </div>
      {CLASS_ORDER.filter((c) => d.classes[c]).map((c) => {
        const rows = sales.filter((s) => s.asset_class === c)
        const sum = d.classes[c]!
        return (
          <Fragment key={c}>
            <div className="tax-sub">
              <span>{clsLabel(c)}</span>
              <span className={`num ${dirOf(sum.net)}`}>{eurSigned.format(sum.net)}</span>
            </div>
            {!narrow && (
              <div className="row head tax-row" aria-hidden="true">
                <span />
                <span>{t('portfolio.colDate')}</span>
                <span>{t('portfolio.colSecurity')}</span>
                <span className="num">{t('portfolio.colShares')}</span>
                <span className="num">{t('portfolio.tax.colProceeds')}</span>
                <span className="num">{t('portfolio.tax.colCostShort')}</span>
                <span className="num">{t('portfolio.tax.colGain')}</span>
                <span className="num">{t('portfolio.tax.colTaxes')}</span>
              </div>
            )}
            {rows.map((s, i) => {
              const key = `${s.sell_tx_id ?? i}`
              const isOpen = open === key
              const toggle = () => setOpen(isOpen ? null : key)
              const flags = s.flags.length > 0 && (
                <span className="badge tax-flag" title={s.flags.map((f) => t(`portfolio.tax.flag_${f}`)).join('\n')}>
                  {t('portfolio.tax.check')}
                </span>
              )
              return (
                <Fragment key={key}>
                  {narrow ? (
                    <div className="row m stock pf-mrow" role="button" tabIndex={0} aria-expanded={isOpen} onClick={toggle} onKeyDown={(e) => e.key === 'Enter' && toggle()}>
                      <Logo symbol={s.symbol} url={profiles[s.symbol]?.logo_url} size={36} />
                      <span className="mstack">
                        <span className="sym ellipsis">
                          {s.name ?? s.symbol} {flags}
                        </span>
                        <span className="muted small ellipsis">
                          {isoDate(s.sale_date)} · {qtyExact.format(s.quantity)} · {eur.format(s.proceeds_eur)}
                        </span>
                      </span>
                      <span className="mright num">
                        <span className={`pill ${dirOf(s.gain_eur + s.gain_tax_free_eur)}`}>{eurSigned.format(s.gain_eur + s.gain_tax_free_eur)}</span>
                      </span>
                    </div>
                  ) : (
                    <div className="row stock pf-row tax-row" role="button" tabIndex={0} aria-expanded={isOpen} onClick={toggle} onKeyDown={(e) => e.key === 'Enter' && toggle()}>
                      <Logo symbol={s.symbol} url={profiles[s.symbol]?.logo_url} />
                      <span className="cell">{isoDate(s.sale_date)}</span>
                      <span className="cell act-sec">
                        <span className="sym">{s.name ?? s.symbol}</span>
                        <span className="muted ellipsis">{s.isin ?? s.symbol}</span>
                        {flags}
                      </span>
                      <span className="cell num">{qtyExact.format(s.quantity)}</span>
                      <span className="cell num">{eur.format(s.proceeds_eur)}</span>
                      <span className="cell num">{eur.format(s.cost_eur)}</span>
                      <span className={`cell num ${dirOf(s.gain_eur + s.gain_tax_free_eur)}`}>{eurSigned.format(s.gain_eur + s.gain_tax_free_eur)}</span>
                      <span className="cell num muted">{s.taxes_withheld_eur ? eur.format(s.taxes_withheld_eur) : '–'}</span>
                    </div>
                  )}
                  {isOpen && (
                    <div className="tax-detail">
                      <table className="tax-table tax-lots">
                        <thead>
                          <tr>
                            <th></th>
                            <th>{t('portfolio.colDate')}</th>
                            <th className="num">{t('portfolio.colShares')}</th>
                            <th className="num">{t('portfolio.tax.colPrice')}</th>
                            <th className="num">{t('portfolio.tax.colFees')}</th>
                            <th className="num">{t('portfolio.tax.colAmount')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>{t('portfolio.tax.rowSell')}</td>
                            <td>{isoDate(s.sale_date)}</td>
                            <td className="num">{qtyExact.format(s.quantity)}</td>
                            <td className="num">{s.quantity > 0 ? perShare.format((s.proceeds_eur + s.fees_eur) / s.quantity) : '–'}</td>
                            <td className="num" data-label={t('portfolio.tax.colFees')}>{s.fees_eur ? eur.format(s.fees_eur) : '–'}</td>
                            <td className="num">{eur.format(s.proceeds_eur)}</td>
                          </tr>
                          {s.lots.map((l, j) => (
                            <tr key={j}>
                              <td>{t('portfolio.tax.rowBuy')}</td>
                              <td>
                                {isoDate(l.date)}
                                {l.tax_free && <span className="muted small"> · {t('portfolio.tax.taxFree')}</span>}
                              </td>
                              <td className="num">{qtyExact.format(l.quantity)}</td>
                              <td className="num">{l.quantity > 0 ? perShare.format(l.cost_eur / l.quantity) : '–'}</td>
                              <td className="num muted" data-label={t('portfolio.tax.colFees')}>{t('portfolio.tax.feesIncluded')}</td>
                              <td className="num">{eur.format(-l.cost_eur)}</td>
                            </tr>
                          ))}
                          <tr className="tax-total">
                            <td colSpan={5}>{t('portfolio.tax.colGain')}</td>
                            <td className="num">{eurSigned.format(s.gain_eur + s.gain_tax_free_eur)}</td>
                          </tr>
                        </tbody>
                      </table>
                      {s.flags.map((f) => (
                        <p key={f} className="small tax-warn">
                          {t(`portfolio.tax.flag_${f}`)}
                        </p>
                      ))}
                      <label className="small tax-cls">
                        {t('portfolio.tax.classLabel', { symbol: s.symbol })}{' '}
                        <select value={own[s.symbol] ?? ''} onChange={(e) => onClass(s.symbol, (e.target.value || null) as AssetClass | null)}>
                          <option value="">{t('portfolio.tax.classAuto', { cls: clsLabel(s.asset_class) })}</option>
                          {ASSET_CLASSES.map((c) => (
                            <option key={c} value={c}>
                              {clsLabel(c)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </Fragment>
              )
            })}
          </Fragment>
        )
      })}
      {dividends.length > 0 && (
        <>
          <div className="tax-sub">
            <span>{t('portfolio.tax.dividends')}</span>
            <span className="num">{eur.format(d.dividends.gross)}</span>
          </div>
          {dividends.map((x, i) => (
            <div key={x.tx_id ?? i} className="row stock pf-row tax-divrow">
              <span className="cell">{isoDate(x.date)}</span>
              <span className="cell ellipsis">{x.name ?? x.symbol}</span>
              <span className="cell num">{eur.format(x.gross_eur)}</span>
              <span className="cell num muted">{x.taxes_eur ? `−${eur.format(x.taxes_eur)}` : '–'}</span>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
