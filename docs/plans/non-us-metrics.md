# Plan: key figures and earnings dates for non-US stocks

Status: ready to implement after step 0. Issue: #74.

## Goal

For stocks outside the US, the key figures tab shows only the 52-week range and there is no next earnings date, because both come from Finnhub's free plan (US only). The signals tab already gets analyst data for these stocks from Yahoo's `quoteSummary`. Use the same source for key figures and earnings dates.

## Step 0: check the data

Not verified yet: which fields `quoteSummary` fills for European stocks. Direct requests were throttled (HTTP 429) while this plan was written. Before building, call `yahooSummary()` once from the deployed environment, which can reach it (the signals use it), for `SAP.DE`, `ASML.AS`, `NESN.SW`, `VOD.L`, `7203.T` and the ETF `EUNL.DE`. Record field coverage in the issue. Fields that are empty for most of them are dropped from the mapping. Keep trimmed responses as test fixtures.

## Decisions

| Topic | Decision |
| --- | --- |
| Source | Yahoo `quoteSummary` for non-US symbols. US symbols stay on Finnhub. |
| Crypto | Skipped: no request, only the 52-week range as today. |
| Growth figures | Yahoo reports the latest quarter against the same quarter a year ago, Finnhub reports trailing twelve months. Show Yahoo's values with the label "Revenue growth (quarter)" / "Umsatzwachstum (Quartal)". |
| Mixed currencies | If the reporting currency differs from the quote currency (pence count as pounds), leave out P/S, P/B and EPS. They may mix both currencies. |
| Uncertain dates | A date range or a date marked as an estimate is stored as `estimated`, shown as "expected", and never triggers the earnings push. |
| EPS and revenue estimates | Not shown for non-US stocks; the app would need the reporting currency for them. |

## Data

### Provider (`_shared/providers/finnhub-yahoo/fundamentals.ts`)

One call with `summaryDetail`, `defaultKeyStatistics`, `financialData`, `calendarEvents`, `quoteType`. Put it in a new file `summary.ts` in the same folder, with a 60 second memo per symbol, because `metrics()` and `earnings()` need the same response. `yahooSummary()` runs at most 5 requests at a time (shared queue), since Yahoo throttles bursts.

| `Metrics` field | Yahoo field | Conversion |
| --- | --- | --- |
| `market_cap` | `summaryDetail.marketCap` | ÷ 1,000,000 |
| `pe` | `summaryDetail.trailingPE` | |
| `ps` | `summaryDetail.priceToSalesTrailing12Months` | |
| `pb` | `defaultKeyStatistics.priceToBook` | |
| `eps` | `defaultKeyStatistics.trailingEps` | |
| `dividend_yield` | `summaryDetail.dividendYield` | × 100 |
| `beta` | `summaryDetail.beta` | |
| `gross_margin`, `operating_margin`, `net_margin` | `financialData.grossMargins`, `operatingMargins`, `profitMargins` | × 100 |
| `revenue_growth`, `eps_growth` | `financialData.revenueGrowth`, `earningsGrowth` | × 100 |
| `roe` | `financialData.returnOnEquity` | × 100 |
| `week52_high`, `week52_low`, `currency` | chart data, as today | |

`source` becomes `yahoo` when the summary was read and `yahoo-range` when only the 52-week range is available. `getMetrics()` keeps `yahoo-range` for 10 minutes instead of 12 hours, so a throttled request does not hide the figures for half a day.

`earnings()` for non-US symbols: earliest `calendarEvents.earnings.earningsDate` that is not in the past, as a calendar day in the exchange's time zone (`quoteType.timeZoneFullName`). Two different dates mean a range: take the first one and set `estimated`. A failed request throws, so `getEvents()` does not store it as "no date".

### Database

Migration: `alter table public.symbol_events add column estimated boolean not null default false;`

`EarningsEvent` gets `estimated: boolean`. `evaluateRules()` skips estimated dates.

## UI

- `src/detail/Metrics.tsx`: format market cap and EPS with the currency of the metrics instead of always US dollars. Show the "52-week range only" note only for `yahoo-range` and reword it to "Key figures are not available right now." / "Kennzahlen sind gerade nicht verfügbar."
- `src/Detail.tsx`: show the earnings line for all stocks, not only `isUs()`. Not for crypto. Reserve its height while loading, as today.
- `src/lib/events.ts`: estimated dates read "expected Thu, 28 January 2027" / "voraussichtlich Do., 28. Januar 2027". The watchlist badge appears only for confirmed dates; the earnings column shows estimated dates with a leading "~".

## Files

| File | Change |
| --- | --- |
| `supabase/migrations/<timestamp>_event_estimated.sql` | new column |
| `_shared/providers/finnhub-yahoo/summary.ts` | shared request, mapping (pure part testable under Node) |
| `_shared/providers/finnhub-yahoo/fundamentals.ts`, `yahoo.ts`, `types.ts` | use it, request queue, types |
| `_shared/fundamentals.ts` | cache time per source, `estimated` |
| `alerts/evaluate.ts` | skip estimated dates |
| `src/detail/Metrics.tsx`, `src/Detail.tsx`, `src/lib/events.ts`, `src/lib/supabase.ts`, `src/locales/*.json` | display |
| `CHANGELOG.md` | line under Unreleased |

## Tests

- Mapping with the recorded fixtures: percent conversion, missing fields, reporting currency different from quote currency, pence.
- Earnings: single date, range, only past dates, no date, day in the exchange's time zone.
- Failure: a 429 gives the 52-week range with source `yahoo-range` and the short cache time; `getEvents()` stores nothing.
- Alerts: an estimated date fires no push, a confirmed one does.
- UI mock: euro and Swiss franc values, partially filled data, 390 px width, no layout shift.
- Live with the test account: `SAP.DE`, `NESN.SW`, `VOD.L`, plus `AAPL` unchanged.

## Out of scope

Balance sheets, historical key figures, sector medians, key figures through MCP.
