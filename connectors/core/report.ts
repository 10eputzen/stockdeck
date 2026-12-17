import type { ReconcileRow } from './reconcile.ts'

const q = (n: number) => String(Math.round(n * 1e6) / 1e6)
const label = (r: { symbol: string; name: string | null }) => [r.symbol, r.name].filter(Boolean).join('  ')

/** Terminal text of a holdings check. Only ISIN, symbol and name (from stockdeck) and quantities appear. */
export function formatReconcile(rows: ReconcileRow[], bankName: string, portfolio: string, host: string): string {
  const compared = rows.filter((r) => r.status !== 'missing_at_bank' && r.status !== 'no_isin').length
  const out = [`Compared ${compared} ${bankName} positions with portfolio "${portfolio}" on ${host}:`]
  out.push(`  ${rows.filter((r) => r.status === 'match').length} match`)
  const group = (title: string, lines: string[]) => {
    if (lines.length) out.push(`  ${title}`, ...lines.map((l) => `    ${l}`))
  }
  group('Quantity differs (bank vs. stockdeck):', rows.flatMap((r) => (r.status === 'differs' ? [`${r.isin}  ${label(r)}  ${q(r.bank)} vs. ${q(r.stockdeck)}`] : [])))
  group('Only at the bank (missing in stockdeck):', rows.flatMap((r) => (r.status === 'missing_in_stockdeck' ? [`${r.isin}  ${q(r.bank)}`] : [])))
  group('Only in stockdeck:', rows.flatMap((r) => (r.status === 'missing_at_bank' ? [`${r.isin}  ${label(r)}  ${q(r.stockdeck)}`] : [])))
  group('In stockdeck without ISIN (cannot be compared):', rows.flatMap((r) => (r.status === 'no_isin' ? [`${label(r)}  ${q(r.stockdeck)}`] : [])))
  return out.join('\n')
}
