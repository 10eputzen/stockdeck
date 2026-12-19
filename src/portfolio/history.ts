// Depotverlauf: Wert und Einstand je Tag aus Transaktionen und historischen Schlusskursen.
// Reine Rechnung ohne Netz, damit sie testbar bleibt; das Laden steckt in useHistory.ts.
import { holdings, replay, toEur, type CostMethods, type FxRates, type Tx } from '../../supabase/functions/_shared/positions.ts'

/** Schlusskurse eines Symbols, aufsteigend nach Datum (YYYY-MM-DD). */
export type Closes = { date: string; close: number }[]

/**
 * `netIn`: bis zu diesem Tag netto ins Depot geflossenes Geld (Käufe minus Verkaufserlöse, Umbuchungen zum Kurswert),
 * jeweils zum Devisenkurs des Buchungstags, für den Zeitraumgewinn. `invested` ist der Einstand wie in der Übersicht
 * (Buchungen ohne eigenen Devisenkurs zum heutigen EZB-Kurs) und dient nur der Linie im Chart.
 */
export type HistPoint = { date: string; value: number; invested: number; netIn: number }

/** Devisenkurse je Währung über die Zeit (Einheiten je 1 EUR, aufsteigend nach Datum), z. B. aus der EZB-Zeitreihe. */
export type FxHistory = Record<string, Closes>

export type HistRange = '1mo' | '6mo' | '1y' | 'max'

export type Split = { date: string; factor: number }

const EPS = 1e-6

