import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import '../i18n'
import { setHideAmounts } from '../lib/hideAmounts'
import type { Portfolio, Position, Totals, Transaction } from '../lib/supabase'
import { AnalysisCard } from './AnalysisCard'
import { BenchmarkRows } from './BenchmarkRow'
import { PosRow, TotalsCard } from './Rows'

// Auffällige Zahlen, die nirgends sonst im Markup vorkommen können
const totals: Totals = { value: 91817, cost: 81716, gain: 10101, gain_pct: 0.1236, day: 4343, day_pct: 0.0497 }
const position = {
  portfolio_id: 'p1',
  symbol: 'AAA',
  name: 'Alpha',
  currency: 'EUR',
  quantity: 7373,
  cost: 7373 * 11,
  price: 13,
  value: 7373 * 13,
  day: 5151,
  gain: 7373 * 2,
  gain_pct: 2 / 11,
  share: 0.421,
} as unknown as Position

const plain = (html: string) => html.replace(/\s/g, ' ')

beforeAll(() => {
  const store = new Map<string, string>()
  globalThis.localStorage ??= {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as Storage
})
afterEach(() => setHideAmounts(false))

describe('#97: ausgeblendete Beträge', () => {
  it('Summenkarte: nur Prozentwerte', () => {
    expect(plain(renderToStaticMarkup(<TotalsCard t={totals} currency="EUR" />))).toContain('91.817,00')
    setHideAmounts(true)
    const html = plain(renderToStaticMarkup(<TotalsCard t={totals} currency="EUR" />))
    expect(html).not.toMatch(/91\.817|81\.716|10\.101|4\.343/)
    expect(html).toContain('12,36')
    expect(html).toContain('4,97')
    expect(html).toContain('•••• €')
  })

  it('Summenkarte: fehlt der Prozentwert, steht die Maske; beim Laden keine Maske', () => {
    setHideAmounts(true)
    const html = plain(renderToStaticMarkup(<TotalsCard t={{ ...totals, gain_pct: null }} currency="EUR" />))
    expect(html).toContain('+•••• €')
    expect(renderToStaticMarkup(<TotalsCard currency="EUR" />)).not.toContain('••••')
  })

  it.each([false, true])('Positionszeile (schmal: %s): Stückzahl und Wert weg, Kurs und Ø-Einstand bleiben', (narrow) => {
    setHideAmounts(true)
    for (const mode of ['day', 'total'] as const) {
      const html = plain(renderToStaticMarkup(<PosRow r={position} mode={mode} narrow={narrow} />))
      expect(html).not.toMatch(/7\.373|7373|95\.849|14\.746|5\.151/)
      expect(html).toContain('11,00')
      expect(html).toContain(mode === 'total' ? '18,18' : '5,68')
      expect(html).toContain('••••')
    }
  })

  it('Positionszeile ohne Kurs', () => {
    setHideAmounts(true)
    const r = { ...position, price: null, value: null, day: null, gain: null, gain_pct: null, share: null }
    const html = renderToStaticMarkup(<PosRow r={r} mode="day" narrow={false} />)
    expect(html).toContain('–')
    expect(html).not.toMatch(/7\.373/)
  })

  it('Auswertung: Anteile bleiben, Beträge nicht', () => {
    setHideAmounts(true)
    const txs = [{ type: 'dividend', date: '2025-03-01', symbol: 'AAA', quantity: 0, price: 6161, fees: 0, taxes: 0, currency: 'EUR', portfolio_id: 'p1' }] as unknown as Transaction[]
    const html = plain(
      renderToStaticMarkup(<AnalysisCard positions={[position]} portfolios={[{ id: 'p1', name: 'Depot' } as Portfolio]} profiles={{}} txs={txs} fx={{ EUR: 1 }} currency="EUR" onOpen={() => {}} />),
    )
    expect(html).not.toMatch(/95\.849|6\.161/)
    expect(html).toContain('100 %')
    expect(html).toContain('••••')
  })

  it('Indexvergleich: Anteile an der Basis und Differenz in Prozentpunkten', () => {
    setHideAmounts(true)
    const props = { currency: 'EUR', name: 'Index', result: { ok: true as const, line: [], gain: 500 }, gain: 1900, dividends: 100, drop: null, approximate: false, ready: true }
    const html = plain(renderToStaticMarkup(<BenchmarkRows {...props} basis={10_000} />))
    expect(html).toContain('+20,00 %')
    expect(html).toContain('+5,00 %')
    expect(html).toContain('+15,00 Pp.')
    expect(html).not.toMatch(/€|1\.900|2\.000/)
    const zero = plain(renderToStaticMarkup(<BenchmarkRows {...props} basis={0} />))
    expect(zero).toContain('+•••• €')
    expect(zero).not.toMatch(/2\.000|500,00/)
  })
})
