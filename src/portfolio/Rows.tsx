import type React from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { amounts, useAmounts } from '../lib/amounts'
import { pct, price } from '../lib/format'
import type { CostMethod, Position, Totals } from '../lib/supabase'
import { Logo } from '../ui/Logo'
import { Sk } from '../ui/Skeleton'
import { pfDir as dirOf, share } from './format'

export function PfMenu({ onRename, onExport, onDelete, onArchive, costMethod, onCostMethod, currency, onCurrency }: { onRename: () => void; onExport: () => void; onDelete: () => void; /** nur für Depots ohne offene Positionen */ onArchive?: () => void; costMethod: CostMethod; onCostMethod: () => void; currency: string; onCurrency: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <span className="pf-menu">
      <button className="ghost icon" aria-label={t('portfolio.depotMenu')} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        ⋮
      </button>
      {open && (
        <span className="pf-pop" role="menu" onMouseLeave={() => setOpen(false)}>
          <button role="menuitem" onClick={() => (setOpen(false), onRename())}>
            {t('portfolio.rename')}
          </button>
          <button role="menuitem" onClick={() => (setOpen(false), onExport())}>
            {t('portfolio.exportCsv')}
          </button>
          <button role="menuitem" onClick={() => (setOpen(false), onCostMethod())}>
            {costMethod === 'fifo' ? t('portfolio.costMethodToAverage') : t('portfolio.costMethodToFifo')}
          </button>
          <button role="menuitem" onClick={() => (setOpen(false), onCurrency())}>
            {currency === 'USD' ? t('portfolio.showInEur') : t('portfolio.showInUsd')}
          </button>
          {onArchive && (
            <button role="menuitem" onClick={() => (setOpen(false), onArchive())}>
              {t('portfolio.archive')}
            </button>
          )}
          <button role="menuitem" className="danger-text" onClick={() => (setOpen(false), onDelete())}>
            {t('portfolio.deleteConfirm')}
          </button>
        </span>
      )}
    </span>
  )
}

export function TotalsCard({ t: tot, currency, pending }: { t?: Totals; currency: string; pending?: boolean }) {
  const { t } = useTranslation()
  const a = useAmounts()
  const fmt = a.money(currency)
  const signed = a.signed(currency)
  /** Betrag mit Prozentwert daneben; ausgeblendet bleibt nur der Prozentwert */
  const withPct = (abs: number, pc: number | null) =>
    a.hidden && pc != null ? (
      pct.format(pc)
    ) : (
      <>
        {signed.format(abs)} {pc != null && <span className="small">({pct.format(pc)})</span>}
      </>
    )
  // Einstand und Gewinn warten ggf. noch auf die Devisen-Tageskurse
  const full = pending ? undefined : tot
  return (
    <div className="pf-totals mcard" aria-busy={!tot}>
      <div>
        <span className="lbl">{t('portfolio.totalValue')}</span>
        <span className="big num">{tot ? fmt.format(tot.value) : <Sk w={140} />}</span>
      </div>
      <div>
        <span className="lbl">{t('portfolio.today')}</span>
        <span className={`num ${dirOf(tot?.day)}`}>
          {tot ? (
            withPct(tot.day, tot.day_pct)
          ) : (
            <Sk w={90} />
          )}
        </span>
      </div>
      <div>
        <span className="lbl">{t('portfolio.gainLoss')}</span>
        <span className={`num ${dirOf(full?.gain)}`}>
          {full ? (
            withPct(full.gain, full.gain_pct)
          ) : (
            <Sk w={90} />
          )}
        </span>
      </div>
      <div>
        <span className="lbl">{t('portfolio.costBasis')}</span>
        <span className="num">{full ? fmt.format(full.cost) : <Sk w={90} />}</span>
      </div>
    </div>
  )
}

/** Tagesänderung in Prozent vom gestrigen Wert der Position. */
const dayPct = (r: Position) => (r.day != null && r.value != null && r.value - r.day > 0 ? r.day / (r.value - r.day) : null)

export function PosHead({ mode }: { mode: Mode }) {
  const { t } = useTranslation()
  return (
    <div className="row head pf-row" aria-hidden="true">
      <span />
      <span>{t('portfolio.colSecurity')}</span>
      <span className="num">{t('portfolio.colShares')}</span>
      <span className="num">{t('portfolio.avgCost')}</span>
      <span className="num">{t('portfolio.colPrice')}</span>
      <span className="num">{t('portfolio.colValue')}</span>
      <span className="num">{mode === 'day' ? t('portfolio.today') : t('portfolio.colGainLossShort')}</span>
      <span className="num">{t('portfolio.colWeight')}</span>
    </div>
  )
}

