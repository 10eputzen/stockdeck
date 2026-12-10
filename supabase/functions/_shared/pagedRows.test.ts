import { describe, expect, it } from 'vitest'
import { fetchAllRows, PAGE_SIZE } from './pagedRows.ts'

/** Server mit max_rows = 1000: liefert nie mehr als eine Seite, egal was angefragt wird. */
const server = (total: number) => (from: number, to: number) =>
  Promise.resolve({ data: Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => from + i), error: null })

describe('fetchAllRows', () => {
  it('#39: reads more than 1000 rows page by page', async () => {
    const rows = await fetchAllRows(server(2500))
    expect(rows).toHaveLength(2500)
    expect(rows[0]).toBe(0)
    expect(rows.at(-1)).toBe(2499)
  })
  it('stops after a short page and handles exact multiples', async () => {
    expect(await fetchAllRows(server(0))).toEqual([])
    expect(await fetchAllRows(server(PAGE_SIZE))).toHaveLength(PAGE_SIZE)
    expect(await fetchAllRows(server(PAGE_SIZE + 1))).toHaveLength(PAGE_SIZE + 1)
  })
  it('throws the error of a page', async () => {
    const boom = new Error('boom')
    await expect(fetchAllRows(() => Promise.resolve({ data: null, error: boom }))).rejects.toBe(boom)
  })
  it('respects the safety cap', async () => {
    expect(await fetchAllRows(server(10_000), 3000)).toHaveLength(3000)
  })
})
