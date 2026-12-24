import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { amounts, isTotalPrice } from './amounts'
import { money, money0, moneySigned } from './format'

describe('#97: amounts', () => {
  const hidden = amounts(true)
  const nbsp = (s: string) => s.replace(/\s/g, ' ')

  it('zeigt sichtbar genau den bisherigen Text', () => {
    const a = amounts(false)
    for (const cur of ['EUR', 'USD'])
      for (const n of [1234.5, -7, 0]) {
        expect(a.money(cur).format(n)).toBe(money(cur).format(n))
        expect(a.signed(cur).format(n)).toBe(moneySigned(cur).format(n))
        expect(a.whole(cur).format(n)).toBe(money0(cur).format(n))
      }
  })

  it('ersetzt die Zahl durch vier Punkte, unabhängig von ihrer Länge', () => {
    expect(nbsp(hidden.money('EUR').format(5))).toBe('•••• €')
    expect(nbsp(hidden.money('EUR').format(5_000_000.42))).toBe('•••• €')
    expect(nbsp(hidden.money('USD').format(0))).toBe('•••• $')
    expect(nbsp(hidden.whole('EUR').format(98765))).toBe('•••• €')
    expect(nbsp(hidden.signed('EUR').format(1234))).toBe('+•••• €')
    expect(nbsp(hidden.signed('EUR').format(-1234))).toBe('-•••• €')
    expect(nbsp(hidden.signed('EUR').format(0))).toBe('•••• €')
    expect(hidden.qty.format(0.00001234)).toBe('••••')
    expect(hidden.qtyExact.format(7373)).toBe('••••')
  })

  it('erkennt Buchungen, deren Preis der Gesamtbetrag ist', () => {
    expect(isTotalPrice({ type: 'dividend', quantity: 0 })).toBe(true)
    expect(isTotalPrice({ type: 'fee', quantity: 0 })).toBe(true)
    expect(isTotalPrice({ type: 'dividend', quantity: 3 })).toBe(false)
    expect(isTotalPrice({ type: 'buy', quantity: 0 })).toBe(false)
  })
})

describe('#97: Speicher der Wahl', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.resetModules()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('ist ohne Wahl aus, merkt sie sich und meldet Änderungen', async () => {
    const s = await import('./hideAmounts')
    const seen = vi.fn()
    const off = s.subscribeHideAmounts(seen)
    expect(s.getHideAmounts()).toBe(false)
    s.setHideAmounts(true)
    expect(store.get('stockdeck.hideAmounts')).toBe('1')
    expect(s.getHideAmounts()).toBe(true)
    expect(seen).toHaveBeenCalledTimes(1)
    off()
    s.setHideAmounts(false)
    expect(seen).toHaveBeenCalledTimes(1)
    expect(s.getHideAmounts()).toBe(false)
  })

  it('gilt bei gesperrtem Speicher für die Sitzung', async () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    const s = await import('./hideAmounts')
    expect(s.getHideAmounts()).toBe(false)
    s.setHideAmounts(true)
    expect(s.getHideAmounts()).toBe(true)
  })
})
