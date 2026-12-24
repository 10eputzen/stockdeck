import { useMemo } from 'react'
import { qty, qtyExact } from '../portfolio/format'
import { money, money0, moneySigned } from './format'
import { useHideAmounts } from './hideAmounts'

const DOTS = '••••'
const NUMBER_PARTS = new Set<Intl.NumberFormatPartTypes>(['integer', 'group', 'decimal', 'fraction', 'compact', 'nan', 'infinity'])

type Formatter = { format: (n: number) => string }

/** Zahl durch vier Punkte ersetzen; Vorzeichen, Währungszeichen und ihre Lage bleiben. Feste Länge. */
function mask(f: Intl.NumberFormat): Formatter {
  return {
    format: (n) => {
      let out = ''
      let done = false
      for (const p of f.formatToParts(n)) {
        if (!NUMBER_PARTS.has(p.type)) out += p.value
        else if (!done) {
          out += DOTS
          done = true
        }
      }
      return out
    },
  }
}

const dots: Formatter = { format: () => DOTS }

/**
 * Formate für alles, was die Größe des Depots zeigt (Summen und Stückzahlen).
 * Kurse je Stück und Prozentwerte gehören nicht hierher, sie bleiben sichtbar.
 */
export function amounts(hidden: boolean) {
  const wrap = (f: Intl.NumberFormat): Formatter => (hidden ? mask(f) : f)
  return {
    hidden,
    money: (cur?: string | null) => wrap(money(cur)),
    signed: (cur?: string | null) => wrap(moneySigned(cur)),
    whole: (cur: string) => wrap(money0(cur)),
    eur: wrap(money('EUR')),
    eurSigned: wrap(moneySigned('EUR')),
    qty: hidden ? dots : qty,
    qtyExact: hidden ? dots : (qtyExact as Formatter),
  }
}

/** Dividenden und Gebühren ohne Stückzahl speichern im Preis den Gesamtbetrag. */
export const isTotalPrice = (tx: { type: string; quantity: number }) => (tx.type === 'dividend' || tx.type === 'fee') && !tx.quantity

export function useAmounts() {
  const hidden = useHideAmounts()
  return useMemo(() => amounts(hidden), [hidden])
}
