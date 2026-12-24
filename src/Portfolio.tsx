import { useCallback, useEffect, useMemo, useState } from 'react'
import { afterServerRefresh, staleSymbols } from './lib/staleQuotes'
import { PullToRefresh } from './ui/PullToRefresh'
import { useTranslation } from 'react-i18next'
import { fetchAllRows } from '../supabase/functions/_shared/pagedRows.ts'
import { costMethodsOf, holdings } from '../supabase/functions/_shared/positions.ts'
import { CsvImport } from './CsvImport'
import { readCache, writeCache } from './lib/cache'
import { usePortfolioView, type PfView } from './lib/nav'
import { exportCsv } from './lib/csv'
import { applyExt } from './lib/extQuote'
import { useAmounts } from './lib/amounts'
import { pct } from './lib/format'
import {
  fetchFx,
  fetchProfiles,
  fetchQuotes,
  supabase,
  TX_COLS,
  type Portfolio,
  type Profile,
  type Quote,
  type Transaction,
} from './lib/supabase'
import { AnalysisCard } from './portfolio/AnalysisCard'
import { DatesCard } from './portfolio/DatesCard'
import { HistoryCard } from './portfolio/HistoryCard'
import { ActivityTab } from './portfolio/ActivityTab'
import { TaxTab } from './portfolio/TaxTab'
import { rebaseFx, txsIn } from './portfolio/currency'
import { useFxHistory } from './portfolio/useHistory'
import { useValues } from './portfolio/useValues'
import { ArchivedDepots } from './portfolio/ArchivedDepots'
import { PfMenu, PosHead, PosRow, TotalsCard, type Mode } from './portfolio/Rows'
import { pfDir as dirOf } from './portfolio/format'
import { TxDialog } from './TxDialog'
import { AmountsToggle } from './ui/AmountsToggle'
import { useDialogs } from './ui/useDialogs'

type Data = {
  portfolios: Portfolio[]
  txs: Transaction[]
  quotes: Record<string, Quote>
  fx: Record<string, number>
  profiles: Record<string, Profile>
}


/** Symbole in Blöcken zu 50 (Grenze der market-Function je Aufruf). */
const chunk = (symbols: string[]) =>
  Array.from({ length: Math.ceil(symbols.length / 50) }, (_, i) => symbols.slice(i * 50, i * 50 + 50))

const NONE: Portfolio[] = []

/** Letztes vollständiges Laden je Nutzer: ein Tab-Wechsel innerhalb von 30 s lädt nicht alles erneut. */
const lastLoaded = new Map<string, number>()
const RELOAD_MS = 30_000

