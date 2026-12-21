// Aktive Preisalarme als gestrichelte Linien im Chart (#76).
import type { AlertRule } from '../lib/alerts'

/** So viel braucht das Zeichnen von der Serie; Preislinien ändern die Skala nicht. */
export type LineHost<L> = {
  createPriceLine(o: { price: number; color: string; lineWidth: 1; lineStyle: 2; axisLabelVisible: boolean; title: string }): L
  removePriceLine(line: L): void
}

export const priceRules = (rules: AlertRule[]) => rules.filter((r) => r.active && (r.kind === 'price_above' || r.kind === 'price_below'))

/** Linien an alle Serien hängen (nur eine ist sichtbar); der Rückgabewert entfernt sie wieder. */
export function addAlertLines<L>(series: LineHost<L>[], rules: AlertRule[], color: string): () => void {
  const added = series.flatMap((s) =>
    priceRules(rules).map((r) => ({
      s,
      line: s.createPriceLine({ price: r.threshold, color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: r.kind === 'price_above' ? '▲' : '▼' }),
    })),
  )
  return () => added.forEach(({ s, line }) => s.removePriceLine(line))
}

/** Wie viele Alarmpreise liegen außerhalb des sichtbaren Bereichs? `toY` liefert die Pixelhöhe im Chart. */
export function countOutside(rules: AlertRule[], toY: (price: number) => number | null, height: number) {
  return priceRules(rules).filter((r) => {
    const y = toY(r.threshold)
    return y == null || y < 0 || y > height
  }).length
}
