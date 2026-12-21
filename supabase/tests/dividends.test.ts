import { beforeAll, describe, expect, it } from 'vitest'
import { freshDb, type Db } from './db'

const a = { id: '00000000-0000-0000-0000-0000000000a1', email: 'a@example.com' }
let db: Db
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`
    insert into auth.users (id, email) values ('${a.id}', '${a.email}');
    insert into public.allowed_emails (email) values ('${a.email}');
    insert into public.symbol_dividends (symbol, ex_date) values ('AAPL', '2027-02-08');
  `)
}, 60_000)

describe('#78 dividend dates in the database', () => {
  it('can be read but not written by users', async () => {
    expect(await db.as(a, 'select symbol from public.symbol_dividends')).toEqual([{ symbol: 'AAPL' }])
    await expect(db.as(a, "insert into public.symbol_dividends (symbol) values ('MSFT')")).rejects.toThrow()
    await db.as(a, "update public.symbol_dividends set ex_date = null")
    expect(await db.as(a, 'select ex_date is null as empty from public.symbol_dividends')).toEqual([{ empty: false }])
  })
})
