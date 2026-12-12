# Plan: tax report (realized gains and losses per year and portfolio)

Status: implemented (see "Implementation notes" at the end). Issue: #49. Builds on #39 (activity view); covers the FIFO part of #40.

## Goal

Users who leave an external portfolio tracker lose its tax report. stockdeck already holds every transaction, so it can produce the same report: realized gains and losses per calendar year and portfolio, computed the way German tax law requires, with dividends and withheld taxes, exportable as CSV and PDF for the tax adviser.

The report is an aid for the tax return, not a tax assessment. The page says so in one line.

## Decisions

| Topic | Decision |
| --- | --- |
| Cost method | **FIFO per portfolio and security** (§ 20 Abs. 4 Satz 7 EStG: per securities account, first in first out). The positions view keeps average cost; the report always uses FIFO. |
| Grouping | Calendar year (sale date) → portfolio → asset class → sale. |
| Asset classes | `stock`, `fund` (ETFs and funds), `derivative` (CFDs, options, certificates with leverage), `crypto`, `other`. Stocks are a separate loss pot in Germany, so they are never mixed with the rest. |
| Taxes withheld | Shown separately, **not** subtracted from the gain (the activity view subtracts them; the report must not). |
| Fees | Buy fees raise the cost of the lot; sell fees lower the proceeds (selling costs). Standalone `fee` rows are listed, not netted. |
| Currency | Each leg converted at the ECB rate of its own trade date (buy at buy date, sell at sell date). Stored `fx_rate` wins; missing rates are filled from historical ECB rates, never from today's rate. |
| Dividends | Included: gross, withheld tax, net, per year, portfolio and asset class. Simple sums, no treaty or refund logic. |
| Out of scope | Vorabpauschale, Teilfreistellung, foreign tax credit calculation, loss carry-forward across years, short positions. The report lists the inputs; the adviser applies these rules. |
| Data model | Derived from `transactions`. One migration for asset classes and one for a historical FX cache (see below). |

## Computation (`supabase/functions/_shared/fifo.ts`, new)

Pure TypeScript like `positions.ts`, used by the app and the MCP function. Keep `positions.ts` untouched apart from shared helpers (`toEur`, `RANK`, sort order).

```ts
export type Lot = { tx_id: string; date: string; quantity: number; cost_eur: number /* incl. buy fees */ };

export type Realization = {
  sell_tx_id: string;
  portfolio_id: string;
  symbol: string;
  isin: string | null;
  name: string | null;
  asset_class: AssetClass;
  sale_date: string;
  quantity: number;
  proceeds_eur: number;   // quantity × price at sale-date rate, minus sell fees
  cost_eur: number;       // sum of consumed lot costs
  gain_eur: number;       // proceeds_eur − cost_eur
  taxes_withheld_eur: number;
  lots: { date: string; quantity: number; cost_eur: number }[];
  held_days_min: number;  // oldest and youngest consumed lot, for crypto (§ 23 EStG, one-year rule)
  held_days_max: number;
  flags: Flag[];          // see "Data quality"
};

export function realize(txs: Tx[], ctx: { fx: HistoricFx; classes: Record<string, AssetClass> }): {
  sales: Realization[];
  dividends: DividendRow[];
  open_lots: Lot[];
  flags: Flag[];
};

export function taxYear(r: ReturnType<typeof realize>, year: number): TaxYearSummary[]; // per portfolio and asset class
```

Rules:

1. Order: date, then `RANK` (inflow before outflow on the same day), then `created_at`. Same as `replay`.
2. `buy` / `transfer_in` add a lot. `sell` consumes lots oldest first; a partial lot is split pro rata (quantity and cost).
3. `split` multiplies the quantity of every open lot by the ratio; cost stays.
4. `transfer_out` → `transfer_in` between two portfolios of the user: the lots move with their original date and cost (a depot transfer is not a sale). Matching: same symbol or ISIN, same quantity, `transfer_in` within 10 days after `transfer_out`. Unmatched `transfer_in`: lot at its own price and date, flag `transfer_unmatched`.
5. Sale larger than the open lots: the uncovered part gets cost 0, flag `missing_buys`. Sale without any lot: same, the row is still listed.
6. Crypto: `held_days_min ≥ 365` → mark the sale as tax-free (§ 23 EStG) but still list it. Mixed lots (some over, some under one year): split the realization into two rows.
7. Derivatives/CFDs: treated like any other sale (open with buy, close with sell). Short CFDs cannot be represented in the current model: flag `unsupported_short` if a sale has no lot and the class is `derivative`; no guessing.

