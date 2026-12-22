# Plan: display currency per portfolio

Status: ready to implement. Issue: #92.

## Goal

The portfolio page shows every value in euros, the page of a US stock shows dollars. Each portfolio gets its own display currency, each watchlist group can have one, the overall total follows a global setting, and the stock page uses the currency of the place it was opened from.

## Decisions

| Topic | Decision |
| --- | --- |
| Currencies offered | Euro and US dollar. The calculation works for any ECB currency, the UI offers these two. |
| Portfolio | Uses the existing, so far unused column `portfolios.currency` (default `EUR`). No migration for this part. |
| Watchlist group | New nullable column `watchlist_groups.currency`. Empty = trading currency of each stock, as today. Items without a group and shared lists stay in the trading currency. |
| Overall total | `total_currency` in `user_settings.settings`, default `EUR`. Applies to the totals card, history chart incl. index comparison, allocation, dividends card and upcoming dates. |
| Stock page | Header price, change, extended-hours and closing price in the currency of the origin (see below), original price in small print. |
| Chart, alerts, analyst targets, key figures | Stay in the trading currency: alert rules and targets are stored in it, and a chart converted at one rate would show wrong past prices. The small print in the header names that currency. |
| Column "Price" in the portfolio list | Stays in the trading currency, as today. Average cost, value and gain use the portfolio's currency. |
| Activity, tax report, CSV export, MCP tools | Stay in euros. The tax report must. |
| Rates | ECB daily rates, as today. Current values use today's rate, bookings the rate of their day (see below). |
| Missing rates | Fall back to today's behaviour (euros in the portfolio, trading currency in the watchlist). Never show an unconverted number with the wrong symbol. |

## Calculation

Do not multiply euro results by today's rate. A stock bought for $100 and now at $120 has gained 20 % in dollars, but its euro cost was fixed at the rate of the purchase day; converting that back gives a wrong cost and gain. Instead run the existing engine with another base currency.

**`supabase/functions/_shared/positions.ts`**, one change in `toEur`: rates mean "units per 1 base". Euro amounts are divided by `fx.EUR` when it is set:

```ts
if (amount === 0) return amount
if (currency === 'EUR') return amount / (fx.EUR || 1)
```

With today's tables (`EUR: 1` or missing) nothing changes. The name stays; the comment explains the base.

**`src/portfolio/currency.ts`** (new, pure):

```ts
export type DisplayCurrency = 'EUR' | 'USD'
/** Unknown value or missing rate → 'EUR'. */
export function displayCurrency(v: string | null | undefined, fx: FxRates): DisplayCurrency
/** Rates per 1 `base` instead of per 1 EUR; the base itself is exactly 1. */
export function rebaseFx(fx: FxRates, base: DisplayCurrency): FxRates
/** The same per day. The base has no entry, EUR gets 1 / rate. */
export function rebaseHistory(hist: FxHistory, base: DisplayCurrency): FxHistory
/** Bookings in `base`: price, fees and taxes converted, `currency = base`, `fx_rate = null`. */
export function txsIn(txs: Tx[], base: DisplayCurrency, fx: FxRates, hist: FxHistory): Tx[]
/** Benchmark prices (EUR) in `base`, each day at its own rate. */
export function closesIn(closes: Closes, base: DisplayCurrency, hist: FxHistory): Closes
/** Watchlist and stock page: all price fields at today's rate; percentages unchanged. */
export function quoteIn(q: Quote, cur: string | null, fx: FxRates | null): Quote
/** Positions valued in the total currency; amounts of each portfolio replaced by its own. */
export function valuateAll(...): { positions: Position[]; totals: Totals; byDepot: Record<string, { currency: DisplayCurrency; positions: Position[]; totals: Totals }> }
```

- For `EUR`, `rebaseFx`, `rebaseHistory`, `txsIn` and `closesIn` return their input unchanged (same reference). Euro users see exactly today's numbers.
- `txsIn`: a booking already in `base` keeps its amounts and drops `fx_rate`. Otherwise the amount goes to euros with the booking's own `fx_rate`, else the rate of its day, and from there to `base` at the rate of that day. Days without a rate use the last one before (`closeAt`), then today's. Pence (`GBX`, `GBp`) go through GBP. `quantity` never changes, so splits are untouched.
- `valuateAll`: one run in the total currency for `positions` and `totals`, one run per portfolio with a different currency. `share` always comes from the first run, because weights refer to the whole. `Position.currency` stays the quote's currency; do not reuse it for the display currency.
- `quoteIn` covers `price`, `change`, `close_price`, `ext_price`, `day_low`, `day_high` and any other absolute price field of `Quote`; `change_pct` and `ext_change_pct` stay.

**History**: `useHistory` receives the total currency and passes `txsIn(...)`, `rebaseFx(...)` and `rebaseHistory(...)` to the unchanged `buildHistory`. Add `USD` to the loaded currencies when the total is in dollars, even if nothing is held in dollars. `useFxHistory` is exported from `useHistory.ts`. Benchmark prices go through `closesIn`.

**Loading**: the daily rates are needed only if a portfolio (or the total) is not in euros and contains a booking in another currency. Then request them once per day (`fxs:` cache, already there). Until they arrive, average cost and gain of that portfolio show the skeleton; value and "today" show at once. If the request fails, use today's rate.

