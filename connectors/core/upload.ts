import type { BookPosition } from './reconcile.ts'
import { toStockdeck, type StockdeckTx } from './toStockdeck.ts'
import type { NormalizedTx } from './types.ts'

const BATCH = 500

export type UploadTarget = {
  /** MCP endpoint of the user's own instance, e.g. https://<project>.supabase.co/functions/v1/mcp */
  url: string
  /** API key from the account page of the user's own instance. */
  apiKey: string
  /** Portfolio name in stockdeck; created if missing. */
  portfolio: string
}

export type UploadResult = { inserted: number; duplicates: number; errors: number; messages: string[] }

/** Only the importable rows, mapped to stockdeck's shape. */
export function importable(rows: NormalizedTx[]): StockdeckTx[] {
  return rows.flatMap((r) => {
    const m = toStockdeck(r)
    return m.tx ? [m.tx] : []
  })
}

export function assertTarget(t: UploadTarget) {
  let u: URL
  try {
    u = new URL(t.url)
  } catch {
    throw new Error('STOCKDECK_MCP_URL is not a valid URL')
  }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
    throw new Error('STOCKDECK_MCP_URL must use https')
  }
  if (!t.apiKey.startsWith('sdk_')) throw new Error('STOCKDECK_API_KEY must be an API key from the account page (sdk_…)')
  if (!t.portfolio.trim()) throw new Error('portfolio name missing')
}

type ToolResult = { isError?: boolean; content?: { text?: string }[]; structuredContent?: Record<string, unknown> }

async function callTool(target: UploadTarget, fetchImpl: typeof fetch, id: number, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const res = await fetchImpl(target.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${target.apiKey}` },
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
  })
  if (!res.ok) throw new Error(`${name} failed: HTTP ${res.status}`)
  const body = (await res.json()) as { error?: { message?: string }; result?: ToolResult }
  if (body.error) throw new Error(`${name} failed: ${body.error.message ?? 'unknown error'}`)
  return body.result ?? {}
}

/**
 * Date of the newest transaction in the target portfolio, for the delta import.
 * Null if the portfolio does not exist yet or is empty.
 */
export async function lastImportDate(target: UploadTarget, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  assertTarget(target)
  const r = await callTool(target, fetchImpl, 0, 'list_transactions', { portfolio: target.portfolio, limit: 1 })
  if (r.isError) return null // unknown portfolio: first import
  const txs = (r.structuredContent?.transactions ?? []) as { date?: unknown }[]
  const d = String(txs[0]?.date ?? '')
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null
}

/**
 * Positions of one portfolio with their ISIN, for the holdings check. Read-only.
 * Fails early on an unknown portfolio or a server that does not send ISINs yet.
 */
export async function listPositions(target: UploadTarget, fetchImpl: typeof fetch = fetch): Promise<BookPosition[]> {
  assertTarget(target)
  const r = await callTool(target, fetchImpl, 0, 'list_portfolio', { portfolio: target.portfolio })
  if (r.isError) throw new Error(`Portfolio "${target.portfolio}" not found in stockdeck. Use --portfolio "<name>".`)
  const pf = ((r.structuredContent?.portfolios ?? []) as { positions?: Record<string, unknown>[] }[])[0]
  const raw = pf?.positions ?? []
  if (raw.length && !raw.some((p) => 'isin' in p)) throw new Error('Your stockdeck instance does not send ISINs yet. Deploy the updated mcp function.')
  return raw.map((p) => ({
    isin: typeof p.isin === 'string' && p.isin ? p.isin : null,
    symbol: String(p.symbol ?? ''),
    name: typeof p.name === 'string' ? p.name : null,
    quantity: Number(p.quantity) || 0,
  }))
}

/** Days to fetch so that everything since `last` is covered, plus a safety margin of a week. */
export function daysSince(last: string, now = new Date()): number {
  return Math.max(1, Math.ceil((now.getTime() - Date.parse(last)) / 86_400_000)) + 7
}

/**
 * Sends the rows to the add_transactions tool of the user's own stockdeck instance, in batches.
 * Only the whitelisted, mapped fields are sent. Duplicate ids are skipped by the server.
 */
export async function upload(rows: NormalizedTx[], target: UploadTarget, fetchImpl: typeof fetch = fetch): Promise<UploadResult> {
  assertTarget(target)
  const txs = importable(rows)
  const result: UploadResult = { inserted: 0, duplicates: 0, errors: 0, messages: [] }
  for (let i = 0; i < txs.length; i += BATCH) {
    const r = await callTool(target, fetchImpl, i / BATCH + 1, 'add_transactions', { portfolio: target.portfolio, transactions: txs.slice(i, i + BATCH) })
    if (r.isError) throw new Error(`upload failed: ${r.content?.[0]?.text ?? 'unknown error'}`)
    const s = (r.structuredContent ?? {}) as { inserted?: number; skipped_duplicates?: number; errors?: { error?: string }[] }
    result.inserted += s.inserted ?? 0
    result.duplicates += s.skipped_duplicates ?? 0
    result.errors += s.errors?.length ?? 0
    // Server messages name at most an ISIN or a field, never personal data
    for (const e of s.errors ?? []) if (e.error && !result.messages.includes(e.error)) result.messages.push(e.error)
  }
  return result
}