### Data quality flags

Each flag is shown on the row and counted in the year summary: `missing_buys`, `missing_fx` (no stored rate and no historical rate found), `transfer_unmatched`, `unsupported_short`, `unclassified` (asset class guessed). A year with flags shows a warning banner: "N sales need checking".

## Data model

### Asset class (`supabase/migrations/<ts>_asset_class.sql`)

New table `asset_classes (user_id, symbol, asset_class, source)`, primary key `(user_id, symbol)`, RLS like `transactions` (own rows only). `source`: `auto` or `manual`.

Default when no row exists, in this order:
1. Yahoo `quoteType` from the existing profile lookup: `EQUITY` → stock, `ETF`/`MUTUALFUND` → fund, `CRYPTOCURRENCY` → crypto.
2. Symbol pattern `XXX-EUR` / `XXX-USD` → crypto.
3. Else `other` with flag `unclassified`.

Users correct the class per symbol in the report (small select on the row); that writes a `manual` row. Connectors may set `derivative` for CFD positions when they import them (follow-up per connector, not part of this step).

### Historical FX (`supabase/migrations/<ts>_fx_history.sql`)

Table `fx_history (date, currency, rate)`, primary key `(date, currency)`, readable by all allowed users, written only by Edge Functions. The existing frankfurter.app client in `_shared/portfolio.ts` gets a `historic(dates, currencies)` call (frankfurter supports date ranges); missing dates are fetched once and cached. Weekends and holidays use the last published rate before the date.

No bank data, account numbers or balances are stored anywhere new.

## UI

Required reading: `src/Portfolio.tsx`, `src/portfolio/ActivityTab.tsx`, `ActivityToolbar.tsx`, `ClosedPositions.tsx`, `src/styles/portfolio.css`, `theme.css`. Reuse `.seg`, `.listhead`, `.mcard`, `.txtable`, `Sk`, `num`, `up`/`down` via `pfDir`. Compare the finished page side by side with the Activity view before reporting done.

### Navigation

Third segment on the portfolio page: **Positions | Activity | Tax report**. Route `#/portfolio/tax?y=2026&pf=…`. `parse()` in `src/lib/nav.ts` keeps accepting the old routes.

### Tax report view (`src/portfolio/TaxTab.tsx` and siblings, each < 500 lines)

1. **Toolbar**: year (default: last year with sales; current year selectable), portfolio (all / one). Right: "Export CSV", "Export PDF".
2. **Disclaimer line** (muted): "Computed with FIFO per portfolio. Not tax advice; check with your tax adviser."
3. **Summary card** per selected scope, one block per asset class: gains, losses, net, number of sales; below: dividends gross, taxes withheld, fees. Warning banner if flags exist.
4. **Per portfolio** (collapsible section, open by default when one portfolio is filtered): table of sales grouped by asset class with a subtotal row each.
   - Desktop columns: sale date, security (name, ISIN), quantity, proceeds, cost, gain/loss, taxes withheld, held (min–max), flags.
   - Mobile (≤ 767 px): two-line rows as in the Activity view, no horizontal scrolling.
   - Row click: expands the consumed lots (buy date, quantity, cost). Link "Show transaction" opens the existing `TxDialog`.
5. **Dividends** section per portfolio: security, gross, tax withheld, net.
6. **States**: skeleton while loading; "No sales in 2026" empty state; flags explained in a tooltip.

### Export

- **CSV**: one row per realization, semicolon-separated, German number format optional by locale, columns as the desktop table plus `portfolio`, `asset_class`, `lots` (compact `date:qty:cost|…`). Second file for dividends. Reuse `src/lib/csv.ts`.
- **PDF**: print stylesheet plus `window.print()` on a dedicated print layout (summary per portfolio and asset class, then the sales tables). No PDF library. Title "Realized gains and losses 2026", generation date, method line, flag count.

### i18n

All strings under `portfolio.tax.*` in `de.json` and `en.json`. German labels: "Steuerreport", "Realisierte Gewinne", "Realisierte Verluste", "Aktien", "Fonds/ETFs", "Derivate/CFDs", "Krypto", "Sonstige", "Einbehaltene Steuern", "Prüfen".

## MCP tool `tax_report` (`supabase/functions/mcp/portfolio.ts`)

Read-only. Input: `year` (required), `portfolio` (name or id, optional), `detail` (`summary` default, or `sales`). Output: `{ currency: "EUR", method: "FIFO", years: [...], sales?: [...], dividends?: [...], flags: [...] }`. Bump `SERVER.version`, add to the tool list test.