/** Letzter Schlusskurs am oder vor `date` (binäre Suche). */
export function closeAt(closes: Closes, date: string): number | null {
  let lo = 0
  let hi = closes.length - 1
  let hit = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (closes[mid].date <= date) {
      hit = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return hit < 0 ? null : closes[hit].close
}

/**
 * Yahoo liefert split-bereinigte Kurse, die Stückzahl vor einem Split ist aber die alte.
 * Faktor, mit dem ein bereinigter Kurs am `date` auf den damaligen Kurs zurückgerechnet wird.
 */
function splitFactor(splits: Split[], date: string) {
  let f = 1
  for (const s of splits) if (s.date > date) f *= s.factor
  return f
}

/** EZB-Zeitreihe ({ "2026-01-02": { USD: 1.03 } }) je Währung als aufsteigende Liste. */
export function fxSeriesToHistory(rates: Record<string, Record<string, number>>): FxHistory {
  const out: FxHistory = {}
  for (const date of Object.keys(rates).sort())
    for (const [c, r] of Object.entries(rates[date])) if (Number.isFinite(r) && r > 0) (out[c] ??= []).push({ date, close: r })
  return out
}

/** Devisenkurse am `date`: aus der Reihe, wo vorhanden, sonst der aktuelle Kurs. */
function fxOn(fx: FxRates, hist: FxHistory, date: string): FxRates {
  const out: FxRates = { ...fx }
  for (const [c, list] of Object.entries(hist)) {
    const r = closeAt(list, date)
    if (r != null && r > 0) out[c] = r
  }
  return out
}

/**
 * Wert (Menge × Schlusskurs, in EUR zum Devisenkurs des Tages laut `fxHist`, sonst zum heutigen EZB-Kurs) und Einstand
 * (in EUR, je Depot Durchschnittskosten oder FIFO) für jeden Tag in `dates`. Fehlt für einen Tag noch ein Kurs, zählt die Position mit ihrem Einstand,
 * damit die Kurve nicht auf null fällt. Werte ganz ohne Kursdaten und Live-Kurs fehlen an allen Tagen, wie in der Übersicht;
 * sonst fielen Wert und Einstand am letzten Tag um ihren Einstand. `live` ersetzt am letzten Tag den
 * Schlusskurs durch den aktuellen Kurs, so endet die Kurve beim selben Wert wie die Übersicht.
 */
export function buildHistory(
  txs: Tx[],
  closes: Record<string, Closes>,
  fx: FxRates,
  currencyOf: (symbol: string, fallback: string) => string,
  dates: string[],
  live?: Record<string, { price: number; currency?: string | null } | undefined>,
  chartSplits: Record<string, Split[] | undefined> = {},
  methods?: CostMethods,
  fxHist: FxHistory = {},
): HistPoint[] {
  if (!txs.length || !dates.length) return []
  const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date))
  const fxCache = new Map<string, FxRates>()
  const fxAt = (date: string) => {
    let r = fxCache.get(date)
    if (!r) fxCache.set(date, (r = fxOn(fx, fxHist, date)))
    return r
  }
  // Für das eingezahlte Geld: Buchungen ohne eigenen Devisenkurs zum Kurs ihres Tages statt zum heutigen. Sonst
  // schwankte das eingezahlte Geld mit dem Devisenkurs, und der Zeitraumgewinn enthielte die Kursänderung doppelt.
  // Pence (GBX/GBp) über die GBP-Reihe, wie in toEur
  const bookingRate = (t: Tx) => {
    const pence = t.currency === 'GBX' || t.currency === 'GBp'
    const c = pence ? 'GBP' : t.currency
    if (!fxHist[c]) return null
    const r = fxAt(t.date)[c]
    return r > 0 ? (pence ? r * 100 : r) : null
  }
  const booked = sorted.map((t) => {
    const r = t.fx_rate || t.currency === 'EUR' ? null : bookingRate(t)
    return r ? { ...t, fx_rate: r } : t
  })
  // Splits laut Kursdaten (auch nach einem Verkauf); fehlen sie, die gebuchten Split-Transaktionen
  const splits = new Map<string, Split[]>(Object.entries(chartSplits).filter((e): e is [string, Split[]] => Array.isArray(e[1])))
  const seen = new Set<string>()
  for (const t of sorted) {
    if (t.type !== 'split' || !(t.quantity > 0) || chartSplits[t.symbol]) continue
    // Derselbe Split in mehreren Depots zählt für den Kurs nur einmal
    const k = `${t.symbol}|${t.date}`
    if (seen.has(k)) continue
    seen.add(k)
    const list = splits.get(t.symbol) ?? []
    list.push({ date: t.date, factor: t.quantity })
    splits.set(t.symbol, list)
  }
  // Umbuchungen: ein- oder ausgebuchte Stücke verlassen bzw. betreten das Depot zum Kurswert, der Einstand wandert aber
  // mit. Ohne Ausgleich zählte der Unterschied im Zeitraum als Gewinn oder Verlust (Wert und Einstand ändern sich ungleich).
  const shifts: { date: string; amount: number }[] = []
  replay(booked, fx, undefined, (e) => {
    const t = e.tx
    if (t.type !== 'transfer_in' && t.type !== 'transfer_out') return
    const cost = t.type === 'transfer_in' ? toEur(t.quantity * t.price + t.fees + Math.max(0, t.taxes), t.currency, fx, t.fx_rate) : e.cost_basis
    const adj = closes[t.symbol] ? closeAt(closes[t.symbol], t.date) : null
    if (cost == null || adj == null || !(t.quantity > 0)) return
    const mv = toEur(t.quantity * adj * splitFactor(splits.get(t.symbol) ?? [], t.date), currencyOf(t.symbol, t.currency), fxAt(t.date))
    if (!Number.isFinite(mv) || !Number.isFinite(cost)) return
    shifts.push({ date: t.date, amount: t.type === 'transfer_out' ? mv - cost : cost - mv })
  }, methods)
  shifts.sort((a, b) => a.date.localeCompare(b.date))
  let shifted = 0
  let k = 0
  const last = dates[dates.length - 1]
  const out: HistPoint[] = []
  let n = 0
  for (const date of dates) {
    while (n < sorted.length && sorted[n].date <= date) n++
    while (k < shifts.length && shifts[k].date <= date) shifted += shifts[k++].amount
    if (n === 0) continue
    const dayFx = date === last ? fx : fxAt(date)
    // Einstand und Ergebnis zum Devisenkurs der Buchung, je Depot und Symbol
    const atBooking = new Map(holdings(booked.slice(0, n), fx, undefined, methods).map((h) => [`${h.portfolio_id}|${h.symbol}`, h]))
    let value = 0
    let invested = 0
    let netIn = -shifted
    for (const h of holdings(sorted.slice(0, n), fx, undefined, methods)) {
      const b = atBooking.get(`${h.portfolio_id}|${h.symbol}`)
      if (b && Number.isFinite(b.realized)) netIn -= b.realized
      if (h.quantity < EPS || !Number.isFinite(h.cost)) continue
      let v: number
      if (live && date === last) {
        // Letzter Tag wie die Übersicht (valuate): nur Positionen mit aktuellem Kurs, Währung des Kurses
        const q = live[h.symbol]
        if (!q) continue
        v = toEur(h.quantity * q.price, q.currency ?? 'USD', dayFx)
      } else {
        // Ohne Kursdaten und ohne Live-Kurs bewertet auch die Übersicht nicht; mit Live-Kurs (z. B. Chart-Abruf
        // gescheitert) gilt weiter der Einstand, sonst spränge die Kurve am letzten Tag um den ganzen Wert
        if (!closes[h.symbol]?.length && !live?.[h.symbol]) continue
        const adj = closeAt(closes[h.symbol], date)
        v = adj == null ? (b?.cost ?? h.cost) : toEur(h.quantity * adj * splitFactor(splits.get(h.symbol) ?? [], date), currencyOf(h.symbol, h.currency), dayFx)
      }
      if (!Number.isFinite(v)) continue
      value += v
      invested += h.cost
      netIn += b && Number.isFinite(b.cost) ? b.cost : h.cost
    }
    out.push({ date, value, invested, netIn })
  }
  return out
}

/** Alle Kalendertage mit mindestens einem Kurs ab `from`, dazu immer `today` als letzter Punkt. */
export function tradingDays(closes: Record<string, Closes>, from: string, today: string): string[] {
  const set = new Set<string>()
  for (const list of Object.values(closes)) for (const c of list) if (c.date >= from && c.date < today) set.add(c.date)
  set.add(from < today ? from : today)
  set.add(today)
  return [...set].sort()
}

