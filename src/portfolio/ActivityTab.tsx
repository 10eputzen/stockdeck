import type React from 'react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { activity, costMethodsOf, eventAmount, summarize, type TxEvent } from '../../supabase/functions/_shared/positions.ts'
import { amounts, isTotalPrice, useAmounts } from '../lib/amounts'
import { isoDate, pct, price } from '../lib/format'
import type { PfParams } from '../lib/nav'
import type { Portfolio, Profile, Transaction } from '../lib/supabase'
import { TX_LABEL } from '../lib/txLabels'
import { TxDialog } from '../TxDialog'
import { Logo } from '../ui/Logo'
import { Sk } from '../ui/Skeleton'
import { useRevealToEdit } from '../ui/useRevealToEdit'
import { ActivityToolbar } from './ActivityToolbar'
import { filterEvents, hasFilter, heldLabel, yearOf, type NameOf } from './activityFilter'
import { ClosedPositions } from './ClosedPositions'
import { pfDir as dirOf, qtyExact as ratio } from './format'

const PAGE = 200

type Data = { portfolios: Portfolio[]; txs: Transaction[]; fx: Record<string, number>; profiles: Record<string, Profile> }

/** Alle Buchungen aller Depots mit Ergebnis je Verkauf; Antippen öffnet den Bearbeiten-Dialog. */
export function ActivityTab({
  data,
  params,
  setParams,
  narrow,
  onSaved,
  onImport,
}: {
  data?: Data
  params: PfParams
  setParams: (p: PfParams) => void
  narrow: boolean
  onSaved: (text: string) => void
  onImport: () => void
}) {
  const { t } = useTranslation()
  const { eur, eurSigned } = useAmounts()
  const reveal = useRevealToEdit()
  const [dialog, setDialog] = useState<null | 'new' | Transaction>(null)
  const [shown, setShown] = useState({ key: '', n: PAGE })
  const act = useMemo(() => (data ? activity(data.txs, data.fx, costMethodsOf(data.portfolios)) : null), [data])
  const names = useMemo(() => {
    const m = new Map<string, string>()
    for (const tx of data?.txs ?? []) if (tx.name) m.set(tx.symbol, tx.name)
    return m
  }, [data])
  const nameOf: NameOf = (symbol, own) => own ?? names.get(symbol) ?? data?.profiles[symbol]?.name ?? symbol
  const pfName = useMemo(() => new Map((data?.portfolios ?? []).map((p) => [p.id, p.name])), [data])
  const events = useMemo(() => (act ? filterEvents(act.events, params, nameOf) : []), [act, params]) // eslint-disable-line react-hooks/exhaustive-deps
  const sum = useMemo(() => (data ? summarize(events, data.fx) : null), [events, data])
  const years = useMemo(() => [...new Set((act?.events ?? []).map((e) => yearOf(e.tx.date)))].sort().reverse(), [act])
  const key = JSON.stringify(params)
  const limit = shown.key === key ? shown.n : PAGE
  const visible = events.slice(0, limit)
  const oneDepot = !!params.pf
  const total = data?.txs.length ?? 0
  const units = { d: t('portfolio.activity.unitD'), m: t('portfolio.activity.unitM'), y: t('portfolio.activity.unitY') }
  const saved = (text: string) => {
    setDialog(null)
    onSaved(text)
  }

  return (
    <div className="act">
      <ActivityToolbar
        portfolios={data?.portfolios ?? []}
        years={years}
        params={params}
        setParams={setParams}
        disabled={!data}
        onNew={() => setDialog('new')}
      />
      <div className="pf-totals act-sum mcard" aria-busy={!sum}>
        <Stat label={t('portfolio.activity.sumGains')} value={sum && eurSigned.format(sum.gains)} dir={sum && dirOf(sum.gains)} />
        <Stat label={t('portfolio.activity.sumLosses')} value={sum && eurSigned.format(sum.losses)} dir={sum && dirOf(sum.losses)} />
        <Stat label={t('portfolio.activity.sumNet')} value={sum && eurSigned.format(sum.net)} dir={sum && dirOf(sum.net)} />
        <Stat label={t('portfolio.activity.sumDividends')} value={sum && eur.format(sum.dividends)} />
        <Stat label={t('portfolio.activity.sumFees')} value={sum && eur.format(sum.fees)} />
        <Stat label={t('portfolio.activity.sumSales')} value={sum && String(sum.sales)} />
      </div>

      {data && total === 0 ? (
        <div className="mcard pf-empty">
          <p>{t('portfolio.activity.empty')}</p>
          <div className="tools">
            <button className="primary" onClick={() => setDialog('new')}>
              {t('portfolio.addTxShort')}
            </button>
            <button className="ghost" onClick={onImport}>
              {t('portfolio.import')}
            </button>
          </div>
        </div>
      ) : (
        <div className="watch pf-list act-list">
          {!narrow && (
            <div className={`row head act-row ${oneDepot ? 'nopf' : ''}`} aria-hidden="true">
              <span />
              <span>{t('portfolio.colDate')}</span>
              <span>{t('portfolio.colSecurity')}</span>
              <span>{t('portfolio.colType')}</span>
              {!oneDepot && <span>{t('portfolio.colDepot')}</span>}
              <span className="num">{t('portfolio.colShares')}</span>
              <span className="num">{t('portfolio.colPrice')}</span>
              <span className="num">{t('portfolio.activity.colAmount')}</span>
              <span className="num">{t('portfolio.activity.colRealized')}</span>
              <span className="num">{t('portfolio.activity.colHeld')}</span>
            </div>
          )}
          {!data &&
            Array.from({ length: 6 }, (_, i) => <ActRow key={i} narrow={narrow} oneDepot={oneDepot} />)}
          {data &&
            visible.map((e) => (
              <ActRow
                key={e.tx.id ?? `${e.tx.date}${e.tx.symbol}${e.tx.created_at}`}
                e={e}
                narrow={narrow}
                oneDepot={oneDepot}
                name={nameOf(e.tx.symbol, e.tx.name)}
                depot={pfName.get(e.tx.portfolio_id)}
                logo={data.profiles[e.tx.symbol]?.logo_url}
                fx={data.fx}
                units={units}
                onOpen={() => reveal(() => setDialog(e.tx as Transaction))}
              />
            ))}
          {data && events.length === 0 && (
            <p className="muted small pf-none">
              {t('portfolio.activity.noMatch')}{' '}
              {hasFilter(params) && (
                <button className="linkbtn" onClick={() => setParams({})}>
                  {t('portfolio.activity.resetFilter')}
                </button>
              )}
            </p>
          )}
        </div>
      )}
      {data && events.length > limit && (
        <button className="ghost act-more" onClick={() => setShown({ key, n: limit + PAGE })}>
          {t('portfolio.activity.showMore', { count: events.length - limit })}
        </button>
      )}
      {data && act && total > 0 && <ClosedPositions closed={act.closed} params={params} nameOf={nameOf} pfName={pfName} oneDepot={oneDepot} />}

      {dialog && data && (
        <TxDialog
          portfolios={data.portfolios.filter((p) => !p.archived || (dialog !== 'new' && p.id === dialog.portfolio_id))}
          tx={dialog === 'new' ? undefined : dialog}
          defaultPortfolio={params.pf}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      )}
    </div>
  )
}

