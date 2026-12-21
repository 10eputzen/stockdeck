import { LOCALE, t } from '../i18n'
import { THEME_EVENT } from '../lib/theme'
import { alpha, themeColors } from '../lib/chartTheme'
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  PriceScaleMode,
  TickMarkType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { pct, price } from '../lib/format'
import {
  fetchChart,
  type Bar,
  type ChartData,
  type ChartRange,
} from '../lib/supabase'
import { dirOf } from '../lib/format'
import { chartTimes, indexAt } from './chartTime'
import { loadRange, saveRange } from './chartRange'
import { asTraded, needsLogScale, splitLabel } from './chartScale'
import type { AlertRule } from '../lib/alerts'
import { priceRules } from './alertLines'
import type { Picked } from './pricePick'
import { usePricePick } from './usePricePick'

const RANGES: { r: ChartRange; label: string }[] = [
  { r: '1d', label: t('detail.range1d') },
  { r: '5d', label: t('detail.range5d') },
  { r: '1mo', label: t('detail.range1mo') },
  { r: '6mo', label: t('detail.range6mo') },
  { r: 'ytd', label: t('detail.rangeYtd') },
  { r: '1y', label: t('detail.range1y') },
  { r: '5y', label: t('detail.range5y') },
  { r: 'max', label: t('detail.rangeMax') },
]
const INTRADAY = new Set(['5m', '15m', '60m'])
/** Nur US-Werte haben Termine und volle Kennzahlen (Finnhub Free). */
/* ---------- Chart ---------- */

const fmtTime = (intraday: boolean) =>
  new Intl.DateTimeFormat(LOCALE, {
    timeZone: 'UTC',
    ...(intraday ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }),
  })
const tick = {
  year: new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', year: 'numeric' }),
  month: new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', month: 'short' }),
  day: new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', day: 'numeric', month: 'numeric' }),
  time: new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }),
}
/** Achsenbeschriftung in der Sprache der App (Zeiten sind bereits auf Ortszeit verschoben, daher UTC). */
function tickLabel(t: Time, type: TickMarkType) {
  const d = new Date(Number(t) * 1000)
  if (type === TickMarkType.Year) return tick.year.format(d)
  if (type === TickMarkType.Month) return tick.month.format(d)
  if (type === TickMarkType.DayOfMonth) return tick.day.format(d)
  return tick.time.format(d)
}
const compact = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 })

type Legend = { time: number; o: number; h: number; l: number; c: number; v: number } | null

type Series = {
  candles: ISeriesApi<'Candlestick'>
  line: ISeriesApi<'Area'>
  volume: ISeriesApi<'Histogram'>
  markers: ISeriesMarkersPluginApi<Time>[]
}

