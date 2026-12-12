import { useCallback, useEffect, useRef, useState } from 'react'
import { marketActive } from '../lib/marketHours'
import { fetchMarketMap, type MarketMapData } from '../lib/supabase'

/** The server rebuilds the snapshot at most every 5 minutes, so polling faster is pointless. */
export const MARKET_POLL_MS = 5 * 60_000

/** Loads the market map; polls while the page is visible and the US market is active. */
export function useMarketMap() {
  const [data, setData] = useState<MarketMapData | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [refreshing, setRefreshing] = useState(false)
  const alive = useRef(true)

  const load = useCallback(async () => {
    setRefreshing(true)
    try {
      const map = await fetchMarketMap()
      if (!alive.current) return
      // Same snapshot: keep the old object, so nothing re-renders or moves
      setData((old) => (old && map && old.as_of === map.as_of && old.session === map.session && old.partial === map.partial && old.items.length === map.items.length ? old : map))
      setState('ok')
    } catch {
      if (alive.current) setState((s) => (s === 'ok' ? s : 'error'))
    } finally {
      if (alive.current) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    alive.current = true
    load()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && marketActive()) load()
    }, MARKET_POLL_MS)
    return () => {
      alive.current = false
      window.clearInterval(id)
    }
  }, [load])

  // While the server is still filling company profiles (cold start), ask again shortly
  const partial = data?.partial === true
  useEffect(() => {
    if (!partial || refreshing) return
    const id = window.setTimeout(load, 8_000)
    return () => window.clearTimeout(id)
  }, [partial, refreshing, load])

  return { data, state, refreshing, reload: load }
}
