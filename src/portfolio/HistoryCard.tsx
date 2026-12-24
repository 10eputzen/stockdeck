import type { CostMethods } from '../lib/supabase'
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
} from 'lightweight-charts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LOCALE } from '../i18n'
import { alpha, themeColors } from '../lib/chartTheme'
import { useAmounts } from '../lib/amounts'
import { dirOf, isoDate, moneyCompact, pct } from '../lib/format'
import type { FxRates, Quote, Transaction } from '../lib/supabase'
import { THEME_EVENT } from '../lib/theme'
import { dividendEur } from './analysis'
import { BENCHMARKS, benchmark, maxDrawdown } from './benchmark'
import { closesIn } from './currency'
import { BenchmarkRows, BenchmarkSelect } from './BenchmarkRow'
import { rangeStart, slice, thin, type HistPoint, type HistRange } from './history'
import { useBenchmark } from './useBenchmark'
import { useHistory } from './useHistory'

const RANGES: HistRange[] = ['1mo', '6mo', '1y', 'max']
const RANGE_KEY = 'stockdeck.pfHistRange'
const toTime = (date: string) => date as Time
const BENCH_KEY = 'stockdeck.pfBenchmark'

function savedBenchmark(): string | null {
  try {
    const v = localStorage.getItem(BENCH_KEY)
    return BENCHMARKS.some((b) => b.symbol === v) ? v : null
  } catch {
    return null
  }
}

function savedRange(): HistRange {
  try {
    const v = localStorage.getItem(RANGE_KEY)
    return RANGES.includes(v as HistRange) ? (v as HistRange) : '1y'
  } catch {
    return '1y'
  }
}

