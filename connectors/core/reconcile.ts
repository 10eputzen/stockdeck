// Compares the bank's holdings with the positions of a stockdeck portfolio. Pure, no network.
// Matching is by ISIN only: equal quantities in two positions are common, so quantity or name never match.

export type BookPosition = { isin: string | null; symbol: string; name: string | null; quantity: number }
export type BankPosition = { isin: string; quantity: number }

export type ReconcileRow =
  | { status: 'match' | 'differs'; isin: string; symbol: string; name: string | null; bank: number; stockdeck: number }
  | { status: 'missing_in_stockdeck'; isin: string; bank: number }
  | { status: 'missing_at_bank'; isin: string; symbol: string; name: string | null; stockdeck: number }
  | { status: 'no_isin'; symbol: string; name: string | null; stockdeck: number }

const ORDER: Record<ReconcileRow['status'], number> = { differs: 0, missing_in_stockdeck: 1, missing_at_bank: 2, no_isin: 3, match: 4 }

export function reconcile(bank: BankPosition[], book: BookPosition[], eps = 1e-4): ReconcileRow[] {
  const bankByIsin = new Map<string, number>()
  for (const b of bank) bankByIsin.set(b.isin, (bankByIsin.get(b.isin) ?? 0) + b.quantity)

  const bookByIsin = new Map<string, { symbol: string; name: string | null; quantity: number }>()
  const rows: ReconcileRow[] = []
  for (const p of book) {
    if (!(p.quantity > eps)) continue
    if (!p.isin) {
      rows.push({ status: 'no_isin', symbol: p.symbol, name: p.name, stockdeck: p.quantity })
      continue
    }
    const cur = bookByIsin.get(p.isin)
    if (cur) cur.quantity += p.quantity
    else bookByIsin.set(p.isin, { symbol: p.symbol, name: p.name, quantity: p.quantity })
  }

  for (const [isin, b] of bankByIsin) {
    const s = bookByIsin.get(isin)
    if (!s) rows.push({ status: 'missing_in_stockdeck', isin, bank: b })
    else rows.push({ status: Math.abs(s.quantity - b) < eps ? 'match' : 'differs', isin, symbol: s.symbol, name: s.name, bank: b, stockdeck: s.quantity })
  }
  for (const [isin, s] of bookByIsin) {
    if (!bankByIsin.has(isin)) rows.push({ status: 'missing_at_bank', isin, symbol: s.symbol, name: s.name, stockdeck: s.quantity })
  }

  const key = (r: ReconcileRow) => ('isin' in r ? r.isin : r.symbol)
  return rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || key(a).localeCompare(key(b)))
}
