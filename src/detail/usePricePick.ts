import type { IChartApi, ISeriesApi, MouseEventParams, Time } from 'lightweight-charts'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { AlertRule } from '../lib/alerts'
import { themeColors } from '../lib/chartTheme'
import { THEME_EVENT } from '../lib/theme'
import { addAlertLines, countOutside } from './alertLines'
import { pickAlert, type Picked } from './pricePick'

type Refs = {
  box: RefObject<HTMLDivElement | null>
  chart: RefObject<IChartApi | null>
  candles: RefObject<ISeriesApi<'Candlestick'> | null>
  line: RefObject<ISeriesApi<'Area'> | null>
}

/**
 * Alarmlinien und Preiswahl im Chart. `view` ändert sich, wenn neu gezeichnet wurde (Daten, Zeitraum, Darstellung).
 * Die Preiswahl endet nach einer Wahl, mit Escape und bei Wechsel des Zeitraums.
 */
export function usePricePick(refs: Refs, o: { rules: AlertRule[]; quote: number | null; candle: boolean; range: string; view: unknown; onPick: (p: Picked) => void }) {
  const [picking, setPicking] = useState(false)
  const [outside, setOutside] = useState(0)
  const [theme, setTheme] = useState(0)
  const latest = useRef({ ...o, picking })
  latest.current = { ...o, picking }

  useEffect(() => {
    const bump = () => setTheme((n) => n + 1)
    window.addEventListener(THEME_EVENT, bump)
    return () => window.removeEventListener(THEME_EVENT, bump)
  }, [])
  useEffect(() => setPicking(false), [o.range])
  useEffect(() => {
    if (!picking) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPicking(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [picking])

  useEffect(() => {
    const series = [refs.candles.current, refs.line.current].filter((s) => s != null)
    return addAlertLines(series, o.rules, themeColors().accent)
  }, [o.rules, theme, refs.candles, refs.line])

  // Zählen, sobald die Skala neu berechnet ist (zwei Frames später)
  useEffect(() => {
    const api = refs.chart.current
    if (!api) return
    let frame = 0
    const count = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const s = latest.current.candle ? refs.candles.current : refs.line.current
          if (s && s.data().length) setOutside(countOutside(latest.current.rules, (p) => s.priceToCoordinate(p), api.paneSize().height))
        })
      })
    }
    count()
    api.timeScale().subscribeVisibleLogicalRangeChange(count)
    return () => {
      cancelAnimationFrame(frame)
      refs.chart.current?.timeScale().unsubscribeVisibleLogicalRangeChange(count)
    }
  }, [o.rules, o.candle, o.view, refs.chart, refs.candles, refs.line])

  useEffect(() => {
    const api = refs.chart.current
    const el = refs.box.current
    if (!api || !el) return
    const choose = (y: number) => {
      const { quote, candle, onPick } = latest.current
      const s = candle ? refs.candles.current : refs.line.current
      if (!s || quote == null) return
      const picked = pickAlert(s.coordinateToPrice(y), quote, y, api.paneSize().height)
      if (!picked) return
      setPicking(false)
      onPick(picked)
    }
    const click = (p: MouseEventParams<Time>) => latest.current.picking && p.point && choose(p.point.y)
    // Rechtsklick nur mit Maus; langes Drücken auf Touch soll nichts auslösen
    const menu = (e: MouseEvent) => {
      if (!window.matchMedia('(pointer: fine)').matches || latest.current.quote == null) return
      e.preventDefault()
      choose(e.clientY - el.getBoundingClientRect().top)
    }
    api.subscribeClick(click)
    el.addEventListener('contextmenu', menu)
    return () => {
      el.removeEventListener('contextmenu', menu)
      refs.chart.current?.unsubscribeClick(click)
    }
  }, [refs.box, refs.chart, refs.candles, refs.line])

  return { picking, togglePick: () => setPicking((v) => !v), outside }
}