/** Daten in die Serien schreiben (Zeiten auf Ortszeit verschoben, siehe chartTimes); liefert die Veränderung im Zeitraum. */
function paintSeries(s: Series, d: ChartData, bars: Bar[], times: number[]): number | null {
  const c = themeColors()
  const base = d.range === '1d' && d.prev_close ? d.prev_close : bars[0]?.o
  const last = bars[bars.length - 1]?.c
  const up = base != null && last != null ? last >= base : true
  const col = up ? c.up : c.down
  // Kleine Kurse (Kryptowerte unter 1) brauchen mehr Nachkommastellen, sonst wird die Skala flach
  const low = Math.min(...bars.map((b) => b.l).filter((v) => v > 0), Infinity)
  const precision = low < 1 ? Math.min(8, Math.max(2, 3 - Math.floor(Math.log10(low)))) : 2
  const priceFormat = { type: 'price' as const, precision, minMove: 10 ** -precision }
  s.candles.applyOptions({ priceFormat })
  s.line.applyOptions({ priceFormat })
  // Riesige Spannen (Reverse-Splits): logarithmisch, sonst Linie flach und Achse negativ
  s.line.priceScale().applyOptions({ mode: needsLogScale(bars) ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal })
  s.candles.setData(bars.map((b, i) => ({ time: times[i] as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c })))
  s.line.setData(bars.map((b, i) => ({ time: times[i] as UTCTimestamp, value: b.c })))
  s.line.applyOptions({ lineColor: col, topColor: alpha(col, 0.28), bottomColor: alpha(col, 0) })
  // Split-Tage markieren, damit die Sprünge im Verlauf erklärbar sind
  const marks = (d.splits ?? [])
    .map((sp) => ({ sp, i: times.findIndex((_, k) => d.bars[k].t >= sp.t) }))
    .filter((x) => x.i > 0)
    .map((x) => ({ time: times[x.i] as UTCTimestamp, position: 'aboveBar' as const, shape: 'arrowDown' as const, color: c.muted, text: splitLabel(x.sp.factor) }))
  for (const m of s.markers) m.setMarkers(marks)
  s.volume.setData(
    bars.map((b, i) => ({
      time: times[i] as UTCTimestamp,
      value: b.v,
      color: alpha(b.c >= b.o ? c.up : c.down, 0.35),
    })),
  )
  return base && last != null ? (last - base) / base : null
}

