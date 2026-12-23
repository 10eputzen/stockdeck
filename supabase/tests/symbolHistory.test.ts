import { expect, it } from 'vitest'
import { freshDb } from './db'

it('symbol_history: angemeldete Nutzer lesen und schreiben nichts', async () => {
  const db = await freshDb()
  const user = { id: '00000000-0000-0000-0000-00000000000a', email: 'a@example.com' }
  await db.exec(`insert into auth.users (id, email) values ('${user.id}', '${user.email}');
    insert into public.allowed_emails (email, is_admin) values ('${user.email}', false);
    insert into public.symbol_history values ('AAA', '2026-01-01', '2026-01-02', '{}');`)
  expect(await db.as(user, 'select symbol from public.symbol_history')).toEqual([])
  await expect(db.as(user, "insert into public.symbol_history values ('BBB', '2026-01-01', '2026-01-02', '{}')")).rejects.toThrow()
}, 60_000)