/** Depots, Transaktionen, Kurse und EZB-Kurse laden; der letzte Stand liegt sofort aus dem Cache vor. */
function usePortfolio(userId: string) {
  const { t } = useTranslation()
  const key = `pf1:${userId}`
  const [data, setData] = useState<Data | null>(() => readCache<Data>(key))
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const loadInner = useCallback(async () => {
    const [pf, tx, fx] = await Promise.all([
      supabase.from('portfolios').select('id, name, currency, position, collapsed, archived, cost_method').order('position'),
      fetchAllRows((from, to) => supabase.from('transactions').select(TX_COLS).order('date').order('created_at').order('id').range(from, to))
        .then((data) => ({ data, error: null }), (error) => ({ data: null, error })),
      fetchFx().catch(() => null),
    ])
    if (pf.error || tx.error) {
      setError(t('portfolio.loadError'))
      return
    }
    const txs = tx.data as Transaction[]
    const rates = fx?.rates ?? readCache<Data>(key)?.fx ?? { EUR: 1 }
    const symbols = [...new Set(holdings(txs, rates).filter((h) => h.quantity > 0).map((h) => h.symbol))]
    const chunks = chunk(symbols)
    const byKey = <T extends { symbol: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.symbol, x]))
    // Logos und Namen sind Zierde und dürfen nachkommen, die Zahlen warten nicht darauf
    const profiles = Promise.all(chunks.map((c) => fetchProfiles(c).catch(() => []))).then((r) => byKey(r.flat()))
    // Gespeicherte Kurse sofort, die veralteten unten kurz danach frisch
    const qs = (await Promise.all(chunks.map((c) => fetchQuotes(c, { start: true }).catch(() => [])))).flat()
    setError(null)
    lastLoaded.set(key, Date.now())
    setData((old) => ({
      portfolios: pf.data,
      txs,
      fx: rates,
      // Fehlt ein Kurs gerade, den letzten bekannten behalten
      quotes: { ...(old?.quotes ?? {}), ...byKey(qs) },
      profiles: old?.profiles ?? {},
    }))
    const addProfiles = profiles.then((ps) => setData((old) => old && { ...old, profiles: { ...old.profiles, ...ps } }))
    const stale = staleSymbols(symbols, qs)
    if (stale.length === 0) return addProfiles
    await afterServerRefresh()
    const fresh = (await Promise.all(chunk(stale).map((c) => fetchQuotes(c).catch(() => [])))).flat()
    if (fresh.length)
      setData((old) => old && { ...old, quotes: { ...old.quotes, ...byKey(fresh) } })
    await addProfiles
  }, [key, t])
  const load = useCallback(async () => {
    setRefreshing(true)
    try {
      await loadInner()
    } finally {
      setRefreshing(false)
    }
  }, [loadInner])
  useEffect(() => {
    // Gerade erst geladen (Hin- und Herwechseln der Tabs): Stand aus dem Cache reicht
    if (readCache<Data>(key) && Date.now() - (lastLoaded.get(key) ?? 0) < RELOAD_MS) return
    load()
  }, [key, load])
  useEffect(() => {
    if (data) writeCache(key, data)
  }, [key, data])
  return { data, setData, error, load, refreshing }
}