function Stat({ label, value, dir }: { label: string; value?: string | null; dir?: string | null }) {
  return (
    <div>
      <span className="lbl">{label}</span>
      <span className={`num ${dir ?? ''}`}>{value ?? <Sk w={80} />}</span>
    </div>
  )
}

function ActRow({
  e,
  narrow,
  oneDepot,
  name,
  depot,
  logo,
  fx,
  units,
  onOpen,
}: {
  e?: TxEvent
  narrow: boolean
  oneDepot: boolean
  name?: string
  depot?: string
  logo?: string | null
  fx?: Record<string, number>
  units?: { d: string; m: string; y: string }
  onOpen?: () => void
}) {
  const { t } = useTranslation()
  const { eur, eurSigned, qtyExact, hidden } = useAmounts()
  const tx = e?.tx
  const amount = e && fx ? eventAmount(e, fx) : null
  const isSell = tx?.type === 'sell'
  const held = isSell && e?.held_days != null && units ? heldLabel(e.held_days, units) : null
  const open = (ev: { key?: string } | React.MouseEvent) => {
    if ('key' in ev && ev.key && ev.key !== 'Enter') return
    onOpen?.()
  }
  const qtyText = tx && tx.type !== 'dividend' && tx.type !== 'fee' ? (tx.type === 'split' ? `1:${ratio.format(tx.quantity)}` : qtyExact.format(tx.quantity)) : ''
  const result =
    isSell && e?.realized != null && Number.isFinite(e.realized) ? (
      hidden && e.realized_pct != null ? (
        pct.format(e.realized_pct)
      ) : (
      <>
        {eurSigned.format(e.realized)}
        {e.realized_pct != null && <span className="small act-pct">{pct.format(e.realized_pct)}</span>}
      </>
      )
    ) : (
      '–'
    )
  const closedBadge = e?.closes && tx?.type === 'sell' && <span className="badge act-badge">{t('portfolio.activity.closedBadge')}</span>

  if (narrow)
    return (
      <div className="row m stock pf-mrow" role={tx ? 'button' : undefined} tabIndex={tx ? 0 : -1} onClick={open} onKeyDown={open} aria-label={name}>
        {tx ? <Logo symbol={tx.symbol} url={logo} size={36} /> : <span className="logo lg sk" />}
        <span className="mstack">
          <span className="sym ellipsis">{tx ? name : <Sk w={90} />} {closedBadge}</span>
          <span className="muted small ellipsis">
            {tx ? [isoDate(tx.date), TX_LABEL[tx.type], oneDepot ? null : depot].filter(Boolean).join(' · ') : <Sk w="70%" />}
          </span>
        </span>
        <span className="mright num">
          <span className="mprice">{tx ? (amount == null ? '–' : eur.format(amount)) : <Sk w={64} />}</span>
          {tx ? (
            isSell && e?.realized != null && Number.isFinite(e.realized) ? (
              <span className={`pill ${dirOf(e.realized)}`}>{hidden && e.realized_pct != null ? pct.format(e.realized_pct) : eurSigned.format(e.realized)}</span>
            ) : (
              <span className="small">&nbsp;</span>
            )
          ) : (
            <Sk w={72} />
          )}
        </span>
      </div>
    )
  return (
    <div className={`row stock pf-row act-row ${oneDepot ? 'nopf' : ''}`} role={tx ? 'button' : undefined} tabIndex={tx ? 0 : -1} onClick={open} onKeyDown={open} aria-label={name}>
      {tx ? <Logo symbol={tx.symbol} url={logo} /> : <span className="logo sk" />}
      <span className="cell">{tx ? isoDate(tx.date) : <Sk w={70} />}</span>
      <span className="cell act-sec">
        {tx ? (
          <>
            <span className="sym">{tx.symbol}</span>
            <span className="muted ellipsis">{name !== tx.symbol ? name : ''}</span>
            {closedBadge}
          </>
        ) : (
          <Sk w="70%" />
        )}
      </span>
      <span className="cell ellipsis">{tx ? TX_LABEL[tx.type] : <Sk w={50} />}</span>
      {!oneDepot && <span className="cell ellipsis muted">{tx ? depot : <Sk w={60} />}</span>}
      <span className="cell num">{tx ? qtyText : <Sk w={40} />}</span>
      <span className="cell num">{tx ? (tx.type === 'split' ? '' : hidden && isTotalPrice(tx) ? amounts(true).money(tx.currency).format(tx.price) : price(tx.currency).format(tx.price)) : <Sk w={60} />}</span>
      <span className="cell num">{tx ? (amount == null ? '' : eur.format(amount)) : <Sk w={70} />}</span>
      <span className={`cell num ${isSell ? dirOf(e?.realized) : ''}`}>{tx ? (isSell ? result : '') : <Sk w={80} />}</span>
      <span className="cell num muted" title={held ? t('portfolio.activity.heldTip') : undefined}>
        {tx ? held ?? '' : <Sk w={40} />}
      </span>
    </div>
  )
}