## Tests

Unit tests for `fifo.ts` with invented numbers, one per rule:

- partial sale across two lots; lot split pro rata;
- sell fees and buy fees in proceeds and cost; taxes not in the gain;
- split between buy and sale;
- foreign currency: buy and sale at different stored rates; missing rate filled from `fx_history`; no rate → `missing_fx`;
- transfer between portfolios keeps lot date and cost; unmatched transfer flagged;
- sale without lots → `missing_buys`;
- crypto over and under one year, mixed lots split;
- same-day buy and sell;
- FIFO vs average cost: a fixture where both differ, to make the difference visible;
- year boundary: sale on 31 Dec counts in that year, lot from the previous year consumed.

Plus: hash parsing for `#/portfolio/tax`, CSV column order, MCP `tax_report` totals for a fixture, i18n key test. Browser check with the existing Playwright mock and invented demo data: desktop and mobile, light and dark, print preview, no console warnings.

## Acceptance against an external tracker export

Before the tracker account is closed, the owner exports its activities per portfolio and its tax report for the year. These files stay outside the repository (local only, never committed):

- `parqet-<portfolio>-activities.json` (one per portfolio, JSON activities export)
- `parqet-<portfolio>-activities-kompakt.csv` (CSV export where JSON is not available)
- `stockdeck-transactions-<date>.json` (stockdeck export of the same day)
- the tracker's tax report PDF for the year

A script `scripts/compare-tax-report.ts` (paths as arguments, prints only differences, no totals to stdout by default) computes the stockdeck report for a year and compares per portfolio and asset class with the tracker's numbers, plus per sale.

Done when: every difference is explained by bookings made after the tracker export date (for example sales entered later), or by a documented method difference (tracker uses average cost where stockdeck uses FIFO; check which one the tracker's tax report uses before comparing). Any other difference is a bug.

## Docs

- README feature list: "Tax report: realized gains and losses per year, portfolio and asset class (FIFO), CSV and PDF export".
- CHANGELOG `Unreleased`: same line plus "MCP tool `tax_report`".

## Privacy

The repository is public. No real transactions, portfolio names, amounts, account numbers or screenshots of a real instance in code, tests, fixtures, commits or pull requests. The comparison files stay local.

## Open questions (decide during implementation, defaults in brackets)

1. Does the tracker's tax report use FIFO or average cost? [Check its PDF; compare with the matching method.]
2. How do CFD positions arrive from the import (buy/sell pairs, or one realized P/L row)? [Inspect the import before building the derivative path; if only P/L rows exist, add a `realized` transaction type in a follow-up instead of faking lots.]
3. Should the user be able to override FIFO per portfolio for display (#40)? [No, the report is FIFO only; #40 stays open for the positions view.]

## Done when

- Tax report live on desktop and mobile, year and portfolio filter in the URL, CSV and PDF export work.
- Acceptance comparison done for the current year, differences explained as above.
- `tax_report` deployed and answering.
- Gates green: `npm run lint && npx tsc -b && npm test && npm run build`.
- Frontend, migrations and `mcp` function deployed with the documented deploy commands, live bundle checked.

## Implementation notes

- **Historical FX**: no `fx_history` table. The `market` function has a new action `fx_series` that fetches the ECB time series from frankfurter.app once per currency list (12 h in memory); the app keeps it for a day in the browser cache. Trades have no stored `fx_rate` in practice, so this series is essential.
- **Asset classes**: table `asset_classes` (own rows, RLS) as planned; the default is guessed from symbol (crypto pairs), name (fund and derivative keywords) and ISIN. Connector-specific CFD flags remain a follow-up.
- **PDF**: print layout (`TaxPrint`), saved as PDF from the print dialog; the document title becomes the file name.
- **Acceptance** (`scripts/compare-tax-report.ts`): run against a real tracker export. Apart from sales booked after the export date, the differences were all method differences: the tracker's "gross" gain leaves fees out (the report includes buy and sell fees, as tax law requires), and for a USD portfolio the tracker converts the USD gain at today's rate, while the report converts each leg at its trade-date rate.
- **Deviations**: without a historical rate the current ECB rate is used and the row is flagged `missing_fx` (a report with a marked estimate is more useful than none). Crypto sales with lots on both sides of the one-year limit stay one row with separate taxable and tax-free amounts. A paired transfer moves the lots at the position of the outbound booking.
- Open question 1 answered: the tracker used FIFO as well.
