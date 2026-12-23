import type { CloseSeries } from '../../supabase/functions/_shared/closeMerge.ts'
import { holdings, type Tx } from '../../supabase/functions/_shared/positions.ts'

/** Kursreihe mit dem Tag, an dem (`u`), und dem Beginn, ab dem (`f`) sie geladen wurde; ältere Einträge haben beides nur für den ganzen Stand. */
export type StoredSeries = CloseSeries & { u?: string; f?: string }
/** Kursreihen im Browser; Werte ohne Daten stehen mit leeren Spalten drin, damit sie nicht bei jedem Besuch neu laden. */
export type StoredCloses = { v: 3; day: string; first: string; series: Record<string, StoredSeries> }

/** Werte ohne Bestand mit dem Tag ihrer letzten Buchung. */
export function closedSince(txs: Tx[]): Record<string, string> {
  const open = new Set(holdings(txs, {}).filter((h) => h.quantity > 1e-6).map((h) => h.symbol))
  const out: Record<string, string> = {}
  for (const t of txs) if (!open.has(t.symbol) && !(out[t.symbol] >= t.date)) out[t.symbol] = t.date.slice(0, 10)
  return out
}

/**
 * Welche Werte heute noch zu laden sind. Ganz verkaufte Werte brauchen keine neuen Kurse mehr, sobald ihre Reihe den Tag
 * des letzten Verkaufs sicher enthält: Kurse und Splits einer Reihe passen immer zueinander, auch wenn sie älter ist.
 */
export function staleCloses(symbols: string[], stored: StoredCloses | null, first: string, day: string, closed: Record<string, string>): string[] {
  if (stored?.v !== 3) return symbols
  return symbols.filter((s) => {
    const have = stored.series[s]
    if (!have || (have.f ?? stored.first) > first) return true
    // Ältere Einträge ohne eigenen Tag sind vielleicht lückenhaft: nur für ihren Tag gültig
    return (have.u ?? stored.day) !== day && !(have.d.length > 0 && !have.partial && have.u && closed[s] < have.u)
  })
}

/**
 * Neu geladene Reihen (ab `from`) übernehmen. Was gescheitert ist, behält den alten Stand und ist beim nächsten Besuch
 * wieder dran. `keep`: Werte, die es in den Buchungen noch gibt; andere fallen weg.
 */
export function mergeStored(
  stored: StoredCloses | null,
  got: { series: Record<string, CloseSeries>; failed: string[] },
  asked: string[],
  from: string,
  day: string,
  keep?: string[],
): StoredCloses {
  const old = stored?.v === 3 ? stored : null
  const series: Record<string, StoredSeries> = {}
  for (const [s, v] of Object.entries(old?.series ?? {}))
    if (!keep || keep.includes(s)) series[s] = { ...v, u: v.u ?? old!.day, f: v.f ?? old!.first, ...(v.u ? {} : { partial: true as const }) }
  const failed = new Set(got.failed)
  for (const s of asked) {
    if (failed.has(s)) continue
    const have = series[s]
    // Eine spät eintreffende ältere Anfrage darf eine heutige, weiter zurückreichende Reihe nicht verkürzen
    if (have?.u === day && have.f! < from && !have.partial) continue
    const next = got.series[s]
    series[s] = next ? { ...next, u: day, f: from } : { ...(have ?? { d: [], c: [] }), partial: true, u: day, f: from }
  }
  return { v: 3, day, first: from, series }
}
