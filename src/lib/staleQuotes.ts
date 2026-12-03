// App-Start: Der Server liefert sofort die gespeicherten Kurse, auch ältere, und erneuert diese im
// Hintergrund. Die App zeigt sie gleich an und holt die veralteten kurz danach frisch.

/** Ältere Kurse gelten als veraltet (so lange speichert der Server einen Kurs als frisch). */
export const FRESH_MS = 60_000

/** So lange braucht der Server etwa, um veraltete Kurse im Hintergrund zu erneuern. */
export const FOLLOW_UP_MS = 3_000

/** Symbole ohne Kurs oder mit einem Kurs, der älter als FRESH_MS ist. */
export function staleSymbols(symbols: string[], quotes: { symbol: string; fetched_at: string }[], now = Date.now()): string[] {
  const at = new Map(quotes.map((q) => [q.symbol, Date.parse(q.fetched_at)]))
  return symbols.filter((s) => !(now - (at.get(s) ?? -Infinity) <= FRESH_MS))
}

/** Wartet, bis der Server die veralteten Kurse vermutlich erneuert hat. */
export const afterServerRefresh = () => new Promise<void>((r) => setTimeout(r, FOLLOW_UP_MS))
