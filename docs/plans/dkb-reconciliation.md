# Plan: DKB holdings check

Status: approved, ready to implement. Issue: #66.

## Goal

`npm run connect -- dkb` already reads the DKB depot holdings over FinTS (`connectors/dkb/`), but the result is not used: the CLI writes an empty CSV, and the generic holdings check in `core/run.ts` compares the bank against zero transactions, so every position shows up as a difference.

FinTS gives DKB holdings only (no transaction history, no acquisition price in practice). The useful step is a check: compare the bank's holdings with the stockdeck portfolio of the same name and list what differs, so the user knows which bookings are missing in stockdeck.

## Decisions

| Topic | Decision |
| --- | --- |
| What is compared | Quantity per ISIN. No cost or value comparison (DKB sends no acquisition price, prices differ by venue and time). |
| Matching | By ISIN only. Equal quantities in two positions are common, so matching by quantity or name is never used. |
| Where stockdeck's side comes from | MCP tool `list_portfolio`, extended by an `isin` field per position (server change, see below). |
| Direction of data | The connector only **reads** stockdeck. Bank data never leaves the computer; nothing is uploaded. |
| Writing corrections | Out of scope. The output says which bookings are missing; the user records them in the app. A later `--fix` that books `transfer_in`/`transfer_out` is possible but not planned. |
| Without `STOCKDECK_MCP_URL` / `STOCKDECK_API_KEY` | The connector lists the bank holdings and says how to enable the check. No error. |
| `--upload` with `dkb` | Error before the bank login: "DKB delivers holdings only; nothing to upload. Run without --upload to compare with stockdeck." |
| Tolerance | Quantities count as equal when they differ by less than 0.0001 (fractional shares from spin-offs). |
| Exit code | 0, also when there are differences (npm prints noisy error lines otherwise). |

### Why a server change instead of resolving ISINs on the client

- Transactions in stockdeck carry the ISIN, but positions are aggregated per symbol. One symbol can have several ISINs over time (an ISIN change after a corporate action keeps the ticker), and an unresolved security is stored with its ISIN as symbol.
- Rebuilding holdings on the client from `list_transactions` would duplicate the position logic (splits, transfers) of `_shared/positions.ts`.
- Resolving the bank's ISINs to tickers via `isin_symbols` fails for securities without a ticker and for old ISINs.
- Adding the ISIN to the position the server already computes is one field in shared code and also helps every other MCP client.

## Server change

`supabase/functions/_shared/positions.ts`

- `Holding` gets `isin: string | null`.
- In `replay()`, set `h.isin = t.isin` for every transaction with an ISIN (sorted by date, so the latest ISIN of the symbol wins; this matches the bank after an ISIN change).

`supabase/functions/_shared/portfolio.ts` → `portfolioOverview()`

- Add `isin: r.isin` to each position. `valuate()` already spreads the holding (`{ ...h, … }`), so the field passes through.

`supabase/functions/mcp/portfolio.ts`

- Description of `list_portfolio`: mention the ISIN ("… Stück, ISIN, Einstand …").

The frontend uses the same `holdings()`; the extra field changes nothing there. No migration.

## Connector changes

### `connectors/core/types.ts`

- `Position.price` becomes `number | null`. A position without a price is still a holding and must be compared (some bonds and delisted securities come without a price).

### `connectors/dkb/index.ts`

- `parsePositions()`: a position with a valid ISIN and quantity but without a valid price, currency or date is kept with `price: null` (currency and date then `''`/today) instead of being skipped. Only "no valid ISIN" and "no quantity" are skipped.
- `parse()` no longer returns `holdings` (that check is for transaction-based connectors and produced the false differences). It returns `positions` only.

### `connectors/core/reconcile.ts` (new, pure)

```ts
export type BookPosition = { isin: string | null; symbol: string; name: string | null; quantity: number }
export type BankPosition = { isin: string; quantity: number }

export type ReconcileRow =
  | { status: 'match' | 'differs'; isin: string; symbol: string; name: string | null; bank: number; stockdeck: number }
  | { status: 'missing_in_stockdeck'; isin: string; bank: number }
  | { status: 'missing_at_bank'; isin: string; symbol: string; name: string | null; stockdeck: number }
  | { status: 'no_isin'; symbol: string; name: string | null; stockdeck: number }

export function reconcile(bank: BankPosition[], book: BookPosition[], eps = 1e-4): ReconcileRow[]
```

- Sum quantities per ISIN on both sides first (a bank can list one ISIN in two lots; stockdeck can hold one ISIN under two symbols).
- Ignore stockdeck positions with quantity ≤ eps.
- Sort: `differs`, `missing_in_stockdeck`, `missing_at_bank`, `no_isin`, then `match`; within a group by ISIN or symbol.

