# Plan: alert for a move over several days

Status: ready to implement. Issue: #77.

## Goal

Today's rules know only the move of a single day. A stock that loses 2 % a day for a week triggers nothing. Add an alert "moved by x % within n trading days".

## Decisions

| Topic | Decision |
| --- | --- |
| Rule | New kind `change_pct_days`; `threshold` = percent, `params.days` = 2 to 60 trading days (default 5), `params.dir` = `down` (default), `up` or `both`. |
| Scope | Per stock (alert dialog) or for the whole watchlist (Account → Notifications), like the earnings reminder. One rule per symbol and one for the watchlist. |
| Reference | Closing price n completed trading days before the current quote's day. The current day is never the reference. |
| Repeats | After a push, the same rule is silent for that stock for n trading days. Otherwise it would fire every day while the move lasts. |
| Watchlist and single rule both match | One push per stock and day; the single rule wins. |
| Dividends | Not adjusted; an ex-dividend drop counts as a move, as with the daily alert. |

## Data

### Closing prices

The alert job runs every 15 minutes. Loading charts for a whole watchlist each time would be throttled, and the past closes change only once a day. New table:

```sql
create table public.symbol_closes (
  symbol text primary key,
  closes jsonb not null,          -- [["2026-12-18", 123.4], …], ascending, at most 90 completed days
  fetched_at timestamptz not null default now()
);
alter table public.symbol_closes enable row level security;
-- no policies: only the service role reads and writes
```

`_shared/closes.ts`, `getCloses(admin, symbols)`: rows fetched today (Berlin date) are used as they are. Missing or older ones are loaded with `provider().chart(symbol, '6mo')`, 5 at a time, at most 40 per run; the rest follow in the next run 15 minutes later. Dates use the exchange's local day (`t + gmtoffset`). Pence are converted to pounds (done by the provider after #80; until then in this function).

### Splits

On the day of a split the quote is already adjusted, the stored closes may not be. Compare the quote's previous close with the last stored close before the quote's day: if they differ by more than 2 %, reload that symbol once and skip it if they still differ. A missed alert is better than "−90 %".

### Migration

Extend `alert_rules_kind_check` and `alert_rules_kind_symbol_check` (symbol optional, as for `earnings_tomorrow`), add two unique indexes as in `20261201000000_earnings_alert.sql`, and a check that `params.days` is a whole number from 2 to 60 for this kind.

## Evaluation (`alerts/evaluate.ts`)

- New inputs: `closes: Record<string, [string, number][]>`, `recentMoves: { rule_id; symbol; created_at }[]` (from `alert_events`, last 90 days, this kind only). `Quote` gets `quote_time` and `prev_close`.
- Quote day = `quote_time` in the exchange's day; reference = the nth-last close before it. Fewer than n closes (recent IPO): no alert.
- Silent period: no event of the same rule and symbol since the reference day.
- `dedupe_key`: `move:<symbol>:<date>`, so both rules together give one push.
- `run()` in `alerts/index.ts` already collects quotes per rule symbol; add the watchlist symbols for watchlist rules. The watchlist query that exists for earnings is shared.
- Texts (de/en): title "SAP.DE −8.2 % in 5 trading days", body "Now €171.20, alert at −8 %".

`evaluate.ts` has 157 lines; put the new rule into `alerts/moves.ts`.

## UI

- Alert dialog: new type "Move over several days" with percent, days and direction. The fields keep their place when the type changes.
- Account → Notifications: card "Larger moves in the watchlist" with a checkbox, percent (default 8) and days (default 5), like the earnings card.
- `ruleText()`: "−8 % in 5 days".

## Tests

- Reference day: Monday, holiday, exchange closed today, Asian exchange, crypto (seven days a week).
- Direction down, up, both; exactly at the threshold; fewer closes than days; no quote.
- Silent period: second day quiet, again after n trading days, other stock not affected.
- Both rules match: one push.
- Split day: mismatch leads to a reload, then skip.
- `getCloses`: limit of 40, failed symbol does not stop the others, no second request on the same day.
- PGlite: constraints for kind, symbol and days; signed-in user cannot read `symbol_closes`.
- Live: test account with a low threshold, run the job, one event, second run none.

## Out of scope

Own reference dates, indicators (RSI, moving averages), rules for portfolio positions only.