export function PriceChart({
  symbol,
  currency,
  quote,
  alerts,
  onPickAlert,
}: {
  symbol: string
  currency?: string | null
  quote: number | null
  alerts: AlertRule[]
  onPickAlert: (p: Picked) => void
}) {
  const { t } = useTranslation()
  // Der Chart wird einmal angelegt; die Währung kommt evtl. erst mit dem Kurs
  const curRef = useRef(currency)
  useEffect(() => {
    curRef.current = currency
  }, [currency])
  const [range, setRange] = useState<ChartRange>(loadRange)
  const [kind, setKind] = useState<'candle' | 'line'>(() => {
    try {
      return localStorage.getItem('stockdeck.chartKind') === 'candle' ? 'candle' : 'line'
    } catch {
      return 'line'
    }
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [legend, setLegend] = useState<Legend>(null)
  const [change, setChange] = useState<number | null>(null)
  const [meta, setMeta] = useState<{ intraday: boolean; empty: boolean } | null>(null)

  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const candles = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const line = useRef<ISeriesApi<'Area'> | null>(null)
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null)
  const data = useRef<ChartData | null>(null)
  const times = useRef<number[]>([])
  const traded = useRef<Bar[]>([])
  const markers = useRef<ISeriesMarkersPluginApi<Time>[]>([])
  const paint = (d: ChartData) => {
    if (!candles.current || !line.current || !volume.current) return
    // Anzeige und Veränderung mit den damals gehandelten Preisen, damit Farbe und Prozent zur sichtbaren Kurve passen
    traded.current = asTraded(d.bars, d.splits)
    times.current = chartTimes(d.bars, d.gmtoffset, INTRADAY.has(d.interval))
    setChange(paintSeries({ candles: candles.current, line: line.current, volume: volume.current, markers: markers.current }, d, traded.current, times.current))
  }
  const olderBusy = useRef(false)
  const req = useRef(0)

  // Chart einmal anlegen, Farben folgen dem hellen/dunklen Modus
  useEffect(() => {
    const el = box.current!
    const c = themeColors()
    const api = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: c.bg }, textColor: c.muted, fontFamily: 'inherit', attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: c.border } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.24 } },
      timeScale: { borderVisible: false, rightOffset: 2, tickMarkFormatter: tickLabel },
      crosshair: { mode: CrosshairMode.Magnet },
      handleScroll: { vertTouchDrag: false },
      localization: { locale: LOCALE, priceFormatter: (n: number) => price(curRef.current).format(n) },
    })
    candles.current = api.addSeries(CandlestickSeries, {
      upColor: c.up,
      downColor: c.down,
      wickUpColor: c.up,
      wickDownColor: c.down,
      borderVisible: false,
      priceLineVisible: false,
    })
    line.current = api.addSeries(AreaSeries, { lineWidth: 2, priceLineVisible: false })
    markers.current = [createSeriesMarkers(candles.current, []), createSeriesMarkers(line.current, [])]
    volume.current = api.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false })
    api.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, visible: false })
    chart.current = api

    const onMove = (p: MouseEventParams<Time>) => {
      const d = data.current
      const t = p.time as number | undefined
      if (!d || t == null) return setLegend(lastLegend(traded.current, times.current))
      const i = indexAt(times.current, t)
      setLegend(i >= 0 && traded.current[i] ? toLegend(traded.current[i], t) : lastLegend(traded.current, times.current))
    }
    api.subscribeCrosshairMove(onMove)

    const retheme = () => {
      const n = themeColors()
      api.applyOptions({ layout: { background: { type: ColorType.Solid, color: n.bg }, textColor: n.muted }, grid: { horzLines: { color: n.border } } })
      candles.current?.applyOptions({ upColor: n.up, downColor: n.down, wickUpColor: n.up, wickDownColor: n.down })
      if (data.current) paint(data.current)
    }
    window.addEventListener(THEME_EVENT, retheme)
    return () => {
      window.removeEventListener(THEME_EVENT, retheme)
      api.unsubscribeCrosshairMove(onMove)
      api.remove()
      chart.current = null
    }
  }, [])

  useEffect(() => {
    candles.current?.applyOptions({ visible: kind === 'candle' })
    line.current?.applyOptions({ visible: kind === 'line' })
    try {
      localStorage.setItem('stockdeck.chartKind', kind)
    } catch {
      /* egal */
    }
  }, [kind])

  // Zeitraum laden
  useEffect(() => {
    const my = ++req.current
    setLoading(true)
    setError(false)
    fetchChart(symbol, range).then(
      (d) => {
        if (my !== req.current || !chart.current) return
        data.current = d
        const intra = INTRADAY.has(d.interval)
        const crossFmt = fmtTime(intra)
        chart.current.applyOptions({
          timeScale: { timeVisible: intra, secondsVisible: false },
          localization: { timeFormatter: (t: Time) => crossFmt.format(new Date(Number(t) * 1000)) },
        })
        paint(d)
        chart.current.timeScale().fitContent()
        setLegend(lastLegend(traded.current, times.current))
        setMeta({ intraday: INTRADAY.has(d.interval), empty: d.bars.length === 0 })
        setLoading(false)
      },
      () => {
        if (my !== req.current) return
        setError(true)
        setLoading(false)
      },
    )
  }, [symbol, range])

  // Ältere Daten nachladen, wenn man an den linken Rand scrollt
  useEffect(() => {
    const api = chart.current
    if (!api) return
    const ts = api.timeScale()
    const onRange = (lr: { from: number; to: number } | null) => {
      const d = data.current
      if (!lr || !d || !d.more || olderBusy.current || lr.from > 8 || d.bars.length === 0) return
      olderBusy.current = true
      const my = req.current
      fetchChart(symbol, d.range, d.bars[0].t)
        .then((older) => {
          const cur = data.current
          if (my !== req.current || !cur || !chart.current) return
          const add = older.bars.filter((b) => b.t < cur.bars[0].t)
          const vr = ts.getVisibleLogicalRange()
          const splits = [...new Map([...(older.splits ?? []), ...(cur.splits ?? [])].map((x) => [x.t, x])).values()]
          data.current = { ...cur, bars: [...add, ...cur.bars], splits, more: older.more && add.length > 0 }
          paint(data.current)
          if (vr && add.length) ts.setVisibleLogicalRange({ from: vr.from + add.length, to: vr.to + add.length })
        })
        .catch(() => {
          if (data.current) data.current = { ...data.current, more: false }
        })
        .finally(() => {
          olderBusy.current = false
        })
    }
    ts.subscribeVisibleLogicalRangeChange(onRange)
    return () => ts.unsubscribeVisibleLogicalRangeChange(onRange)
  }, [symbol])

  const pick = usePricePick({ box, chart, candles, line }, { rules: alerts, quote, candle: kind === 'candle', range, view: loading, onPick: onPickAlert })

  const intraday = meta?.intraday ?? true
  return (
    <div className="chartwrap">
      <div className="ranges" role="group" aria-label={t('detail.chartTimeframe')}>
        {RANGES.map((x) => (
          <button key={x.r} className={x.r === range ? 'active' : ''} aria-pressed={x.r === range} onClick={() => {
              setRange(x.r)
              saveRange(x.r)
            }}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="legend">
        <span className="legend-text num">
          {pick.picking ? (
            t('detail.pickPrice')
          ) : legend ? (
            <>
              <span className="muted">{fmtTime(intraday).format(new Date(legend.time * 1000))}</span>{' '}
              {kind === 'candle' ? (
                <>
                  {t('detail.ohlc', {
                    o: legend.o.toFixed(2),
                    h: legend.h.toFixed(2),
                    l: legend.l.toFixed(2),
                    c: legend.c.toFixed(2),
                  })}
                </>
              ) : (
                price(currency).format(legend.c)
              )}{' '}
              <span className="muted legend-vol">{t('detail.volumeShort', { v: compact.format(legend.v) })}</span>
            </>
          ) : (
            ' '
          )}
        </span>
        {change != null && <span className={`legend-chg ${dirOf(change)}`}>{pct.format(change)}</span>}
        <span className="kind">
          <button className={pick.picking ? 'active' : ''} aria-pressed={pick.picking} disabled={quote == null} onClick={pick.togglePick} aria-label={t('detail.pickAlert')} title={t('detail.pickAlert')}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />
            </svg>
          </button>
        </span>
        <span className="kind" role="group" aria-label={t('detail.chartType')}>
          <button className={kind === 'line' ? 'active' : ''} aria-pressed={kind === 'line'} onClick={() => setKind('line')} title={t('detail.chartLine')}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M3 17l5-6 4 3 6-8 3 3" />
            </svg>
          </button>
          <button className={kind === 'candle' ? 'active' : ''} aria-pressed={kind === 'candle'} onClick={() => setKind('candle')} title={t('detail.chartCandles')}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M7 3v4M7 15v6M17 3v8M17 17v4" />
              <rect x="5" y="7" width="4" height="8" rx="1" />
              <rect x="15" y="11" width="4" height="6" rx="1" />
            </svg>
          </button>
        </span>
      </div>
      <div className={pick.picking ? 'chartbox picking' : 'chartbox'}>
        <div ref={box} className="chart" data-testid="chart" />
        {loading && <div className="chart-cover sk" aria-hidden="true" />}
        {error && !loading && <p className="chart-cover msg muted">{t('detail.chartUnavailable')}</p>}
        {!loading && !error && meta?.empty && <p className="chart-cover msg muted">{t('detail.chartNoData')}</p>}
      </div>
      {priceRules(alerts).length > 0 && (
        <p className="muted tiny alerts-outside" data-testid="alerts-outside">
          {pick.outside > 0 ? t('detail.alertsOutside', { count: pick.outside }) : ' '}
        </p>
      )}
      <p className="muted tiny">
        {t('detail.chartAttribution')}{' '}
        <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">
          TradingView Lightweight Charts™
        </a>{' '}
        © TradingView, Inc.
      </p>
    </div>
  )
}

const toLegend = (b: Bar, time: number): Legend => ({ time, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })
const lastLegend = (bars: Bar[], times: number[]): Legend => {
  const n = bars.length - 1
  return n >= 0 && times.length === bars.length ? toLegend(bars[n], times[n]) : null
}
