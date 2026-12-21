# Plan: upcoming dividend dates

Status: ready to implement after step 0. Issue: #78. Needs #74 (shared Yahoo summary request).

## Goal

Show when a stock goes ex-dividend and when it pays, on its page, and list the upcoming dates of all held stocks on the portfolio page.

## Step 0: check the data

Not verified yet: whether Yahoo's `calendarEvents` has future ex-dividend dates for European stocks. Check it together with step 0 of `non-us-metrics.md`, also for `AAPL`, `ALV.DE` and the distributing ETF `VGWL.DE`. If future dates are missing for most of them, stop and reconsider: this feature is not worth building with guessed dates.

Verified: the chart data (`events=div`) returns past payments with date and amount in the quote currency, for example two for `SAP.DE` within two years.

## Decisions

| Topic | Decision |
| --- | --- |
| Source | Yahoo summary (`calendarEvents.exDividendDate`, `dividendDate`) for all stocks and ETFs, US included. |
| No announced date | Show nothing. Dates are not guessed from earlier years. |
| Amount | The source has no amount for the coming payment. Show the last payment as "last €2.50", and use it for an estimate marked with "approx.". |
| Expected income | Last payment × held quantity, in EUR, before tax. Only for a stock whose ex-date is still ahead. |
| Portfolio list | Held stocks only, next 60 days: ex-dividend dates and earnings dates together, sorted by date. |
| Push before the ex-date | Out of scope, possible follow-up. |

## Data

```sql
create table public.symbol_dividends (
  symbol text primary key,
  ex_date date,
  pay_date date,
  last_amount numeric,
  last_date date,
  currency text,
  fetched_at timestamptz not null default now()
);
alter table public.symbol_dividends enable row level security;
create policy "read for allowed users" on public.symbol_dividends
  for select to authenticated using ((select public.is_allowed()));
```

A separate table, not more columns in `symbol_events`: both have their own source and may fail independently.

- Provider method `dividends(symbol): Promise<DividendInfo | null>`; providers without data return `null`.
- Default provider: dates from the shared summary request, last payment from the chart data (one year, `events=div`), pence converted to pounds. Past ex-dates and pay dates become `null`. Crypto returns `null` without a request.
- `_shared/dividends.ts`, `getDividends(admin, symbols)`: 24 hour cache like `getEvents()`, symbols without a dividend are stored too, failures are not. At most 20 new symbols per call.
- `market` function: action `dividends`, at most 200 symbols.

## UI

- **Stock page:** a line below the earnings line: "Ex-dividend: Thu, 6 May 2027 · payment 11 May · last €2.50". The line keeps its space while loading and collapses only for stocks known to pay nothing, before the first paint.
- **Portfolio page:** card "Upcoming dates" (`src/portfolio/DatesCard.tsx`) below the analysis card. Each row: date, logo and name, type (ex-dividend or earnings), approximate amount. The first 5 rows, then "Show all". Rows open the stock page. No card without dates.
- Note below the card: "Buy before the ex-date to receive the dividend. Amounts are estimates based on the last payment, before tax."
- The same stock in several portfolios is one row with the summed quantity; archived portfolios do not count.

Loading: with the other portfolio extras after the quotes, so the page does not start slower.

## Tests

- Provider: future, past and missing dates; pence; no payment in the last year.
- Card model: sorting, 60 day limit, today included, several portfolios, sold position, foreign currency, missing amount, estimated earnings date marked.
- Database: signed-in user reads, cannot write.
- UI mock: no dates (no card), partly loaded, more than 5 rows, 390 px, no layout shift.
- Live with the test account and one stock with an announced date, compared with the company's own announcement.

## Out of scope

Dividend history charts, forecasts for the year, tax calculation, calendar export, dates for the whole market.
