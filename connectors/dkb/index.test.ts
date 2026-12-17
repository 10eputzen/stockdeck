// All data in this file is made up.
import { describe, expect, it } from 'vitest'
import { dkb, parsePositions } from './index.ts'

const out = (positions: unknown[]) => JSON.stringify({ format: 'dkb-holdings-v1', positions })

describe('DKB holdings', () => {
  it('keeps only whitelisted position fields', () => {
    const { positions, skipped } = parsePositions(
      out([
        {
          isin: 'us0000000001',
          quantity: 12.5,
          price: 101.2,
          currency: 'eur',
          date: '2026-03-02',
          acquisition_price: 80,
          name: 'Erika Mustermann',
          depot: '1234567890',
          iban: 'DE00123456780000000000',
        },
      ]),
    )
    expect(skipped).toEqual([])
    expect(positions).toEqual([{ isin: 'US0000000001', quantity: 12.5, price: 101.2, currency: 'EUR', date: '2026-03-02', acquisitionPrice: 80 }])
    expect(JSON.stringify(positions)).not.toMatch(/Mustermann|1234567890|DE0012345678/)
  })

  it('skips invalid positions with fixed reasons that never echo values', () => {
    const { positions, skipped } = parsePositions(
      out([
        { isin: 'NOT-AN-ISIN', quantity: 1, price: 1, currency: 'EUR', date: '2026-03-02' },
        { isin: 'US0000000002', quantity: 0, price: 1, currency: 'EUR', date: '2026-03-02' },
        { isin: 'US0000000003', quantity: 1, price: null, currency: 'EUR', date: '2026-03-02' },
        { isin: 'US0000000004', quantity: 2, price: 5, currency: 'USD', date: '2026-03-02', acquisition_price: null },
      ]),
    )
    expect(skipped.map((s) => s.reason)).toEqual(['position without valid ISIN', 'position without quantity'])
    expect(JSON.stringify(skipped)).not.toContain('NOT-AN-ISIN')
    expect(positions).toEqual([
      { isin: 'US0000000003', quantity: 1, price: null, currency: '', date: positions[0].date, acquisitionPrice: null },
      { isin: 'US0000000004', quantity: 2, price: 5, currency: 'USD', date: '2026-03-02', acquisitionPrice: null },
    ])
  })

  it('rejects output in an unknown format', () => {
    expect(() => parsePositions(JSON.stringify({ rows: [] }))).toThrow('unexpected output')
  })

  it('cuts the bank suffix off the ISIN and falls back to the fetch date when the bank sends none', () => {
    const { positions, skipped } = parsePositions(
      out([{ isin: 'US0000000005|/DE/A1B2C3', quantity: 3, price: 10, currency: 'EUR', date: null }]),
      '2026-12-17',
    )
    expect(skipped).toEqual([])
    expect(positions).toEqual([{ isin: 'US0000000005', quantity: 3, price: 10, currency: 'EUR', date: '2026-12-17', acquisitionPrice: null }])
  })

  it('#66: keeps a holding without a price, with price null', () => {
    const { positions, skipped } = parsePositions(out([{ isin: 'US0000000006', quantity: 4, price: null, currency: null }]), '2026-12-17')
    expect(skipped).toEqual([])
    expect(positions).toEqual([{ isin: 'US0000000006', quantity: 4, price: null, currency: '', date: '2026-12-17', acquisitionPrice: null }])
  })

  it('#66: parse() returns positions and no holdings check', async () => {
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = await mkdtemp(join(tmpdir(), 'dkb-test-'))
    try {
      await writeFile(join(dir, 'holdings.json'), out([{ isin: 'US0000000007', quantity: 1, price: 1, currency: 'EUR', date: '2026-03-02' }]))
      const parsed = await dkb({ env: { STOCKDECK_FINTS_PRODUCT_ID: 'x' } }).parse(dir)
      expect(parsed.holdings).toBeUndefined()
      expect(parsed.positions).toHaveLength(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
