# Plan: activity history

Status: approved, ready to implement. Issue: #39.

## Goal

The portfolio page only shows open positions. Sold or closed positions disappear, and the only place to see transactions is the "Position" tab of a single stock. Users want to look back at every trade they made: what they bought and sold, when, in which portfolio, and what they gained or lost on each sale.

Add an **Activity** view to the portfolio page that lists every transaction of every portfolio, shows the realized gain or loss and the holding period for each sale, and lets the user add, edit and delete transactions right there.

## Decisions

| Topic | Decision |
| --- | --- |
| Scope | One list of all transactions (all types) of all portfolios, newest first, plus a yearly summary and a list of closed positions. |
| Realized gain | Average cost, exactly as `holdings()` already computes it. No FIFO in this step (follow-up issue). |
| Data model | No new table, no migration. Everything is derived from `transactions`. |
| Editing | Tapping a row opens the existing `TxDialog` (edit, delete). "+ New" opens it empty. |
| Dividends | Shown as ordinary rows of type dividend; no separate dividend breakdown here (the analysis card already has one). |
| MCP | New read-only tool `list_trades`. |
| Crypto exchange history, broker imports | Out of scope. Existing CSV import and connectors stay as they are. |

## Computation (`supabase/functions/_shared/positions.ts`)

`holdings()` already replays all transactions in order and knows the average cost at the moment of each sale. Do not duplicate that loop.

1. Extract the loop into `replay(txs, fx, today?, onEvent?)`. `holdings()` becomes a thin wrapper around it, its result and all existing tests stay unchanged.
2. `onEvent` is called once per transaction with the state after applying it:

```ts
export type TxEvent = {
  tx: Tx;
  /** EUR; only for sell (proceeds minus fees and taxes minus average cost of the shares sold) and fee */
  realized: number | null;
  /** realized / cost of the shares sold; only for sell */
  realized_pct: number | null;
  /** EUR cost of the shares sold (average cost × quantity); only for sell */
  cost_basis: number | null;
  /** days since the position was opened (`opened`); only for sell and transfer_out */
  held_days: number | null;
  /** the sale or transfer_out brought the position to zero */
  closes: boolean;
  /** quantity held after this transaction */
  quantity_after: number;
};
```

3. New exported function `activity(txs, fx): { events: TxEvent[]; closed: ClosedPosition[]; years: YearSummary[] }`:
   - `events`: newest first (reverse of replay order).
   - `closed`: one entry per period in which a position went from zero to zero again: `portfolio_id`, `symbol`, `name`, `opened`, `closed`, `realized` (sum of the period), `dividends` (sum of the period), `ended_by: 'sell' | 'transfer_out'`. Periods that end with `transfer_out` are moves between portfolios, not trades: list them but exclude them from the totals.
   - `years`: per calendar year and portfolio: realized gains, realized losses, dividends, fees (EUR). The view sums portfolios as needed.
4. Edge cases, each with a unit test:
   - sale larger than the holding (only the held part counts, as today);
   - sale without any holding (`realized: null`, row is still listed);
   - partial sales (several events, position closes on the last one);
   - split between buy and sale;
   - foreign currency with stored `fx_rate` and without (current ECB rate);
   - `transfer_out` closing a position (no realized gain, `ended_by: 'transfer_out'`);
   - same-day buy and sell (order: inflow before outflow, as in `RANK`).
5. Holding period: days since `opened` (first buy since the position was last at zero). With average cost this is the age of the position, not of the individual lot. Say so in a tooltip.

The MCP function and the app use the same file, as today.

## UI

Required reading before building: the existing portfolio page (`src/Portfolio.tsx`, `src/portfolio/*`), `src/styles/portfolio.css` and `theme.css`. Match the existing look: `.listhead`, `.seg`, `.mcard`, `.txtable`, skeleton rows (`Sk`), `num` cells, `up`/`down` colours via `pfDir`.

### Navigation

- The portfolio page gets a segmented switch **Positions | Activity** next to the title (reuse `.seg`). The "Today | Total" switch only shows on Positions.
- The hash route becomes `#/portfolio` (positions) and `#/portfolio/activity`, so the back button and reloads keep the view. Extend `src/lib/nav.ts`; `parse()` must keep accepting the old routes.
- The activity view reuses the data from `usePortfolio` (all transactions are already loaded). No extra query.