/** Startdatum eines Zeitraums relativ zu `today` (Max = ab erster Transaktion). */
export function rangeStart(range: HistRange, today: string, first: string): string {
  if (range === 'max') return first
  const d = new Date(`${today}T00:00:00Z`)
  if (range === '1mo') d.setUTCMonth(d.getUTCMonth() - 1)
  else if (range === '6mo') d.setUTCMonth(d.getUTCMonth() - 6)
  else d.setUTCFullYear(d.getUTCFullYear() - 1)
  const s = d.toISOString().slice(0, 10)
  return s < first ? first : s
}

/**
 * Ausschnitt eines Zeitraums; der Gewinn darin ist die Wertänderung abzüglich des netto eingezahlten Geldes
 * (Änderung von `netIn`: ein Verkauf zieht den Erlös ab, nicht die Kosten der Stücke).
 */
export function slice(points: HistPoint[], from: string) {
  const i = points.findIndex((p) => p.date >= from)
  // Der Tag vor dem Zeitraum dient als Basis, sonst fehlt die Bewegung des ersten Tages
  const pts = i < 0 ? [] : points.slice(Math.max(0, i - 1))
  const a = pts[0]
  const b = pts[pts.length - 1]
  if (!a || !b) return { points: pts, gain: null, gainPct: null }
  const netIn = b.netIn - a.netIn
  const gain = b.value - a.value - netIn
  // Bezugsgröße: Startwert plus neu eingezahltes Kapital (einfache Näherung ohne Zeitgewichtung)
  const basis = a.value + Math.max(0, netIn)
  return { points: pts, gain, gainPct: basis > 0 ? gain / basis : null }
}

/** Welche Kurs-Zeiträume für Daten ab `first` nötig sind: 1 Jahr täglich, älter wöchentlich bzw. monatlich. */
export function neededRanges(first: string, today: string): ('1y' | '5y' | 'max')[] {
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 864e5
  return days <= 360 ? ['1y'] : days <= 5 * 365 ? ['1y', '5y'] : ['1y', '5y', 'max']
}

type Bars = {
  bars: { t: number; c: number }[]
  splits?: { t: number; factor: number }[]
}

/** Älteren Block Tageskerzen vor eine Tagesreihe setzen (nur Kerzen vor deren Beginn, Splits aus beiden). */
export function prependBars<T extends Bars>(daily: T, older: Bars): T {
  if (!older.bars.length) return daily
  const start = daily.bars[0]?.t ?? Infinity
  return {
    ...daily,
    bars: [...older.bars.filter((b) => b.t < start), ...daily.bars],
    splits: [...(older.splits ?? []), ...(daily.splits ?? [])],
  }
}

/**
 * Kerzen mehrerer Zeiträume (fein → grob) zu einer Tagesliste zusammenführen. Gröbere Daten
 * füllen nur die Zeit vor dem Beginn der feineren auf.
 */
export function mergeCloses(sets: { bars: { t: number; c: number }[]; gmtoffset: number }[]): Closes {
  const out: Closes = []
  let start = '9999-12-31'
  const day = (t: number, off: number) => new Date((t + off) * 1000).toISOString().slice(0, 10)
  const before = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 864e5).toISOString().slice(0, 10)
  sets.forEach((s, k) => {
    const add: Closes = []
    const bars = s.bars.filter((b) => Number.isFinite(b.c) && b.c > 0)
    bars.forEach((b, i) => {
      // Wochen-/Monatskerzen stehen auf dem Periodenbeginn, tragen aber den Schlusskurs: auf das Periodenende legen
      const next = bars[i + 1]
      let date = day(b.t, s.gmtoffset)
      if (k > 0) date = next ? before(day(next.t, s.gmtoffset)) : date
      if (k > 0 && date >= start) date = before(start)
      if (date < start && date >= (add[add.length - 1]?.date ?? '') && add[add.length - 1]?.date !== date) add.push({ date, close: b.c })
    })
    if (add.length) {
      out.unshift(...add)
      start = add[0].date
    }
  })
  return out
}

/**
 * Lightweight Charts verteilt Punkte gleichmäßig, nicht nach Zeit. Über lange Zeiträume daher nur
 * einen Punkt je Woche (über 1 Jahr) bzw. je Monat (über 5 Jahre) zeigen, damit die Achse stimmt.
 * Erster und letzter Punkt bleiben immer erhalten.
 */
export function thin(points: HistPoint[]): HistPoint[] {
  if (points.length < 3) return points
  const days = (Date.parse(points[points.length - 1].date) - Date.parse(points[0].date)) / 864e5
  if (days <= 400) return points
  const bucket = days > 5 * 365 ? (d: string) => d.slice(0, 7) : (d: string) => String(Math.floor((Date.parse(d) / 864e5 + 3) / 7))
  const out: HistPoint[] = [points[0]]
  for (let i = 1; i < points.length - 1; i++) {
    // Jeweils den letzten Tag eines Abschnitts behalten
    if (bucket(points[i].date) !== bucket(points[i + 1].date)) out.push(points[i])
  }
  out.push(points[points.length - 1])
  return out
}
