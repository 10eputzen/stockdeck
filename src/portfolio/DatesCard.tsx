import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { readCache, writeCache } from '../lib/cache'
import { shortDate } from '../lib/events'
import { useAmounts } from '../lib/amounts'
import { fetchDividends, fetchEvents, type Dividend, type EarningsEvent, type FxRates, type Portfolio, type Position, type Profile } from '../lib/supabase'
import { isCrypto } from '../lib/symbols'
import { Logo } from '../ui/Logo'
import { upcomingDates } from './upcoming'

const FIRST = 5
type Data = { dividends: Dividend[]; events: EarningsEvent[] }

/** Termine der nächsten 60 Tage für die gehaltenen Werte. Ohne Termine gibt es keine Karte. */
export function DatesCard({
  positions,
  portfolios,
  profiles,
  fx,
  currency,
  onOpen,
}: {
  positions: Position[]
  portfolios: Portfolio[]
  profiles: Record<string, Profile>
  /** Kurse je 1 `currency` */
  fx: FxRates
  currency: string
  onOpen: (symbol: string) => void
}) {
  const { t } = useTranslation()
  const { money } = useAmounts()
  const active = new Set(portfolios.filter((p) => !p.archived).map((p) => p.id))
  const held = positions.filter((p) => active.has(p.portfolio_id) && p.quantity > 1e-6 && !isCrypto(p.symbol))
  const key = [...new Set(held.map((p) => p.symbol))].sort().join(',')
  const [data, setData] = useState<Data | null>(() => readCache<Data>('pfdates'))
  const [all, setAll] = useState(false)

  useEffect(() => {
    if (!key) return
    let live = true
    const symbols = key.split(',')
    // Jeder Teil darf einzeln fehlen
    Promise.all([fetchDividends(symbols).catch(() => null), fetchEvents(symbols).catch(() => null)]).then(([dividends, events]) => {
      if (!live || (!dividends && !events)) return
      const next = { dividends: dividends ?? [], events: events ?? [] }
      writeCache('pfdates', next)
      setData(next)
    })
    return () => {
      live = false
    }
  }, [key])

  const today = new Date().toISOString().slice(0, 10)
  const rows = data ? upcomingDates(held, data.dividends, data.events, fx, today) : []
  if (!rows.length) return null
  return (
    <div className="mcard pf-dates" data-testid="pf-dates">
      <h2 className="mh2">{t('portfolio.dates.title')}</h2>
      {(all ? rows : rows.slice(0, FIRST)).map((r) => (
        <button key={`${r.symbol}-${r.type}`} className="pf-date-row" onClick={() => onOpen(r.symbol)}>
          <span className="num">
            {r.estimated ? '~' : ''}
            {shortDate(r.date)}
          </span>
          <Logo symbol={r.symbol} url={profiles[r.symbol]?.logo_url} />
          <span className="pf-date-name">
            <strong>{profiles[r.symbol]?.name ?? r.symbol}</strong>
            <span className="muted small">{t(r.type === 'ex' ? 'portfolio.dates.ex' : 'portfolio.dates.earnings')}</span>
          </span>
          <span className="num">{r.amount != null && t('portfolio.dates.approx', { amount: money(currency).format(r.amount) })}</span>
        </button>
      ))}
      {rows.length > FIRST && !all && (
        <button className="ghost" onClick={() => setAll(true)}>
          {t('portfolio.dates.showAll', { count: rows.length })}
        </button>
      )}
      <p className="muted small">{t('portfolio.dates.note')}</p>
    </div>
  )
}
