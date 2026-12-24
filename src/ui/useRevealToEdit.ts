import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { getHideAmounts, setHideAmounts } from '../lib/hideAmounts'
import { useDialogs } from './useDialogs'

/** Das Formular einer Buchung zeigt Stückzahl und Preis: bei ausgeblendeten Beträgen erst fragen. */
export function useRevealToEdit() {
  const { t } = useTranslation()
  const { confirm } = useDialogs()
  return useCallback(
    async (open: () => void) => {
      if (getHideAmounts()) {
        if (!(await confirm({ title: t('portfolio.revealTitle'), message: t('portfolio.revealMessage'), confirmLabel: t('portfolio.revealConfirm') }))) return
        setHideAmounts(false)
      }
      open()
    },
    [confirm, t],
  )
}
