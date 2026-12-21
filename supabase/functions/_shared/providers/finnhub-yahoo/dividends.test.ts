import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('Deno', { env: { get: () => undefined } })
let dividendInfo: typeof import('./dividends.ts').dividendInfo
beforeAll(async () => {
  dividendInfo = (await import('./dividends.ts')).dividendInfo
})

const now = new Date('2026-12-21T12:00:00Z')
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000
const cal = (ex?: string, pay?: string) => ({ calendarEvents: { ...(ex ? { exDividendDate: { raw: at(ex) } } : {}), ...(pay ? { dividendDate: { raw: at(pay) } } : {}) } })
const chart = (currency: string, ...d: [string, number][]) => ({ meta: { currency }, events: { dividends: Object.fromEntries(d.map(([date, amount]) => [String(at(date)), { date: at(date), amount }])) } })

describe('#78 dividend dates', () => {
  it('keeps future dates, today included, and takes the last payment', () => {
    expect(dividendInfo(cal('2026-12-21', '2027-01-05'), chart('EUR', ['2026-08-01', 1], ['2026-05-08', 2]), now)).toEqual({ ex_date: '2026-12-21', pay_date: '2027-01-05', last_amount: 1, last_date: '2026-08-01', currency: 'EUR' })
  })
  it('drops past and missing dates instead of guessing', () => {
    expect(dividendInfo(cal('2026-05-08'), chart('EUR', ['2026-05-08', 2.5]), now)).toMatchObject({ ex_date: null, pay_date: null, last_amount: 2.5 })
    expect(dividendInfo(null, null, now)).toEqual({ ex_date: null, pay_date: null, last_amount: null, last_date: null, currency: null })
  })
  it('converts pence to pounds', () => {
    expect(dividendInfo({}, chart('GBp', ['2026-11-19', 2.3]), now)).toMatchObject({ last_amount: 0.023, currency: 'GBP', ex_date: null })
  })
})
