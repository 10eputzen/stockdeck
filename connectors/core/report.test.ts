// All data in this file is made up.
import { describe, expect, it } from 'vitest'
import { formatReconcile } from './report.ts'
import { reconcile } from './reconcile.ts'

describe('formatReconcile (#66)', () => {
  const rows = reconcile(
    [
      { isin: 'US0000000001', quantity: 33 },
      { isin: 'DE0000000002', quantity: 10 },
      { isin: 'US0000000004', quantity: 1 },
    ],
    [
      { isin: 'US0000000001', symbol: 'ABC', name: 'Example Corp', quantity: 30 },
      { isin: 'US0000000003', symbol: 'XYZ', name: 'Other Inc', quantity: 5 },
      { isin: 'US0000000004', symbol: 'DEF', name: null, quantity: 1 },
      { isin: null, symbol: 'NOI', name: null, quantity: 2 },
    ],
  )
  const text = formatReconcile(rows, 'DKB', 'DKB', 'example.test')

  it('groups and counts', () => {
    expect(text).toContain('Compared 3 DKB positions with portfolio "DKB" on example.test:')
    expect(text).toContain('1 match')
    expect(text).toMatch(/Quantity differs[^\n]*\n\s+US0000000001  ABC  Example Corp  33 vs\. 30/)
    expect(text).toMatch(/Only at the bank[^\n]*\n\s+DE0000000002  10/)
    expect(text).toMatch(/Only in stockdeck:[^\n]*\n\s+US0000000003  XYZ  Other Inc  5/)
    expect(text).toContain('NOI  2')
  })
})
