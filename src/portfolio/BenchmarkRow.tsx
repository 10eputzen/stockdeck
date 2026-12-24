import { useTranslation } from 'react-i18next'
import { LOCALE } from '../i18n'
import { useAmounts } from '../lib/amounts'
import { isoDate, pct } from '../lib/format'
import { BENCHMARKS, type BenchResult } from './benchmark'

const points = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const dropPct = new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 1 })

export function BenchmarkSelect({ value, onChange }: { value: string | null; onChange: (s: string | null) => void }) {
  const { t } = useTranslation()
  return (
    <label className="pf-bench-pick small muted">
      {t('portfolio.history.compare')}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{t('portfolio.history.compareNone')}</option>
        {BENCHMARKS.map((b) => (
          <option key={b.symbol} value={b.symbol}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Ergebnis des Vergleichs (nur mit Auswahl) und größter Rückgang. Beide Zeilen halten ihren Platz. */
export function BenchmarkRows({
  currency,
  name,
  result,
  gain,
  dividends,
  basis,
  drop,
  approximate,
  ready,
}: {
  currency: string
  name: string | null
  result: BenchResult | null
  /** Depotgewinn im Zeitraum ohne Dividenden */
  gain: number | null
  dividends: number
  /** Bezugsgröße des Zeitraums, für die Anteile bei ausgeblendeten Beträgen */
  basis: number | null
  drop: { pct: number; from: string; to: string } | null
  approximate: boolean
  ready: boolean
}) {
  const { t } = useTranslation()
  const a = useAmounts()
  const compared = () => {
    if (!result || gain == null) return <span className="sk sk-text" style={{ width: 220 }} />
    if (!result.ok) {
      if (result.reason === 'too-old') return t('portfolio.history.compareTooOld', { date: isoDate(result.since!) })
      return t(result.reason === 'withdrawals' ? 'portfolio.history.compareWithdrawals' : 'portfolio.history.compareUnavailable')
    }
    const own = gain + dividends
    // Ausgeblendet: beide Ergebnisse im Verhältnis zur selben Basis wie der Gewinn des Zeitraums
    if (a.hidden && basis != null && basis > 0)
      return (
        <>
          <span>
            {t('portfolio.history.portfolio')} <strong>{pct.format(own / basis)}</strong>
          </span>
          <span>
            {name} <strong>{pct.format(result.gain / basis)}</strong>
          </span>
          <span>
            {t('portfolio.history.difference')} <strong>{t('portfolio.history.points', { value: points.format(((own - result.gain) / basis) * 100) })}</strong>
          </span>
        </>
      )
    const signed = a.signed(currency)
    return (
      <>
        <span>
          {t('portfolio.history.portfolio')} <strong>{signed.format(own)}</strong>
          {dividends !== 0 && ` (${t('portfolio.history.inclDividends', { amount: a.money(currency).format(dividends) })})`}
        </span>
        <span>
          {name} <strong>{signed.format(result.gain)}</strong>
        </span>
        <span>
          {t('portfolio.history.difference')} <strong>{signed.format(own - result.gain)}</strong>
        </span>
      </>
    )
  }
  return (
    <div className="pf-bench small">
      {name && (
        <p className="pf-bench-result" data-testid="pf-bench">
          {compared()}
        </p>
      )}
      <p className="pf-bench-drop muted" data-testid="pf-drop" title={approximate ? t('portfolio.history.dropApprox') : undefined}>
        {!ready ? (
          <span className="sk sk-text" style={{ width: 200 }} />
        ) : drop ? (
          t('portfolio.history.drop', { pct: dropPct.format(drop.pct), from: isoDate(drop.from), to: isoDate(drop.to) })
        ) : (
          t('portfolio.history.noDrop')
        )}
      </p>
    </div>
  )
}
