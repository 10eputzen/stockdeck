# Plan: compare portfolio performance with an index

Status: ready to implement. Issue: #75. Do #80 (pence) first, otherwise London stocks distort the comparison.

## Goal

The portfolio history shows value, cost and the gain of the chosen range. It does not answer: would an index fund have done better? Add an optional comparison that puts the same money into an index fund on the same days, and show the largest drop in the range.

## Decisions

| Topic | Decision |
| --- | --- |
| Method | "Same deposits": start with the portfolio's value at the start of the range, then buy or sell index units for every later deposit or withdrawal (`netIn` in `HistPoint`). The result is in euros and directly comparable with the gain already shown. |
| Index data | Accumulating ETFs quoted in euros, so reinvested dividends and currency moves are included and no extra conversion is needed. |
| Choice | None (default), MSCI World `EUNL.DE`, S&P 500 `SXR8.DE`, DAX `EXS1.DE`, FTSE All-World `VWCE.DE`. The chart source returns all four in EUR (checked). Stored in `localStorage` per device. |
| Dividends | The portfolio's gain leaves out dividends, but the ETFs reinvest theirs. For the comparison, the net dividends received in the range are added to the portfolio's result and named. The gain in the header stays as it is. |
| Withdrawals larger than the index position | Units would become negative and the result meaningless. Then show "Comparison not possible for this range" instead of a number. |
| Range older than the ETF | Same message, with the date the ETF data starts. |
| Largest drop | Always shown, independent of the comparison. Deposits and withdrawals must not count as a rise or a fall. |

## Calculation (`src/portfolio/benchmark.ts`, pure)

```ts
export type BenchResult =
  | { ok: true; line: { date: string; value: number }[]; gain: number }
  | { ok: false; reason: 'too-old' | 'withdrawals' | 'no-data'; since?: string }

/** `points` = unthinned points of the range incl. the base day, as returned by slice(). */
export function benchmark(points: HistPoint[], closes: Closes): BenchResult
export function maxDrawdown(points: HistPoint[]): { pct: number; from: string; to: string } | null
```

- `units₀ = value₀ / close₀`; per day `units += (netInₜ − netInₜ₋₁) / closeₜ`; `lineₜ = units × closeₜ`, using `closeAt()` for days without a price.
- `gain = lineₙ − value₀ − (netInₙ − netIn₀)`, the same formula as `slice()`.
- Units below zero (beyond a small rounding tolerance) return `withdrawals`.
- Range "Max" starts with value 0 or the first purchase; the first deposit then buys the first units.
- Drawdown: chain daily returns into an index. With `d = netInₜ − netInₜ₋₁`: a deposit counts at the start of the day, `valueₜ / (valueₜ₋₁ + d)`; a withdrawal at the end, `(valueₜ − d) / valueₜ₋₁`. Days with a base of 0 are skipped. The result is the largest fall from a previous high with both dates.
- Both run on the full daily points. Only the drawn line is thinned, on the same days as the portfolio line (`thin()`).

Prices older than about three years are weekly or monthly (`neededRanges`), so for "Max" the drop is approximate. The tooltip says so.

## Loading

Export `loadSeries()` from `useHistory.ts` and use it for the chosen ETF only, in a new hook `useBenchmark(symbol, first)`, cached for the day under its own key. Nothing loads while the comparison is off. The history chart never waits for the benchmark; the line is added when it arrives.

## UI (`HistoryCard`)

```
Depotverlauf   ● 52.310 €  ┄ Einstand 48.000 €        +1.240 € (+2,4 %)
[1M|6M|1J|Max]                       Vergleich: [MSCI World ▾]
…chart, index as a thin line in --accent…
Depot +1.320 € (inkl. 80 € Dividenden) · MSCI World +1.710 € · Differenz −390 €
Größter Rückgang −8,4 % (12.03.–09.04.)
```

(Made-up numbers.) The comparison row has a fixed height as soon as an index is chosen, so nothing jumps. On phones the row wraps to two lines and the select moves below the range buttons. The crosshair legend shows the index value of that day.

`HistoryCard.tsx` keeps the chart; the row and the select go into `src/portfolio/BenchmarkRow.tsx`.

## Tests

- `benchmark()`: no cash flows; deposit in the middle; partial withdrawal; full withdrawal and new start; withdrawals beyond the index position; ETF younger than the range; holiday without a price; single point; empty input.
- A portfolio that holds only the ETF itself gives a difference of 0 (within rounding).
- `maxDrawdown()`: a deposit or withdrawal alone gives no drop; rise only gives `null`; day with value 0.
- Dividends: only those in the range, net, in EUR.
- UI mock: off by default and no extra request, slow benchmark response, failed request, 390 px, both themes, no layout shift.
- Live with the test account; one manual recalculation of the 1 year result with raw closes.

## Out of scope

Own benchmark symbols, Sharpe ratio, alpha and beta, comparison per position, MCP.