/** Depotverlauf: Wert (Fläche) und Einstand (gestrichelt) über die Zeit, mit Gewinn im gewählten Zeitraum. */
export function HistoryCard({
  userId,
  txs,
  fx,
  quotes,
  methods,
  total,
}: {
  userId: string
  txs?: Transaction[]
  fx?: FxRates
  quotes?: Record<string, Quote>
  methods?: CostMethods
  /** Währung der Gesamtsumme */
  total: string
}) {
  const { t } = useTranslation()
  const { points, first, loading, failed, empty, money } = useHistory(userId, txs, fx, quotes, methods, total)
  const cur = money?.base ?? 'EUR'
  const a = useAmounts()
  const fmt = a.money(cur)
  const hiddenRef = useRef(a.hidden)
  hiddenRef.current = a.hidden
  const [range, setRange] = useState<HistRange>(savedRange)
  const [hover, setHover] = useState<HistPoint | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const value = useRef<ISeriesApi<'Area'> | null>(null)
  const invested = useRef<ISeriesApi<'Line'> | null>(null)
  const index = useRef<ISeriesApi<'Line'> | null>(null)
  const [bench, setBench] = useState<string | null>(savedBenchmark)
  const closes = useBenchmark(bench, first)

  const view = useMemo(() => {
    if (!points?.length || !first) return null
    const today = points[points.length - 1].date
    const v = slice(points, rangeStart(range, today, first))
    const full = v.points
    const base = full[0]?.date ?? today
    const dividends = !money
      ? 0
      : money.txs
          .filter((x) => x.type === 'dividend' && x.date > base && x.date <= today)
          .reduce((s, x) => s + (Number.isFinite(dividendEur(x, money.fx)) ? dividendEur(x, money.fx) : 0), 0)
    return { ...v, points: thin(full), full, dividends, drop: maxDrawdown(full) }
  }, [points, first, range, money])
  // Vergleich nur, wenn gewählt; das Depot-Diagramm wartet nie darauf
  const result = useMemo(() => {
    if (!bench || !view || closes === undefined) return null
    return benchmark(view.full, money ? closesIn(closes ?? [], money.base, money.eurFx, money.hist) : [])
  }, [bench, view, closes, money])
  const byDate = useMemo(() => new Map(result?.ok ? result.line.map((p) => [p.date, p.value]) : []), [result])
  const byDateRef = useRef(byDate)
  byDateRef.current = byDate
  const viewRef = useRef(view)
  viewRef.current = view
  const curRef = useRef(cur)
  curRef.current = cur

  const paint = () => {
    const v = viewRef.current
    if (!v || !value.current || !invested.current || !chart.current) return
    const c = themeColors()
    const col = (v.gain ?? 0) >= 0 ? c.up : c.down
    value.current.applyOptions({ lineColor: col, topColor: alpha(col, 0.28), bottomColor: alpha(col, 0) })
    invested.current.applyOptions({ color: c.muted })
    index.current?.applyOptions({ color: c.accent })
    index.current?.setData(
      v.points.flatMap((p) => {
        const value = byDateRef.current.get(p.date)
        return value == null ? [] : [{ time: toTime(p.date), value }]
      }),
    )
    value.current.setData(v.points.map((p) => ({ time: toTime(p.date), value: p.value })))
    invested.current.setData(v.points.map((p) => ({ time: toTime(p.date), value: p.invested })))
    chart.current.timeScale().fitContent()
  }

  // Chart einmal anlegen, wenn es Transaktionen gibt
  useEffect(() => {
    if (empty || !box.current) return
    const c = themeColors()
    const api = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: c.bg }, textColor: c.muted, fontFamily: 'inherit', attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: c.border } },
      rightPriceScale: { visible: !hiddenRef.current, borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.05 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
      crosshair: { mode: CrosshairMode.Magnet },
      handleScroll: false,
      handleScale: false,
      localization: { locale: LOCALE, priceFormatter: (n: number) => moneyCompact(curRef.current).format(n) },
    })
    value.current = api.addSeries(AreaSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: false })
    invested.current = api.addSeries(LineSeries, { lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
    index.current = api.addSeries(LineSeries, { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
    chart.current = api
    const onMove = (p: MouseEventParams<Time>) => {
      const v = viewRef.current
      const tm = p.time as string | { year: number; month: number; day: number } | undefined
      const date = tm == null ? null : typeof tm === 'string' ? tm : `${tm.year}-${String(tm.month).padStart(2, '0')}-${String(tm.day).padStart(2, '0')}`
      setHover(date == null || !v ? null : (v.points.find((x) => x.date === date) ?? null))
    }
    api.subscribeCrosshairMove(onMove)
    const retheme = () => {
      const n = themeColors()
      api.applyOptions({ layout: { background: { type: ColorType.Solid, color: n.bg }, textColor: n.muted }, grid: { horzLines: { color: n.border } } })
      paint()
    }
    window.addEventListener(THEME_EVENT, retheme)
    paint()
    return () => {
      window.removeEventListener(THEME_EVENT, retheme)
      api.unsubscribeCrosshairMove(onMove)
      api.remove()
      chart.current = null
      index.current = null
    }
    // paint liest nur Refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty])

  useEffect(paint, [view, byDate])

  // Ohne Preisachse gibt es auch keine Beschriftung am Fadenkreuz
  useEffect(() => {
    chart.current?.applyOptions({ rightPriceScale: { visible: !a.hidden } })
  }, [a.hidden])

  const pick = (r: HistRange) => {
    setRange(r)
    try {
      localStorage.setItem(RANGE_KEY, r)
    } catch {
      /* ohne Speicher gilt die Wahl für diese Sitzung */
    }
  }

  const pickBenchmark = (symbol: string | null) => {
    setBench(symbol)
    try {
      if (symbol) localStorage.setItem(BENCH_KEY, symbol)
      else localStorage.removeItem(BENCH_KEY)
    } catch {
      /* ohne Speicher gilt die Wahl für diese Sitzung */
    }
  }

  if (empty) return null
  const benchName = BENCHMARKS.find((b) => b.symbol === bench)?.name ?? null
  const shown = hover ?? view?.points[view.points.length - 1] ?? null
  return (
    <div className="mcard pf-hist">
      <div className="pf-hist-head">
        <div className="pf-hist-legend num">
          {shown ? (
            <>
              <span className="muted">{hover ? isoDate(shown.date) : t('portfolio.history.title')}</span>
              <span>
                <span className={`dot val ${(view?.gain ?? 0) >= 0 ? 'up' : 'down'}`} /> {fmt.format(shown.value)}
              </span>
              <span className="muted">
                <span className="dot inv" /> {t('portfolio.history.invested')} {fmt.format(shown.invested)}
              </span>
              {benchName && byDate.has(shown.date) && (
                <span className="muted">
                  <span className="dot bench" /> {benchName} {fmt.format(byDate.get(shown.date)!)}
                </span>
              )}
            </>
          ) : (
            <span className="muted">{t('portfolio.history.title')}</span>
          )}
        </div>
        {view?.gain != null && (
          <span className={`pf-hist-gain num ${dirOf(view.gain)}`} title={t('portfolio.history.gainHint')}>
            {a.hidden && view.gainPct != null ? (
              pct.format(view.gainPct)
            ) : (
              <>
                {a.signed(cur).format(view.gain)} {view.gainPct != null && <span className="small">({pct.format(view.gainPct)})</span>}
              </>
            )}
          </span>
        )}
        <div className="ranges pf-hist-ranges" role="group" aria-label={t('portfolio.history.rangeAria')}>
          {RANGES.map((r) => (
            <button key={r} className={r === range ? 'active' : ''} aria-pressed={r === range} onClick={() => pick(r)}>
              {t(`portfolio.history.range.${r}`)}
            </button>
          ))}
        </div>
        <BenchmarkSelect value={bench} onChange={pickBenchmark} />
      </div>
      <div className="pf-hist-box">
        <div ref={box} className="chart" data-testid="pf-history" />
        {(loading || (!points && !failed)) && <div className="chart-cover sk" aria-hidden="true" />}
        {failed && !loading && <p className="chart-cover msg muted">{t('portfolio.history.unavailable')}</p>}
      </div>
      {!(failed && !points) && (
        <BenchmarkRows currency={cur} name={benchName} result={result} gain={view?.gain ?? null} dividends={view?.dividends ?? 0} basis={view?.basis ?? null} drop={view?.drop ?? null} approximate={range === 'max'} ready={!!view} />
      )}
    </div>
  )
}
