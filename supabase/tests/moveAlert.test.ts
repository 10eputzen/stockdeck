import { beforeAll, describe, expect, it } from 'vitest'
import { freshDb, type Db } from './db'

const a = { id: '00000000-0000-0000-0000-0000000000a1', email: 'a@example.com' }
let db: Db
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`
    insert into auth.users (id, email) values ('${a.id}', '${a.email}');
    insert into public.allowed_emails (email) values ('${a.email}');
    insert into public.symbol_closes (symbol, closes) values ('AAPL', '[["2026-12-18", 1]]');
  `)
}, 60_000)

const fails = (p: Promise<unknown>) => p.then(() => false, () => true)
const add = (symbol: string | null, params: string, kind = 'change_pct_days') =>
  db.as(a, `insert into public.alert_rules (kind, symbol, threshold, params) values ('${kind}', ${symbol ? `'${symbol}'` : 'null'}, 8, '${params}')`)

describe('#77 move alert in the database', () => {
  it('allows one rule per stock and one for the watchlist', async () => {
    expect(await fails(add('AAPL', '{"days": 5, "dir": "both"}'))).toBe(false)
    expect(await fails(add(null, '{}'))).toBe(false)
    expect(await fails(add('AAPL', '{"days": 7}'))).toBe(true)
    expect(await fails(add(null, '{}'))).toBe(true)
  })
  it('checks days and direction', async () => {
    for (const p of ['{"days": 1}', '{"days": 61}', '{"days": 2.5}', '{"days": "5"}', '{"dir": "sideways"}']) expect(await fails(add('MSFT', p))).toBe(true)
  })
  it('keeps the older kinds as before', async () => {
    expect(await fails(add(null, '{}', 'price_above'))).toBe(true)
    expect(await fails(add('MSFT', '{}', 'price_above'))).toBe(false)
  })
  it('hides the stored closes from users', async () => {
    expect(await db.as(a, 'select * from public.symbol_closes')).toEqual([])
  })
})
