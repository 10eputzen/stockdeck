import { describe, expect, it } from 'vitest'
import type { AlertRule } from '../lib/alerts'
import { addAlertLines, countOutside } from './alertLines'
import { pickAlert, roundPrice } from './pricePick'

const rule = (kind: AlertRule['kind'], threshold: number, active = true) => ({ id: `${kind}${threshold}`, kind, threshold, active, symbol: 'X', params: {}, note: null, created_at: '' })
const host = () => {
  const lines: { price: number; title: string }[] = []
  return {
    lines,
    createPriceLine: (o: { price: number; title: string }) => {
      const line = { price: o.price, title: o.title }
      lines.push(line)
      return line
    },
    removePriceLine: (l: { price: number; title: string }) => void lines.splice(lines.indexOf(l), 1),
  }
}
const rules = [rule('price_above', 120), rule('price_below', 80), rule('price_above', 130, false), rule('change_pct_day', 5), rule('earnings_tomorrow', 1)]

describe('#76 alert lines', () => {
  it('draws active price alerts on every series and removes them again', () => {
    const a = host()
    const b = host()
    const remove = addAlertLines([a, b], rules, '#000')
    expect(a.lines).toEqual([{ price: 120, title: '▲' }, { price: 80, title: '▼' }])
    expect(b.lines).toHaveLength(2)
    remove()
    expect([...a.lines, ...b.lines]).toEqual([])
  })
  it('draws nothing without rules', () => {
    const a = host()
    addAlertLines([a], [], '#000')
    expect(a.lines).toEqual([])
  })
  it('counts alerts outside the view', () => {
    expect(countOutside(rules, (p) => (p === 120 ? -5 : 50), 300)).toBe(1)
    expect(countOutside(rules, () => null, 300)).toBe(2)
  })
})

describe('#76 price pick', () => {
  it('chooses above or below from the quote', () => {
    expect(pickAlert(110.456, 100, 50, 400)).toEqual({ kind: 'price_above', threshold: 110.46 })
    expect(pickAlert(90, 100, 50, 400)).toEqual({ kind: 'price_below', threshold: 90 })
    expect(pickAlert(100, 100, 50, 400)?.kind).toBe('price_below')
  })
  it('rounds small and large prices', () => {
    expect(roundPrice(0.00001234567)).toBe(0.00001235)
    expect(roundPrice(1234.567)).toBe(1234.57)
  })
  it('ignores the volume strip, points outside and prices of zero or less', () => {
    expect(pickAlert(100, 90, 310, 400)).toBeNull()
    expect(pickAlert(100, 90, -1, 400)).toBeNull()
    expect(pickAlert(0, 90, 50, 400)).toBeNull()
    expect(pickAlert(-3, 90, 50, 400)).toBeNull()
    expect(pickAlert(null, 90, 50, 400)).toBeNull()
  })
})
