import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Portfolio } from '../lib/supabase'

/** Archivierte Depots (ohne Positionen); ihre Buchungen bleiben in den Aktivitäten, hier lassen sie sich zurückholen. */
export function ArchivedDepots({ depots, onRestore }: { depots: Portfolio[]; onRestore: (p: Portfolio) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <div className="mcard act-closed">
      <button className="act-closed-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="grow">{t('portfolio.archivedTitle')}</span>
        <span className="muted small">{depots.length}</span>
      </button>
      {open && (
        <ul className="allist arch-list">
          {depots.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <button className="ghost" onClick={() => onRestore(p)}>
                {t('portfolio.restoreDepot')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