export function PortfolioPage({
  userId,
  narrow,
  preferExt,
  total,
  onOpen,
  onToast,
}: {
  userId: string
  narrow: boolean
  /** Einstellung: außerhalb der Handelszeit mit dem vor-/nachbörslichen Kurs rechnen */
  preferExt: boolean
  /** Einstellung: Währung der Gesamtsumme */
  total: string
  /** `cur`: Währung der Stelle, von der aus geöffnet wird */
  onOpen: (symbol: string, cur?: string | null) => void
  onToast: (text: string) => void
}) {
  const { t } = useTranslation()
  const { money } = useAmounts()
  const { data, setData, error, load, refreshing } = usePortfolio(userId)
  const [mode, setMode] = useState<Mode>(() => {
    try {
      return localStorage.getItem('pf-mode') === 'total' ? 'total' : 'day'
    } catch {
      return 'day'
    }
  })
  const pick = (m: Mode) => {
    setMode(m)
    try {
      localStorage.setItem('pf-mode', m)
    } catch {
      /* ohne Speicher bleibt es bei der Sitzung */
    }
  }
  const { view: pfView, params, setView, setParams } = usePortfolioView()
  const activityView = pfView === 'activity'
  const taxView = pfView === 'tax'
  const listView = activityView || taxView
  const { confirm, prompt } = useDialogs()
  const [dialog, setDialog] = useState<null | 'tx' | 'csv'>(null)
  const rawQuotes = data?.quotes
  const quotes = useMemo(() => rawQuotes && applyExt(rawQuotes, preferExt), [rawQuotes, preferExt])
  const methods = useMemo(() => costMethodsOf(data?.portfolios ?? []), [data?.portfolios])
  const { view, total: totalCur, totalPending, pending } = useValues({
    txs: data?.txs,
    quotes,
    fx: data?.fx,
    total,
    depots: data?.portfolios ?? NONE,
    methods,
    live: true,
  })
  // Dividenden-Karte in der Gesamtwährung: jede Zahlung zum Kurs ihres Tages
  const divs = useMemo(() => (totalCur === 'EUR' ? [] : (data?.txs.filter((x) => x.type === 'dividend') ?? [])), [data, totalCur])
  const divFrom = divs.reduce<string | null>((m, x) => (m == null || x.date < m ? x.date : m), null)
  const divCurrencies = useMemo(
    () => (divs.length ? [...new Set([...divs.map((x) => (x.currency === 'GBX' || x.currency === 'GBp' ? 'GBP' : x.currency)), 'USD'])].filter((c) => c !== 'EUR').sort() : []),
    [divs],
  )
  const divHist = useFxHistory(divFrom, divCurrencies)
  const inTotal = useMemo(
    () => data && { txs: txsIn(data.txs, totalCur, data.fx, divHist ?? {}), fx: rebaseFx(data.fx, totalCur) },
    [data, totalCur, divHist],
  )
  // Hinweis, sobald ein gehaltener Wert mit dem vor-/nachbörslichen Kurs bewertet ist
  const extUsed = !!view?.positions.some((p) => quotes?.[p.symbol]?.ext_applied)

  async function toggle(p: Portfolio) {
    setData((d) => d && { ...d, portfolios: d.portfolios.map((x) => (x.id === p.id ? { ...x, collapsed: !x.collapsed } : x)) })
    await supabase.from('portfolios').update({ collapsed: !p.collapsed }).eq('id', p.id)
  }
  async function addPortfolio() {
    const name = (await prompt({ title: t('portfolio.newDepotTitle'), label: t('portfolio.nameLabel'), confirmLabel: t('portfolio.createConfirm') }))?.trim()
    if (!name) return
    const { error } = await supabase.from('portfolios').insert({ name: name.slice(0, 60), position: data?.portfolios.length ?? 0 })
    onToast(error ? (error.code === '23505' ? t('portfolio.depotExists') : t('portfolio.createError')) : t('portfolio.depotCreated', { name }))
    load()
  }
  async function renamePortfolio(p: Portfolio) {
    const name = (await prompt({ title: t('portfolio.renameDepotTitle'), label: t('portfolio.newNameLabel'), initial: p.name }))?.trim()
    if (!name || name === p.name) return
    const { error } = await supabase.from('portfolios').update({ name: name.slice(0, 60) }).eq('id', p.id)
    if (error) onToast(t('portfolio.renameError'))
    load()
  }
  async function setCostMethod(p: Portfolio) {
    const cost_method = p.cost_method === 'fifo' ? 'average' : 'fifo'
    setData((d) => d && { ...d, portfolios: d.portfolios.map((x) => (x.id === p.id ? { ...x, cost_method } : x)) })
    const { error } = await supabase.from('portfolios').update({ cost_method }).eq('id', p.id)
    onToast(error ? t('portfolio.costMethodError') : t(cost_method === 'fifo' ? 'portfolio.costMethodSetFifo' : 'portfolio.costMethodSetAverage', { name: p.name }))
    load()
  }
  /** `shown`: angezeigte Währung (ohne Dollarkurs Euro, auch wenn Dollar gespeichert ist) */
  async function setCurrency(p: Portfolio, shown: string) {
    const currency = shown === 'USD' ? 'EUR' : 'USD'
    setData((d) => d && { ...d, portfolios: d.portfolios.map((x) => (x.id === p.id ? { ...x, currency } : x)) })
    const { error } = await supabase.from('portfolios').update({ currency }).eq('id', p.id)
    onToast(error ? t('portfolio.currencyError') : t(currency === 'USD' ? 'portfolio.currencySetUsd' : 'portfolio.currencySetEur', { name: p.name }))
    load()
  }
  async function setArchived(p: Portfolio, archived: boolean) {
    setData((d) => d && { ...d, portfolios: d.portfolios.map((x) => (x.id === p.id ? { ...x, archived } : x)) })
    const { error } = await supabase.from('portfolios').update({ archived }).eq('id', p.id)
    onToast(error ? t('portfolio.archiveError') : t(archived ? 'portfolio.depotArchived' : 'portfolio.depotRestored', { name: p.name }))
    load()
  }
  async function deletePortfolio(p: Portfolio) {
    const n = data?.txs.filter((tx) => tx.portfolio_id === p.id).length ?? 0
    if (!(await confirm({ title: t('portfolio.deleteDepotTitle', { name: p.name }), message: t('portfolio.deleteDepotMessage', { count: n }), confirmLabel: t('portfolio.deleteConfirm'), danger: true }))) return
    const { error } = await supabase.from('portfolios').delete().eq('id', p.id)
    onToast(error ? t('portfolio.deleteError') : t('portfolio.depotDeleted', { name: p.name }))
    load()
  }

  function exportTxs(p?: Portfolio) {
    if (!data) return
    const txs = p ? data.txs.filter((tx) => tx.portfolio_id === p.id) : data.txs
    const slug = p ? p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'depot' : 'all'
    const url = URL.createObjectURL(new Blob(['\ufeff' + exportCsv(txs, data.portfolios)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `stockdeck-${slug}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    onToast(t('portfolio.exported', { count: txs.length }))
  }

  const done = (text: string) => {
    setDialog(null)
    onToast(text)
    load()
  }

  const loading = !data
  const empty = data && data.portfolios.length === 0
  const activeDepots = data?.portfolios.filter((p) => !p.archived) ?? []
  const archivedDepots = data?.portfolios.filter((p) => p.archived) ?? []
  const viewSwitch = (
    <div className={`pf-viewrow ${listView ? 'solo' : ''}`}>
      <div className={`seg pf-view ${narrow ? 'wide' : ''}`} role="group" aria-label={t('portfolio.activity.viewAria')}>
        {(['positions', 'activity', 'tax'] as PfView[]).map((v) => (
          <button key={v} className={pfView === v ? 'on' : ''} aria-pressed={pfView === v} onClick={() => pfView !== v && setView(v)}>
            {t(v === 'positions' ? 'portfolio.activity.tabPositions' : v === 'activity' ? 'portfolio.activity.tabActivity' : 'portfolio.tax.tab')}
          </button>
        ))}
      </div>
      <AmountsToggle />
    </div>
  )
  return (
    <section className="pf">
      <div className={`refreshbar ${refreshing ? 'on' : ''}`} aria-hidden="true" />
      <PullToRefresh onRefresh={load} enabled={narrow} />
      <div className="listhead">
        <h1>{t('portfolio.title')}</h1>
        {!narrow && viewSwitch}
        {!listView && (
          <div className="seg" role="group" aria-label={t('portfolio.changeModeAria')}>
            <button className={mode === 'day' ? 'on' : ''} aria-pressed={mode === 'day'} onClick={() => pick('day')}>
              {t('portfolio.today')}
            </button>
            <button className={mode === 'total' ? 'on' : ''} aria-pressed={mode === 'total'} onClick={() => pick('total')}>
              {t('portfolio.total')}
            </button>
          </div>
        )}
        <div className={narrow ? 'mtools' : 'tools'}>
          {narrow && (
            <button className={`ghost iconbtn refreshbtn ${refreshing ? 'spin' : ''}`} onClick={() => load()} aria-label={t('portfolio.refresh')} title={t('portfolio.refresh')}>
              <span><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.5-5.8" /><path d="M20 4v5h-5" /></svg></span>
            </button>
          )}
          {!listView && (
            <button className="ghost" onClick={() => setDialog('tx')} disabled={loading}>
              {narrow ? t('portfolio.addTxShort') : t('portfolio.addTx')}
            </button>
          )}
          <button className="ghost" onClick={() => setDialog('csv')} disabled={loading}>
            {t('portfolio.import')}
          </button>
          {!narrow && (
            <button className="ghost" onClick={() => exportTxs()} disabled={!data?.txs.length}>
              {t('portfolio.export')}
            </button>
          )}
          {!narrow && (
            <button className="ghost" onClick={addPortfolio} disabled={loading}>
              {t('portfolio.addDepot')}
            </button>
          )}
        </div>
      </div>
      {narrow && viewSwitch}
      {error && <p className="error small">{error}</p>}

      {activityView && (
        <ActivityTab data={data ?? undefined} params={params} setParams={setParams} narrow={narrow} onSaved={done} onImport={() => setDialog('csv')} />
      )}
      {taxView && <TaxTab userId={userId} data={data ?? undefined} params={params} setParams={setParams} narrow={narrow} onToast={onToast} />}
      {!listView && (
        <>
      <TotalsCard t={view?.totals} currency={totalCur} pending={totalPending} />
      {extUsed && <p className="muted small pf-exthint">{t('portfolio.extPrices')}</p>}

      {(!data || data.txs.length > 0) && <HistoryCard userId={userId} txs={data?.txs} fx={data?.fx} quotes={quotes} methods={methods} total={totalCur} />}

      {empty ? (
        <div className="mcard pf-empty">
          <p>{t('portfolio.emptyHint')}</p>
          <div className="tools">
            <button className="primary" onClick={addPortfolio}>
              {t('portfolio.createDepot')}
            </button>
            <button className="ghost" onClick={() => setDialog('csv')}>
              {t('portfolio.importCsv')}
            </button>
          </div>
        </div>
      ) : (
        <div className={`watch pf-list ${refreshing && !loading ? 'stale' : ''}`}>
          {!narrow && <PosHead mode={mode} />}
          {loading
            ? Array.from({ length: 5 }, (_, i) => <PosRow key={i} mode={mode} narrow={narrow} />)
            : activeDepots.map((p) => {
                const { positions: rows, totals: tot, currency } = view!.byDepot[p.id]
                const wait = pending.has(p.id)
                const headPct = mode === 'day' ? tot.day_pct : wait ? null : tot.gain_pct
                return (
                  <div key={p.id} className="group">
                    <div className="grouphead pf-head">
                      <button
                        className="ghost icon chev"
                        aria-expanded={!p.collapsed}
                        aria-label={p.collapsed ? t('portfolio.expandDepot', { name: p.name }) : t('portfolio.collapseDepot', { name: p.name })}
                        onClick={() => toggle(p)}
                      >
                        {p.collapsed ? '▸' : '▾'}
                      </button>
                      <button className="groupname static grow" onClick={() => toggle(p)}>
                        {p.name} <span className="muted small-count">{rows.length}</span>
                      </button>
                      <span className="num pf-headval">{money(currency).format(tot.value)}</span>
                      <span className={`num small pf-headchg ${headPct == null ? '' : dirOf(mode === 'day' ? tot.day : tot.gain)}`}>
                        {headPct == null ? '' : pct.format(headPct)}
                      </span>
                      <PfMenu currency={currency} onCurrency={() => setCurrency(p, currency)} costMethod={p.cost_method} onCostMethod={() => setCostMethod(p)} onArchive={rows.length === 0 ? () => setArchived(p, true) : undefined} onRename={() => renamePortfolio(p)} onExport={() => exportTxs(p)} onDelete={() => deletePortfolio(p)} />
                    </div>
                    {!p.collapsed &&
                      (rows.length ? (
                        rows.map((r) => (
                          <PosRow key={r.symbol} r={r} mode={mode} narrow={narrow} logo={data.profiles[r.symbol]?.logo_url} name={data.profiles[r.symbol]?.name} currency={currency} pending={wait} onOpen={() => onOpen(r.symbol, currency)} />
                        ))
                      ) : (
                        <p className="muted small pf-none">{t('portfolio.noOpenPositions')}</p>
                      ))}
                  </div>
                )
              })}
        </div>
      )}
      {/* erst mit den Tageskursen, sonst sprängen die Dividenden */}
      {data && view && data.portfolios.length > 0 && (!divs.length || divHist) && (
        <AnalysisCard positions={view.positions} portfolios={data.portfolios} profiles={data.profiles} txs={inTotal!.txs} fx={inTotal!.fx} currency={totalCur} onOpen={(s) => onOpen(s, totalCur)} />
      )}
      {data && view && data.portfolios.length > 0 && <DatesCard positions={view.positions} portfolios={data.portfolios} profiles={data.profiles} fx={inTotal!.fx} currency={totalCur} onOpen={(s) => onOpen(s, totalCur)} />}
      {archivedDepots.length > 0 && <ArchivedDepots depots={archivedDepots} onRestore={(p) => setArchived(p, false)} />}
      {data && data.portfolios.length > 0 && (
        <p className="muted small">{t('portfolio.valuationNote')}</p>
      )}
        </>
      )}

      {dialog === 'tx' && data && <TxDialog portfolios={activeDepots} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog === 'csv' && data && (
        <CsvImport
          portfolios={activeDepots}
          knownIds={new Set(data.txs.map((tx) => tx.external_id).filter((x): x is string => Boolean(x)))}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </section>
  )
}
