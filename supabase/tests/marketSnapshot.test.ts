import { beforeAll, describe, expect, it } from 'vitest'
import { freshDb, type Db } from './db'

const allowed = { id: '00000000-0000-0000-0000-00000000000a', email: 'a@example.com' }
const other = { id: '00000000-0000-0000-0000-00000000000b', email: 'b@example.com' }

let db: Db
beforeAll(async () => {
  db = await freshDb()
  await db.exec(`
    insert into auth.users (id, email) values ('${allowed.id}', '${allowed.email}'), ('${other.id}', '${other.email}');
    insert into public.allowed_emails (email, is_admin) values ('${allowed.email}', false);
    insert into public.market_snapshot (id, data) values ('us', '{"items":[]}');
  `)
}, 60_000)

const code = async (p: Promise<unknown>) => {
  try {
    await p
    return 'ok'
  } catch (e) {
    return (e as { code?: string }).code
  }
}

describe('market map snapshot', () => {
  it('signed-in users with access can read it', async () => {
    expect(await db.as(allowed, 'select id from public.market_snapshot')).toEqual([{ id: 'us' }])
  })
  it('users without access see nothing', async () => {
    expect(await db.as(other, 'select id from public.market_snapshot')).toEqual([])
  })
  it('nobody can write it from the app', async () => {
    expect(await code(db.as(allowed, "insert into public.market_snapshot (id, data) values ('x', '{}')"))).not.toBe('ok')
    expect(await code(db.as(allowed, "update public.market_snapshot set data = '{}' where id = 'us'"))).not.toBe('ok')
    expect(await code(db.as(allowed, "delete from public.market_snapshot where id = 'us'"))).not.toBe('ok')
    expect(await db.as(allowed, 'select data from public.market_snapshot')).toEqual([{ data: { items: [] } }])
  })
  it('profiles have a shares_out column', async () => {
    await db.exec("insert into public.symbol_profiles (symbol, shares_out) values ('AAA', 1000)")
    expect(await db.query('select shares_out from public.symbol_profiles')).toMatchObject({ rows: [{ shares_out: '1000' }] })
  })
})
