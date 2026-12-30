import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { CloseSeries } from '../../supabase/functions/_shared/closeMerge.ts'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string

/** Ablage der Sitzung im Browser; gleicher Name wie der Standard von supabase-js, damit niemand abgemeldet wird. */
const STORAGE_KEY = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`

export const supabase = createClient(url, key, {
  // Sitzung im Browser halten und still erneuern; PKCE statt Token im URL-Fragment
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: STORAGE_KEY },
})

/**
 * Nutzer der gespeicherten Sitzung, ohne auf die Erneuerung des Tokens zu warten. Damit zeigt die App
 * die Liste aus dem Browser-Cache sofort; ist die Sitzung ungültig, meldet supabase-js gleich danach ab.
 */
export function storedUser(): { id: string; email?: string } | null {
  try {
    const user = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')?.user
    return typeof user?.id === 'string' ? { id: user.id, email: user.email } : null
  } catch {
    return null
  }
}

export type Quote = {
  symbol: string
  price: number
  change: number
  change_pct: number
  prev_close: number
  day_high: number
  day_low: number
  quote_time: string | null
  fetched_at: string
  ext_session: 'pre' | 'post' | null
  ext_price: number | null
  ext_change_pct: number | null
  ext_time: string | null
  /** USD bei US-Werten, sonst Landeswährung (Yahoo) */
  currency?: string | null
  /** Nur im Browser: Kurs ist der vor-/nachbörsliche Preis (Einstellung), siehe `withExt` */
  ext_applied?: 'pre' | 'post'
  /** Nur im Browser: der ersetzte Schlusskurs */
  close_price?: number
}

export type Profile = { symbol: string; name: string | null; logo_url: string | null }

export type WatchItem = {
  id: string
  symbol: string
  name: string | null
  group_id: string | null
  position: number
}
/** `currency`: Anzeigewährung der Gruppe, leer = Handelswährung. Fehlt in älteren Browser-Ständen. */
export type Group = { id: string; name: string; position: number; collapsed: boolean; currency?: string | null }

/** Geteilte Liste: Besitzer lädt per E-Mail ein, alle Mitglieder bearbeiten die Werte. */
export type SharedList = {
  id: string
  name: string
  owner_id: string
  owner_name: string
  members: { email: string }[]
}
export type SharedItem = {
  id: string
  list_id: string
  symbol: string
  name: string | null
  added_by: string | null
  added_by_name: string
  position: number
}
export type SearchResult = { symbol: string; name: string }

/** Abmelden nur auf diesem Gerät: andere Geräte und der MCP-Connector behalten ihre Sitzung (Standard wäre `global`). */
export const signOutThisDevice = () => supabase.auth.signOut({ scope: 'local' })

async function market<T>(body: object): Promise<T> {
  // Ohne Sitzung würde supabase-js mit dem öffentlichen Schlüssel anfragen; die 403 darauf sähe wie „Kein Zugang“ aus
  const { data: auth } = await supabase.auth.getSession()
  if (!auth.session) {
    // Nichts mehr gespeichert: zum Login. Sonst ließ sich das Token gerade nicht erneuern (offline), Sitzung behalten
    if (!storedUser()) await signOutThisDevice()
    throw new Error('no session')
  }
  const { data, error } = await supabase.functions.invoke('market', { body })
  if (error) {
    // Token abgelehnt: erneuern; ist die Sitzung ungültig, meldet supabase-js ab und die App zeigt den Login
    if (httpStatus(error) === 401) {
      const { error: refresh } = await supabase.auth.refreshSession()
      if (refresh && !isAuthRetryableFetchError(refresh)) await signOutThisDevice()
    }
    throw error
  }
  return data as T
}

/** HTTP-Status einer fehlgeschlagenen Function-Anfrage (`undefined` bei Netzfehlern). */
export const httpStatus = (e: unknown): number | undefined => {
  const ctx = (e as { context?: unknown } | null)?.context
  return ctx instanceof Response ? ctx.status : undefined
}

export type StartData = {
  admin: boolean
  items: WatchItem[]
  groups: Group[]
  /** `null`: geteilte Listen gerade nicht lesbar, die eigene Liste gilt trotzdem */
  sharedLists: SharedList[] | null
  sharedItems: SharedItem[] | null
  /** Gespeicherte Kurse, auch ältere; die frischen holt die App kurz danach */
  quotes: Quote[]
}

/** App-Start in einem Aufruf: Liste, Gruppen, geteilte Listen, Admin-Recht und sofort verfügbare Kurse. */
export const fetchStart = () => market<StartData>({ action: 'start' })

/** Logos, Quartalstermine und Analysten-Signale in einem Aufruf. */
export const fetchExtras = (symbols: string[]) =>
  market<{ profiles: Profile[]; events: EarningsEvent[]; signals: Signals[] }>({ action: 'extras', symbols }).then((d) => ({
    ...d,
    profiles: d.profiles.map((p) => (p.logo_url?.startsWith('/') ? { ...p, logo_url: url + p.logo_url } : p)),
  }))

/**
 * `swr`: Server liefert bis 15 min alte Kurse sofort und erneuert im Hintergrund (für das Polling).
 * `start`: jeder gespeicherte Kurs sofort, egal wie alt (Seitenstart; frische Kurse danach holen).
 */
export const fetchQuotes = (symbols: string[], opts: { swr?: boolean; start?: boolean } = {}) =>
  market<{ quotes: Quote[] }>({
    action: 'quotes',
    symbols,
    ...(opts.swr ? { swr: true } : {}),
    ...(opts.start ? { start: true } : {}),
  }).then((d) => d.quotes)

export const searchSymbols = (q: string) =>
  market<{ results: SearchResult[] }>({ action: 'search', q }).then((d) => d.results)

// Eigene Logo-Kopien kommen als Pfad unter der Supabase-URL (siehe Edge Function `market`)
export const fetchProfiles = (symbols: string[]) =>
  market<{ profiles: Profile[] }>({ action: 'profiles', symbols }).then((d) =>
    d.profiles.map((p) => (p.logo_url?.startsWith('/') ? { ...p, logo_url: url + p.logo_url } : p)),
  )

export type ChartRange = '1d' | '5d' | '1mo' | '6mo' | 'ytd' | '1y' | '5y' | 'max'
export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number }
export type ChartData = {
  symbol: string
  range: ChartRange
  interval: string
  gmtoffset: number
  prev_close: number | null
  more: boolean
  bars: Bar[]
  /** Kurswährung laut Yahoo (ab neuerer Edge Function) */
  currency?: string | null
  /** Splits im Zeitraum (Unix-Sekunden, Faktor neu/alt), Kurse sind bereinigt */
  splits?: { t: number; factor: number }[]
}

/** Höchstzahl Werte je Aufruf von `closes` (Grenze der market-Function). */
const HISTORY_CHUNK = 40

/**
 * Tägliche Schlusskurse vieler Werte ab `from`. Werte ohne Kurse fehlen in `series`; `failed` nennt die Werte,
 * deren Abruf gescheitert ist.
 */
export async function fetchCloses(symbols: string[], from: string): Promise<{ series: Record<string, CloseSeries>; failed: string[] }> {
  const chunks = Array.from({ length: Math.ceil(symbols.length / HISTORY_CHUNK) }, (_, i) => symbols.slice(i * HISTORY_CHUNK, (i + 1) * HISTORY_CHUNK))
  const failed: string[] = []
  const parts = await Promise.all(
    chunks.map((c) =>
      market<{ series: Record<string, CloseSeries> }>({ action: 'closes', symbols: c, from }).then(
        (d) => d.series,
        () => {
          failed.push(...c)
          return {}
        },
      ),
    ),
  )
  return { series: Object.assign({}, ...parts), failed }
}

export type NewsItem = { time: string; headline: string; source: string; summary: string; url: string; image: string | null }

export const fetchChart = (symbol: string, range: ChartRange, before?: number) =>
  market<ChartData>({ action: 'chart', symbol, range, ...(before ? { before } : {}) })

/** Eine Seite News (10 Stück) samt Gesamtzahl; Bilder lädt der Server je Seite nach. */
export const fetchNews = (symbol: string, offset = 0) =>
  market<{ news: NewsItem[]; total: number }>({ action: 'news', symbol, offset })

export type EarningsEvent = {
  symbol: string
  next_date: string | null
  hour: 'bmo' | 'amc' | 'dmh' | null
  quarter: number | null
  fiscal_year: number | null
  eps_estimate: number | null
  revenue_estimate: number | null
  estimated?: boolean
}

/** Nächster Quartalstermin je Symbol (Server-Cache 24 h). */
export type Signals = {
  symbol: string
  analysts: {
    strong_buy: number
    buy: number
    hold: number
    sell: number
    strong_sell: number
    score: number | null
    label: 'Stark kaufen' | 'Kaufen' | 'Halten' | 'Verkaufen' | 'Stark verkaufen' | null
  } | null
  target: { mean: number; high: number | null; low: number | null; count: number | null; currency: string | null } | null
  earnings: { quarter: string; actual: number | null; estimate: number | null; surprise_pct: number | null }[]
  insiders: {
    months: number
    buys: number
    sells: number
    buy_value: number
    sell_value: number
    recent: { name: string; date: string; buy: boolean; shares: number; price: number | null }[]
  } | null
  short: { pct_float: number | null; days_to_cover: number | null; date: string | null } | null
  technicals: {
    high52: number | null
    from_high_pct: number | null
    sma200: number | null
    vs_sma200_pct: number | null
    rsi14: number | null
  } | null
  fetched_at: string
}

export const fetchSignals = (symbols: string[]) =>
  market<{ signals: Signals[] }>({ action: 'signals', symbols }).then((d) => d.signals)

export const fetchEvents = (symbols: string[]) =>
  market<{ events: EarningsEvent[] }>({ action: 'events', symbols }).then((d) => d.events)

export type Dividend = {
  symbol: string
  ex_date: string | null
  pay_date: string | null
  last_amount: number | null
  last_date: string | null
  currency: string | null
}

export const fetchDividends = (symbols: string[]) =>
  market<{ dividends: Dividend[] }>({ action: 'dividends', symbols }).then((d) => d.dividends)

export type Metrics = {
  symbol: string
  currency: string | null
  market_cap: number | null
  pe: number | null
  ps: number | null
  pb: number | null
  eps: number | null
  dividend_yield: number | null
  beta: number | null
  week52_high: number | null
  week52_low: number | null
  gross_margin: number | null
  operating_margin: number | null
  net_margin: number | null
  revenue_growth: number | null
  eps_growth: number | null
  roe: number | null
  source: 'finnhub' | 'yahoo' | 'yahoo-range'
}

export const fetchMetrics = (symbol: string) =>
  market<{ metrics: Metrics }>({ action: 'metrics', symbol }).then((d) => d.metrics)

import type { CostMethod, TxType } from '../../supabase/functions/_shared/positions.ts'
export type { CostMethod, CostMethods, Tx, TxType, FxRates, Holding, Position, Totals } from '../../supabase/functions/_shared/positions.ts'

export type Portfolio = { id: string; name: string; currency: string; position: number; collapsed: boolean; archived: boolean; cost_method: CostMethod }

export type Transaction = {
  id: string
  portfolio_id: string
  symbol: string
  isin: string | null
  name: string | null
  type: TxType
  date: string
  quantity: number
  price: number
  currency: string
  fees: number
  taxes: number
  fx_rate: number | null
  note: string | null
  source: string
  external_id: string | null
  created_at: string
}

export const TX_COLS =
  'id, portfolio_id, symbol, isin, name, type, date, quantity, price, currency, fees, taxes, fx_rate, note, source, external_id, created_at'

/** EZB-Tageskurse (Einheiten je 1 EUR). */
export const fetchFx = () => market<{ date: string; rates: Record<string, number> }>({ action: 'fx' })

/** EZB-Tageskurse als Zeitreihe ab `from` für die Steuerrechnung ({ "2026-01-02": { USD: 1.03 } }). */
export const fetchFxSeries = (from: string, currencies: string[]) =>
  market<{ rates: Record<string, Record<string, number>> }>({ action: 'fx_series', from, currencies }).then((d) => d.rates)

/** ISINs → Kurssymbole (OpenFIGI/Yahoo, serverseitig gemerkt). */
export const resolveIsins = (isins: string[]) =>
  market<{ results: { isin: string; symbol: string | null; name: string | null }[] }>({ action: 'resolve', isins }).then(
    (d) => d.results,
  )

export type MarketSector =
  | 'tech' | 'communication' | 'consumer_disc' | 'consumer_staples' | 'health' | 'financials'
  | 'industrials' | 'energy' | 'materials' | 'utilities' | 'real_estate'
export type MarketItem = { symbol: string; name: string | null; sector: MarketSector; cap: number; price: number; change_pct: number; logo: string | null }
export type MarketMapData = { as_of: string; session: 'open' | 'closed'; items: MarketItem[]; partial?: boolean }

/** Shared snapshot of the largest US stocks; `null` when the data provider has none. */
export const fetchMarketMap = () =>
  market<{ map: MarketMapData | null }>({ action: 'market_map' }).then((d) =>
    d.map
      ? { ...d.map, items: d.map.items.map((i) => (i.logo?.startsWith('/') ? { ...i, logo: url + i.logo } : i)) }
      : null,
  )