### `connectors/core/upload.ts`

- New `listPositions(target, fetchImpl)` calls `list_portfolio` with `{ portfolio: target.portfolio }` through the existing `callTool()`, returns `BookPosition[]` from `structuredContent.portfolios[0].positions`.
- Unknown portfolio (`isError`): throw `Portfolio "<name>" not found in stockdeck. Use --portfolio "<name>".`
- A server without the `isin` field (not yet deployed): throw `Your stockdeck instance does not send ISINs yet. Deploy the updated mcp function.` Detected when there are positions and none has the key `isin`.

### `connectors/cli.ts`

After `runConnector()`, when the result carries positions (connectors without transactions):

1. Without target values: print the bank holdings (ISIN, quantity, price if any) and the hint `Set STOCKDECK_MCP_URL and STOCKDECK_API_KEY to compare them with your stockdeck portfolio.` Write no CSV.
2. With target values: `listPositions()` **before** the bank login (fails early on a wrong key or portfolio name, like the upload target check today), then `reconcile()`, then print:

```
Compared 24 DKB positions with portfolio "DKB" on <host>:
  21 match
  Quantity differs (bank vs. stockdeck):
    US0000000001  ABC  Example Corp     33 vs. 30
  Only at the bank (missing in stockdeck):
    DE0000000002                         10
  Only in stockdeck:
    US0000000003  XYZ  Other Inc        5
```

- `RunResult` gets `positions?: Position[]` (passed through from `parse()`), so the CLI does not need to know which bank it runs.
- Output goes to the terminal only. Names and symbols come from stockdeck, never from the bank helper.

To keep `cli.ts` small, put the printing into `connectors/core/report.ts` (`formatReconcile(rows, portfolio, host): string`, pure, tested).

## Tests

All data made up, as in the existing connector tests.

- `connectors/core/reconcile.test.ts`
  - all equal → only `match`
  - two positions with the same quantity (33) and different ISINs, one missing in stockdeck → the right one is reported
  - fractional quantity within tolerance (33.0000000001 vs. 33) → `match`; 0.5 off → `differs`
  - same ISIN in two bank lots and under two stockdeck symbols → summed
  - stockdeck position without ISIN → `no_isin`; closed position (quantity 0) → ignored
  - empty bank list, empty stockdeck list
- `connectors/dkb/index.test.ts`: position without price is kept with `price: null`; invalid ISIN and missing quantity still skipped; `parse()` returns no `holdings`.
- `connectors/core/upload.test.ts`: `listPositions()` with a fake fetch: maps fields, unknown portfolio error, old server without `isin` error.
- `connectors/core/report.test.ts`: output groups and counts; contains no field other than ISIN, symbol, name, quantities.
- `supabase/functions/_shared/positions.test.ts` (new): `holdings()` carries the ISIN; after an ISIN change under the same symbol (`transfer_out` old ISIN, `transfer_in` new ISIN) the holding has the new ISIN; a symbol whose transactions have no ISIN gets `null`.

### End-to-end without a bank

FinTS needs the owner's login, so the cloud run fakes only the bank side:

1. Deploy the updated `mcp` function.
2. With the stockdeck test account (portfolio "Test"), create an API key, call `list_portfolio` and check that every position has `isin`.
3. Run the CLI with `STOCKDECK_PYTHON` pointing to a small fake helper (outside the repo) that writes a `dkb-holdings-v1` file with made-up positions: one equal to a test-account position, one with a different quantity, one unknown ISIN. Expect exactly one `match`, one `differs`, one "only at the bank", and the rest "only in stockdeck".

### Real run

One run against the real DKB depot on the owner's computer (login and PIN stay with the owner, as on the first DKB test). Expected: no false differences; any real difference is a missing booking in stockdeck.

## Docs

- `connectors/README.md`: DKB row and usage: "compares your depot holdings with your stockdeck portfolio (read-only, nothing is uploaded)", plus the `--upload` note.
- `README.md` → Features: "Local bank connectors for your own accounts, personal use only: Trade Republic (imports your transactions) and DKB (checks your holdings against your portfolio)".
- `CHANGELOG.md` → Unreleased: replace "Holdings only, nothing is uploaded yet" with the check; add the `isin` field of `list_portfolio` and that it needs the updated `mcp` function.

## Deploy

1. `mcp` function (Supabase CLI, as usual). No migration, no frontend change.
2. Merge after the gates; no release needed for the connector itself (it runs from the repository).

## Out of scope

- Writing corrections into stockdeck (`--fix`).
- Value or cost comparison.
- Showing the bank holdings in the app.
- Other FinTS banks (the helper is DKB-specific; a generic FinTS connector would be its own plan).
