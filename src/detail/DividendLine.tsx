import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { readCache, writeCache } from '../lib/cache'
import { longDate, shortDate } from '../lib/events'
import { price } from '../lib/format'
import { fetchDividends, type Dividend } from '../lib/supabase'

/** Angekündigte Termine und die letzte Zahlung; für Werte ohne Dividende bleibt die Zeile weg. */
export function DividendLine({ symbol }: { symbol: string }) {
  const { t } = useTranslation()
  // Bekannte Antwort sofort: dann hält nur ein Zahler die Zeile frei
  const [d, setD] = useState<Dividend | null | undefined>(() => readCache<Dividend>(`div:${symbol}`) ?? undefined)
  useEffect(() => {
    let live = true
    fetchDividends([symbol]).then(
      (r) => {
        if (!live) return
        if (r[0]) writeCache(`div:${symbol}`, r[0])
        setD(r[0] ?? null)
      },
      () => live && setD((old) => old ?? null),
    )
    return () => {
      live = false
    }
  }, [symbol])

  const today = new Date().toISOString().slice(0, 10)
  const ex = d?.ex_date && d.ex_date >= today ? d.ex_date : null
  const pay = d?.pay_date && d.pay_date >= today ? d.pay_date : null
  const last = d?.last_amount != null ? price(d.currency).format(d.last_amount) : null
  if (d !== undefined && !ex && !pay && !last) return null
  const parts = [
    ex && (
      <span key="ex">
        {t('detail.exDividend')}: <strong>{longDate(ex)}</strong>
      </span>
    ),
    pay && <span key="pay">{t('detail.dividendPayment', { date: longDate(pay) })}</span>,
    !ex && !pay && <span key="none">{t('detail.dividendNoDate')}</span>,
    last && <span key="last">{t('detail.lastDividend', { amount: last, date: d?.last_date ? shortDate(d.last_date) : '' })}</span>,
  ].filter(Boolean)
  return (
    <span className="muted earn-line" data-testid="dividends">
      {d === undefined ? <span className="sk sk-text" style={{ width: 260 }} /> : parts.flatMap((p, i) => (i ? [' · ', p] : [p]))}
    </span>
  )
}
