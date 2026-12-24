import { useTranslation } from 'react-i18next'
import { setHideAmounts, useHideAmounts } from '../lib/hideAmounts'

/** Augen-Taste: Beträge ausblenden. Feste Beschriftung, der Zustand steht in `aria-pressed`. */
export function AmountsToggle() {
  const { t } = useTranslation()
  const hidden = useHideAmounts()
  return (
    <button type="button" className="ghost amounts-toggle" aria-pressed={hidden} aria-label={t('portfolio.hideAmounts')} title={t('portfolio.hideAmounts')} onClick={() => setHideAmounts(!hidden)}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
        <circle cx="12" cy="12" r="2.8" />
        {hidden && <path d="M4 4l16 16" />}
      </svg>
    </button>
  )
}
