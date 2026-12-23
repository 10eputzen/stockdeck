import { expect, it, vi } from 'vitest'

const getQuotes = vi.fn(async () => [])
vi.mock('./finnhub.ts', () => ({ getQuotes, getProfiles: async () => [] }))
vi.mock('./fundamentals.ts', () => ({ getEvents: async () => [] }))
vi.mock('./signals.ts', () => ({ getSignals: async () => [] }))
const { ForbiddenError, getStart } = await import('./start.ts')

const user = {
  from: () => ({ select: () => ({ order: async () => ({ data: [{ symbol: 'AAPL' }], error: null }) }) }),
  rpc: async () => ({ data: false, error: null }),
} as never

it('getStart: ohne Zugang weder Daten noch Kursabrufe', async () => {
  await expect(getStart(user, {} as never, Promise.resolve(false))).rejects.toBeInstanceOf(ForbiddenError)
  expect(getQuotes).not.toHaveBeenCalled()
})
it('getStart: mit Zugang Liste und Kurse', async () => {
  expect((await getStart(user, {} as never, Promise.resolve(true))).items).toEqual([{ symbol: 'AAPL' }])
  expect(getQuotes).toHaveBeenCalledOnce()
})
