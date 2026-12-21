# Plan: price alerts in the chart

Status: ready to implement. Issue: #76. Needs #80 (pence) first.

## Goal

See active price alerts as lines in the stock chart, and create one by picking a price in the chart instead of typing it.

## Decisions

| Topic | Decision |
| --- | --- |
| Which alerts | Active `price_above` and `price_below` rules of the open symbol. Triggered rules are inactive and disappear. |
| Creating | A bell button next to the line/candle switch starts pick mode; the next click or tap in the chart sets the price. On desktop, a right-click in the chart does the same directly. |
| After picking | The existing `AlertDialog` opens with kind and price filled in. Nothing is saved without its "Create alert" button. |
| Kind | Price above the current quote gives "above", otherwise "below". |
| Moving a line by dragging | Out of scope, it clashes with scrolling on touch devices. |

Alerts are compared with the quote, which is in pounds for London stocks. The chart uses pence until #80 is fixed; without that fix a picked price would be 100 times too high.

## Implementation

- **Shared rules:** `useAlertRules(symbol)` in `src/lib/useAlertRules.ts` returns `{ rules, reload }`. `Detail.tsx` owns it and passes it to `AlertDialog` (which loads its own list today) and `PriceChart`, so a new or deleted alert shows up in both at once.
- **Lines:** new file `src/detail/alertLines.ts` with `syncAlertLines(series, rules, colors)`, using `series.createPriceLine()` (dashed, 1 px, `--accent`, axis label "▲" or "▼"). Price lines belong to a series, and only one of the line and candle series is visible, so add them to both. Recreate them on theme change.
- **Lines outside the visible range:** they do not change the scale, otherwise a distant alert would flatten the curve. A small text under the chart says how many alerts are outside the view ("1 alert outside the visible range").
- **Picking:** `api.subscribeClick()` and `series.coordinateToPrice(point.y)`. Ignore clicks without a point, in the volume strip (below 76 % of the height), and prices of 0 or less. Works with the logarithmic scale because the conversion is done by the series.
- **Rounding:** two decimals from 1 upwards, otherwise the precision `paintSeries()` already uses for small prices.
- **Pick mode:** `aria-pressed` on the button, crosshair cursor, hint "Tap a price, Esc to cancel" in the legend line (same height, nothing moves). Ends after a pick, on Escape, on a range change and on leaving the tab.
- **Dialog:** `AlertDialog` gets an optional `initial: { kind; threshold }`.
- **No quote yet:** the bell button is disabled.

After reverse splits the chart shows old prices as traded at the time. The price axis on the right edge still matches today's price, so a picked level is correct.

`Chart.tsx` has about 350 lines; pick mode goes into `src/detail/usePricePick.ts` to stay clear of the 500 line limit.

## Tests

- `alertLines`: only active price rules, both series, removal of deleted rules, no rules.
- Pick: kind above and below, equal to the quote, rounding for 0.00001234 and 1234.567, volume strip ignored, price ≤ 0 ignored.
- UI mock: click and right-click (desktop), tap (phone emulation), Escape, dialog prefilled, new line appears without reload, scrolling and pull to refresh still work, both themes.
- Live with the test account: create by click, reload, line at the same price, delete, line gone.

## Out of scope

Drawing tools, trend line alerts, lines for purchase prices, alerts in the portfolio history chart.