### Activity view (`src/portfolio/ActivityTab.tsx`, new)

Top to bottom:

1. **Toolbar**: filters for portfolio (all / one), year (all / each year with transactions), type (all, buys, sells, dividends, other) and a text filter on symbol or name. Right side: "+ New" (opens `TxDialog`, preselects the filtered portfolio). Filters live in the URL query of the hash (`#/portfolio/activity?pf=…&y=2026&t=sell`) so they survive reloads; no localStorage.
2. **Summary card** for the current filter: realized gains, realized losses, net realized, dividends, fees, number of sales. Colours as in `TotalsCard`.
3. **Transaction list**:
   - Desktop columns: date, stock (logo if known, name, symbol), type, portfolio (hidden when one portfolio is filtered), shares, price (in trade currency), amount (EUR), realized (EUR and %, only on sales), held (e.g. "1 y 3 m", only on sales).
   - Mobile (≤ 767 px): two-line rows like `PosRow`: name and "date · type · portfolio" on the left, amount and realized on the right. No horizontal scrolling.
   - A row closing a position gets a small "closed" badge.
   - Click or Enter on a row opens `TxDialog` with that transaction (edit and delete exist there already). Afterwards reload via `load()`.
   - Render 200 rows, then a "Show more" button (no virtualisation library).
   - Stock names: `tx.name`, else the profile name; logos only from already loaded profiles (no extra requests for closed positions).
4. **Closed positions** (collapsible section below the list, collapsed by default): stock, portfolio, from–to, realized, dividends, total. Same filters apply. Transfers between portfolios shown muted with "transferred" instead of a result.
5. **States**: skeleton rows while loading; empty state with "+ New" and "Import" when there are no transactions; "No transactions match the filter" with a reset link when filters hide everything.

No layout jumps: the switch, toolbar and summary keep their height while loading. No console warnings. No native dialogs (deleting goes through `TxDialog`, which already uses `useDialogs()`).

### i18n

All new strings in `src/locales/de.json` and `en.json` under `portfolio.activity.*`. German labels: "Positionen", "Aktivitäten", "Realisiert", "Haltedauer", "Geschlossene Positionen", "Übertragen", "Mehr anzeigen".

### File size

`Portfolio.tsx` is already ~310 lines. Put the view, its filters and the closed-positions section in their own files under `src/portfolio/` and keep every file below about 500 lines.

## MCP tool `list_trades` (`supabase/functions/mcp/portfolio.ts`)

Read-only. Input: `portfolio` (name or id), `symbol`, `year`, `type` (`sell` default, or `all`), `limit` (default 100, max 1000). Output: `{ currency: "EUR", events: [...], closed: [...], totals: { realized, gains, losses, dividends, fees } }` with the fields of `TxEvent` (without the raw `tx`; date, symbol, name, portfolio name, type, quantity, price, currency instead). Bump `SERVER.version`. Add the tool to the tool list test.

## Tests

- Unit tests for `replay`/`activity` with invented numbers (edge cases above). Existing `holdings` tests must pass unchanged.
- Unit test for the hash parsing (`#/portfolio/activity?…`).
- MCP: `list_trades` returns the expected totals for a small fixture.
- UI check in the browser with the existing Playwright mock (fake Supabase routes, as for earlier portfolio features): desktop and mobile width, light and dark, edit dialog opens from a row, no console warnings. Screenshots only with invented demo data.

## Docs

- README: one line in the feature list ("Activity history with realized gains per sale").
- CHANGELOG `Unreleased`: "Activity view: all transactions with realized gain and holding period per sale, closed positions, yearly summary; MCP tool `list_trades`."
- Optional: new screenshot with demo data.

## Privacy

The repository is public. No real transactions, portfolio names, amounts or screenshots of a real instance in code, tests, fixtures, commits or pull requests.

## Out of scope (follow-ups)

- FIFO as an alternative cost method per portfolio (#40).
- Crypto exchange imports.
- Tax reports.

## Done when

- Activity view live on desktop and mobile, filters in the URL, edit and delete from the list work.
- `list_trades` deployed and answering.
- Gates green: `npm run lint && npx tsc -b && npm test && npm run build`.
- Frontend and `mcp` function deployed with the documented deploy commands, live bundle checked.
