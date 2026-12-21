// Alarmpreis aus einem Klick oder Tipp im Chart (#76).
export type Picked = { kind: 'price_above' | 'price_below'; threshold: number }

/** Unterhalb davon liegt der Volumenstreifen. */
const PRICE_AREA = 0.76

/** Zwei Nachkommastellen ab 1, darunter so viele, dass vier Ziffern bleiben (wie in der Chart-Skala). */
export function roundPrice(v: number) {
  const digits = v < 1 ? Math.min(8, Math.max(2, 3 - Math.floor(Math.log10(v)))) : 2
  return Number(v.toFixed(digits))
}

export function pickAlert(price: number | null, quote: number, y: number, height: number): Picked | null {
  if (y < 0 || y > height * PRICE_AREA || price == null || !(price > 0)) return null
  const threshold = roundPrice(price)
  if (!(threshold > 0)) return null
  return { kind: threshold > quote ? 'price_above' : 'price_below', threshold }
}
