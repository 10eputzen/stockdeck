import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Echtes supabase-js, nur Netz und Speicher sind nachgestellt
const KEY = 'sb-demo-auth-token'
const store = new Map<string, string>()
let calls: string[] = []
let respond: (url: string) => Response

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const session = (expiresIn: number) =>
  JSON.stringify({
    access_token: 'a.b.c',
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user: { id: 'u1', email: 'someone@example.com' },
  })
const load = () => import('./supabase')
const functionCalls = () => calls.filter((u) => u.includes('/functions/'))

beforeEach(() => {
  vi.resetModules()
  store.clear()
  calls = []
  respond = () => json({})
  vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test')
  // supabase-js nutzt localStorage nur, wenn es sich im Browser glaubt
  vi.stubGlobal('window', { location: { href: 'https://app.example/' }, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('document', { visibilityState: 'visible' })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    calls.push(url)
    return respond(url)
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('requests without a valid sign-in', () => {
  it('sends nothing when there is no session', async () => {
    const { fetchStart, httpStatus } = await load()
    const error = await fetchStart().catch((e) => e)
    expect(httpStatus(error)).toBeUndefined()
    expect(functionCalls()).toEqual([])
  })

  it('keeps the session and sends nothing while it cannot be renewed', async () => {
    store.set(KEY, session(-60))
    respond = () => json({ message: 'unavailable' }, 503)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { fetchStart } = await load()
    const result = expect(fetchStart()).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(60_000)
    await result
    expect(functionCalls()).toEqual([])
    expect(store.has(KEY)).toBe(true)
  })

  it('drops a session the server rejects', async () => {
    store.set(KEY, session(3600))
    respond = (url) => (url.includes('/functions/') ? json({}, 401) : json({ code: 'refresh_token_not_found', message: 'gone' }, 400))
    const { fetchStart } = await load()
    await expect(fetchStart()).rejects.toThrow()
    expect(store.has(KEY)).toBe(false)
  })

  it('still reports 403 for a signed-in account without access', async () => {
    store.set(KEY, session(3600))
    respond = () => json({ error: 'forbidden' }, 403)
    const { fetchStart, httpStatus } = await load()
    expect(httpStatus(await fetchStart().catch((e) => e))).toBe(403)
    expect(store.has(KEY)).toBe(true)
  })
})

describe('sign out', () => {
  it('ends only the session of this device', async () => {
    store.set(KEY, session(3600))
    const { signOutThisDevice } = await load()
    await signOutThisDevice()
    expect(calls.filter((u) => u.includes('/logout'))).toEqual(['https://demo.supabase.co/auth/v1/logout?scope=local'])
    expect(store.has(KEY)).toBe(false)
  })
})