## Which currency on the stock page

`open(symbol, cur?)` in `src/lib/nav.ts` stores `cur` in `history.state` next to `from`. It survives a reload and the back button.

1. Opened from a portfolio row: that portfolio's currency. The same stock in two portfolios therefore shows the currency of the row that was tapped.
2. Opened from the watchlist (list or tiles): the group's currency; `null` means trading currency.
3. Opened from the allocation or the upcoming dates: the total currency.
4. No origin (search, market map, alert, direct link): the active portfolio holding the largest position in the stock, then its watchlist group, then the trading currency. Take the portfolios from the existing `pf1:` browser cache; do not add a request.

`undefined` (no origin) and `null` (trading currency) are different, keep them apart.

Rates for the watchlist and stock page: small hook `useFxRates(needed)` with the browser cache (`fx`) first, then `fetchFx`. It requests nothing if no group has a currency and no page needs one. With no cached rate yet, the header shows the skeleton, not the original price first.

## Database and functions

`supabase/migrations/20261222000000_group_currency.sql`:

```sql
alter table public.watchlist_groups
  add column currency text check (currency in ('EUR', 'USD'));
```

Existing row policies of the table cover the column. `_shared/start.ts` selects `currency` for the groups, so the `market` function is redeployed. Order: migration, `market`, frontend. Also add the column to the select after creating a group in `useListActions.ts` and to the `Group` type (optional, because the browser cache may hold older groups).

## UI

Portfolio page (made-up numbers):

```
Total value  €52,310.00                    ← total currency
▾ Broker A   3      €31,200.00  +1.2 %  ⋮
▾ Broker B   2      $22,600.00   −0.4 %  ⋮  ← this portfolio in dollars
```

- `PfMenu` gets one entry like the cost method: "Show in US dollars" / "Show in euros". Update at once, save, toast with the name, reload on error. Portfolio page and position tab share the select string for `portfolios`; keep them in sync.
- Rename `colValueEur` ("Value €") to `colValue` ("Value"), because rows can differ. `valuationNote` no longer says "in euros".
- `Rows.tsx`, `HistoryCard`, `BenchmarkRow`, `AnalysisCard` and `DatesCard` take a `currency` prop and use `money()` / `moneySigned()`; the module-level `compact` and `eur0` formatters become per currency (cached in `src/lib/format.ts`). `ActivityTab`, `ClosedPositions`, `TaxTab` and `TaxPrint` are not touched.
- Position tab on the stock page: one block per portfolio, each in its own currency.
- Account → Prices: "Total value in" with a two-button `.seg` (€ / $), stored like `usePreferExt`.
- Watchlist group: a small `<select>` (Original / € / $) with the class `gh-tool` in the group header, so it appears only while editing, next to rename and delete. It needs an `aria-label` and works with the keyboard.
- Converted watchlist prices show the target symbol. `signalBadge` compares currencies, so give it the original quote, otherwise the analyst badge disappears.
- Stock page small print, only if converted: "Trading price $123.45 · chart and alerts in USD". Reserve its line while loading so nothing jumps. The alert dialog, chart, metrics and signals get the original quote; the position tab gets it too, since it converts itself.

`Watchlist.tsx` has 482 lines. Move the conversion into `rowData.ts` and a small hook so it stays under 500.

## Tests

Pure (`src/portfolio/currency.test.ts`):

- Bought 10 at $100 with `fx_rate` 1.2, now $120 at rate 1.0: dollars show cost $1,000, gain $200, 20 %.
- Bought 10 at 100 € on a day with rate 1.2: cost $1,200 with daily rates, today's rate without them.
- GBP and pence bookings; EUR stock in a dollar portfolio; USD stock in a dollar portfolio is exact (no rounding through euros).
- `EUR` returns the same numbers and references as before; all existing tests pass unchanged.
- FIFO and average cost, partial sale, split, transfer, fees; stock without a price.
- Two portfolios with different currencies holding the same stock; shares add up to 100 %.
- No dollar rate available: everything in euros. Unknown value in `portfolios.currency`: euros.
- History in dollars: last point equals the total; a constant dollar price and a moving euro rate give a gain of 0 in dollars; the same for the index line.
- `quoteIn`: all price fields converted, percentages and originals untouched, same currency returns the same object.
- Origin rules 1 to 4, including `null` against `undefined`, and a stock in two portfolios.

UI with mocked backend (Playwright, both themes, 390 px and desktop, console empty): switch a portfolio and reload, switch the total, set a group, open the same stock from both portfolios, slow and failed rate requests, no layout shift, long dollar amounts do not break the row.

Live with the test account: migration applied, portfolio and group switched, one dollar gain recalculated by hand, then set back.

## Order of work

1. `toEur`, `currency.ts` and tests.
2. Portfolio page, position tab, total setting, history and index comparison.
3. Migration, `start.ts`, watchlist groups.
4. Stock page with origin.
5. Texts in both languages, CHANGELOG (`Unreleased`, name the migration and the `market` function), screenshots, deploy, live check.

One pull request that closes #92.

## Out of scope

Other currencies in the UI, a chart in the display currency, activity and tax report in dollars, MCP output, display currency for shared lists.