export type Mode = 'day' | 'total'

/** Änderung je nach Ansicht: heute oder seit Kauf. */
const change = (r: Position, mode: Mode) =>
  mode === 'day' ? { abs: r.day, pc: dayPct(r) } : { abs: r.gain, pc: r.gain_pct }

export function PosRow({
  r,
  mode,
  narrow,
  logo,
  name,
  onOpen,
  currency = 'EUR',
  pending,
}: {
  r?: Position
  mode: Mode
  narrow: boolean
  logo?: string | null
  name?: string | null
  onOpen?: () => void
  /** Anzeigewährung des Depots */
  currency?: string
  /** Einstand und Gewinn warten noch auf Devisen-Tageskurse */
  pending?: boolean
}) {
  const { t } = useTranslation()
  const label = name ?? r?.name ?? r?.symbol
  const a = useAmounts()
  const fmt = a.money(currency)
  const signed = a.signed(currency)
  // Ø-Einstand ist ein Betrag je Stück und bleibt sichtbar
  const perShare = amounts(false).money(currency)
  const avg = r && r.quantity > 0 ? r.cost / r.quantity : null
  const waiting = pending && mode === 'total'
  const open = (e: { key?: string } | React.MouseEvent) => {
    if (!('key' in e) || !e.key || e.key === 'Enter') onOpen?.()
  }
  if (narrow)
    return (
      <div className="row m stock pf-mrow" role={r ? 'button' : undefined} tabIndex={r ? 0 : -1} onClick={open} onKeyDown={open} aria-label={label ?? undefined}>
        {r ? <Logo symbol={r.symbol} url={logo} size={36} /> : <span className="logo lg sk" />}
        <span className="mstack">
          <span className="sym ellipsis">{r ? label : <Sk w={90} />}</span>
          <span className="muted small ellipsis">{r && !pending ? t('portfolio.mobileQtyAvg', { qty: a.qty.format(r.quantity), avg: perShare.format(avg ?? 0) }) : <Sk w="70%" />}</span>
        </span>
        <span className="mright num">
          <span className="mprice">{r ? (r.value == null ? '–' : fmt.format(r.value)) : <Sk w={64} />}</span>
          {r && !waiting ? (
            <span className={`pill ${dirOf(change(r, mode).abs)}`}>
              {change(r, mode).abs == null
                ? t('portfolio.noQuote')
                : a.hidden && change(r, mode).pc != null
                  ? pct.format(change(r, mode).pc!)
                  : `${signed.format(change(r, mode).abs!)} · ${change(r, mode).pc == null ? '' : pct.format(change(r, mode).pc!)}`}
            </span>
          ) : (
            <Sk w={72} />
          )}
        </span>
      </div>
    )
  return (
    <div className="row stock pf-row" role={r ? 'button' : undefined} tabIndex={r ? 0 : -1} onClick={open} onKeyDown={open} aria-label={label ?? undefined}>
      {r ? <Logo symbol={r.symbol} url={logo} /> : <span className="logo sk" />}
      <span className="cell ellipsis">
        {r ? (
          <>
            <span className="sym">{r.symbol}</span> <span className="muted">{label !== r.symbol ? label : ''}</span>
          </>
        ) : (
          <Sk w="70%" />
        )}
      </span>
      <span className="cell num">{r ? a.qty.format(r.quantity) : <Sk w={40} />}</span>
      <span className="cell num">{r && !pending ? perShare.format(avg ?? 0) : <Sk w={60} />}</span>
      <span className="cell num">{r ? (r.price == null ? '–' : price(r.currency).format(r.price)) : <Sk w={60} />}</span>
      <span className="cell num">{r ? (r.value == null ? '–' : fmt.format(r.value)) : <Sk w={70} />}</span>
      <span className={`cell num ${waiting ? '' : dirOf(r && change(r, mode).abs)}`}>
        {r && !waiting ? (
          change(r, mode).abs == null ? (
            '–'
          ) : a.hidden && change(r, mode).pc != null ? (
            pct.format(change(r, mode).pc!)
          ) : (
            <>
              {signed.format(change(r, mode).abs!)}
              <span className="small"> {change(r, mode).pc == null ? '' : pct.format(change(r, mode).pc!)}</span>
            </>
          )
        ) : (
          <Sk w={80} />
        )}
      </span>
      <span className="cell num muted">{r ? (r.share == null ? '–' : share.format(r.share)) : <Sk w={36} />}</span>
    </div>
  )
}
