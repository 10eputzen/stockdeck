import { useMemo, useSyncExternalStore } from 'react'

/** Gleiche Grenze wie im CSS (@media max-width: 767px). */
const NARROW = '(max-width: 767px)'

export function useNarrow(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(NARROW)
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    () => window.matchMedia(NARROW).matches,
  )
}

/** Bereiche der Navigation (Handy unten, Desktop oben: Watchlist, Markt und Portfolio). */
export type Route = 'liste' | 'suche' | 'markt' | 'portfolio' | 'konto'
const ROUTES: Route[] = ['liste', 'suche', 'markt', 'portfolio', 'konto']
const SYMBOL_RE = /^[A-Z0-9.\-:]{1,20}$/

/** Währung, mit der die Detailseite geöffnet wurde; übersteht Neuladen und Zurück. */
export function openedCurrency(state: unknown = window.history.state): string | null | undefined {
  return state && typeof state === 'object' && 'cur' in state ? (state as { cur: string | null }).cur : undefined
}

export type Loc = { route: Route; symbol: string | null }

/** Ansicht der Portfolio-Seite: Positionen (#/portfolio), Aktivitäten (#/portfolio/activity?pf=…&y=…&t=…&q=…) oder Steuerreport (#/portfolio/tax?pf=…&y=…). */
export type PfView = 'positions' | 'activity' | 'tax'
export type PfParams = { pf?: string; y?: string; t?: string; q?: string }
const PF_KEYS: (keyof PfParams)[] = ['pf', 'y', 't', 'q']

export function parsePortfolioHash(hash: string): { view: PfView; params: PfParams } {
  const h = hash.replace(/^#\/?/, '')
  const [path, query = ''] = h.split('?')
  const view: PfView | null = path === 'portfolio/activity' ? 'activity' : path === 'portfolio/tax' ? 'tax' : null
  if (!view) return { view: 'positions', params: {} }
  const sp = new URLSearchParams(query)
  const params: PfParams = {}
  for (const k of PF_KEYS) {
    const v = sp.get(k)
    if (v) params[k] = v
  }
  return { view, params }
}

export function portfolioHash(view: PfView, params: PfParams = {}): string {
  if (view === 'positions') return '#/portfolio'
  const sp = new URLSearchParams()
  for (const k of PF_KEYS) if (params[k]) sp.set(k, params[k]!)
  const q = sp.toString()
  return `#/portfolio/${view}${q ? `?${q}` : ''}`
}

export function parse(hash: string): Loc {
  const h = hash.replace(/^#\/?/, '').split('?')[0].replace(/^portfolio\/(activity|tax)$/, 'portfolio')
  if (h.startsWith('s/')) {
    const sym = decodeURIComponent(h.slice(2)).toUpperCase()
    return { route: 'liste', symbol: SYMBOL_RE.test(sym) ? sym : null }
  }
  return { route: ROUTES.includes(h as Route) ? (h as Route) : 'liste', symbol: null }
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

function toList() {
  window.history.replaceState(null, '', '#/')
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

function push(hash: string, extra?: object) {
  window.history.pushState({ stockdeckInApp: true, from: window.location.hash, ...extra }, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

/**
 * Einfaches Hash-Routing: #/ (Liste), #/suche, #/konto, #/s/AAPL (Detailseite).
 * Jeder Wechsel ist ein Verlaufseintrag, die Zurück-Taste funktioniert.
 */
export function useLocation() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  const loc = parse(hash)
  /** Zurück, wenn wir innerhalb der App hierher kamen; sonst (Direktlink) ohne Verlauf zur Liste. */
  const back = () => {
    if (window.history.state?.stockdeckInApp) return window.history.back()
    toList()
  }
  const go = (r: Route) => {
    if (r === loc.route && !loc.symbol) return
    // Zur Liste: über den Verlauf, wenn wir direkt von dort kamen, sonst ohne neuen Eintrag
    if (r === 'liste') return ['', '#', '#/'].includes(window.history.state?.from ?? '?') ? window.history.back() : toList()
    push(`#/${r}`)
  }
  /** `cur`: Währung der Herkunft (`null` = Handelswährung); ohne Angabe bestimmt sie die Detailseite selbst. */
  const open = (symbol: string, cur?: string | null) => push(`#/s/${encodeURIComponent(symbol)}`, cur === undefined ? undefined : { cur })
  return { loc, go, open, back }
}

/** Ansicht und Filter der Portfolio-Seite aus der Adresse; Filter ersetzen den Verlaufseintrag, der Ansichtswechsel nicht. */
export function usePortfolioView() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  const { view, params } = useMemo(() => parsePortfolioHash(hash), [hash])
  // Depot und Jahr gelten in beiden Filteransichten; Typ und Suche nur in den Aktivitäten
  const setView = (v: PfView) =>
    push(portfolioHash(v, v === 'activity' ? params : v === 'tax' ? { pf: params.pf, y: params.y } : {}))
  const setParams = (next: PfParams) => {
    window.history.replaceState(window.history.state, '', portfolioHash(view, next))
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }
  return { view, params, setView, setParams }
}
