# Plan: hide amounts

Status: ready to implement. Issue: #97.

## Goal

One tap hides everything that shows how large the portfolio is, so the app can be shown to a friend. Percentages, weights, curves and market prices stay.

The rule for every number: **per share or in percent stays, a sum or a quantity is hidden.** Quantities must go, because quantity × public price is the value.

This protects against people looking at the screen. It is not a lock: the data stays in the browser cache and one tap shows it again.

## Decisions

| Topic | Decision |
| --- | --- |
| Switch | Eye button next to the Positions / Activity / Tax switch, so it is in the same place in all three views. The same button in the position tab of the stock page, and a command in the palette (Ctrl+K). |
| Scope | Per device, in `localStorage` (`stockdeck.hideAmounts`), like the theme. Not in `user_settings`: hiding on the phone should not change the desktop, and a value arriving from the server later would show the amounts for a moment first. |
| Default | Amounts visible, as today. The choice survives a reload and sign-out until it is switched back. |
| Mask | Always four dots with the currency symbol: `•••• €`. Fixed length, so the number of digits is not visible. Gains keep sign and colour: `+•••• €`. Quantities: `••••`. |
| Amount with a percentage next to it | Only the percentage is shown: `+49.25 %` instead of `+•••• € (+49.25 %)`. Without a percentage, the mask. |
| How | The real number is never rendered. No CSS blur: it stays readable in tooltips, by copying and for screen readers. |
| Average cost per share | Stays visible. It follows from price and percentage gain anyway. |
| Export, tax PDF, CSV | Always contain the real numbers. They are files the user asks for, and a masked tax report would be useless. |

## Implementation

**`src/lib/hideAmounts.ts`** (new): `getHideAmounts()`, `setHideAmounts(on)` and `useHideAmounts()` with `useSyncExternalStore`. Read synchronously, so the first paint is already masked. Also listen to the `storage` event, so a second open tab follows. If storage is blocked, the choice lasts for the session.

**`src/lib/amounts.ts`** (new): pure `amounts(hidden)` returning `money(cur)`, `signed(cur)`, `whole(cur)`, `qty` and `qtyExact`, each with `.format(n)` like the existing formatters. Hidden, the mask is built from `formatToParts`: replace the number parts, keep sign, symbol and their position (`•••• €` in German, `€••••` in English). Visible, it returns the existing cached formatters. A small `useAmounts()` combines both.

Do not build the mask into `money()` in `format.ts`: market prices, key figures and analyst targets use it too and must stay visible.

**`src/ui/AmountsToggle.tsx`** (new): `ghost iconbtn`, eye / crossed-out eye, 44 × 40 px, fixed label "Hide amounts" with `aria-pressed`.

Layout, measured at 360 and 390 px: the phone header has no room, its title is already cut off today. The row with the view switch has room only if the switch shrinks: wrap switch and button in a flex row (gap 8 px), switch `flex: 1; min-width: 0`, below 768 px button padding `0 6px`, `letter-spacing: 0.02em` and columns `auto`. Without that, the German "Steuerreport" is cut off. With it, all three labels fit in both languages, and the desktop header keeps its height.

No request, migration or function change. Calls: 0, independent of the amount of data.

## Places

| File | Hidden | Stays |
| --- | --- | --- |
| `Portfolio.tsx` (portfolio header row) | value | percentage, number of positions |
| `portfolio/Rows.tsx` `TotalsCard` | total value, today, gain, cost basis | percentages |
| `Rows.tsx` `PosRow`, both layouts | quantity (also in `mobileQtyAvg`), value, change | average cost, price, percentage, weight |
| `HistoryCard.tsx` | legend (value, invested, index), gain, **price axis and crosshair label** | curves, dates, percentage |
| `BenchmarkRow.tsx` | portfolio, index, difference, dividends | shown as percentages instead, see below; largest drop |
| `AnalysisCard.tsx` | allocation amounts, dividend sums, labels above the bars | shares, bar heights, years, number of payments |
| `DatesCard.tsx` | expected dividend; divided by the public dividend per share it gives the quantity | dates |
| `ActivityTab.tsx` | sums, quantity, amount, realized gain | number of sales, price per share, percentage, holding period, split ratio |
| `ClosedPositions.tsx` | realized, dividends, total | period |
| `TaxTab.tsx` | all sums, quantities, proceeds, cost, gains, taxes, fees, `tax_free` | price per share, dates, number of sales |
| `PositionTab.tsx` | quantity, value, total cost, gain, fees | average cost, percentage, held since, price per share, split ratio |

Details that are easy to miss:

- **Dividend and fee bookings store the total in `price`** when `quantity` is 0. The price column in `ActivityTab` and `PositionTab` must be hidden for these two types.
- **History chart:** set `rightPriceScale.visible` with `applyOptions` when the switch changes, and once when the chart is created. Do not recreate the chart. This also removes the crosshair label.
- **Index comparison:** it shows only amounts today, so masking would leave nothing. Hidden, show each result divided by the same base as the range gain (`slice()` in `history.ts` additionally returns `basis`), the difference in percentage points, and leave out the dividend note. Base 0: mask.
- **Activity on phones** shows the realized gain without a percentage. Hidden, the pill shows `realized_pct`.
- **Editing a booking** opens a form with quantity and price. While hidden, tapping a booking first asks through `useDialogs()`: "Amounts are hidden. Show them to edit this booking?" Yes shows the amounts everywhere and opens the form, no does nothing. "Add transaction" and the CSV import open directly, the user enters those numbers.
- Tooltips and labels (`title`, `aria-label`, SVG `<title>`) contain no amounts today. Keep it that way.
- `TaxPrint.tsx` is always in the document, but only visible when printing. It keeps the real numbers.

Not affected, because they show market data only: watchlist, tiles, market map, stock chart (it has no purchase markers), key figures, signals, alerts, push messages. Notes are free text and are not masked. The MCP server is not a screen and does not change.

## Tests

Unit (vitest):

- `amounts`: German and English, EUR and USD, positive, negative, zero, tiny crypto quantities; the mask has the same length for 5 and 5,000,000; visible returns exactly today's text.
- Store: default, saved value, blocked storage, change notifies subscribers.
- `slice` returns `basis`; percentage of the comparison, base 0.
- Components with `renderToStaticMarkup` from `react-dom/server` (tried, works in the existing setup without a new package): `TotalsCard`, `PosRow` in both layouts, `AnalysisCard`, `ClosedPositions`, `BenchmarkRows`. Use distinctive numbers, for example quantity 7373, and check that hidden markup contains none of them, but does contain percentages, weight and price. Also with missing price, missing percentage and while loading (skeleton, not a mask).

Browser with mocked backend (Playwright, 360, 390 and 1280 px, both themes, both languages, console empty):

1. Hide, then go through Positions, Activity (closed positions open), Tax (a sale open) and the position tab. In each, collect visible text plus all `title` and `aria-label` values and search for the known amounts and quantities. Test data needs: a dividend and a fee with quantity 0, a split, a partial sale, a closed position, a dollar portfolio, an announced dividend, an index comparison.
2. Move the pointer over the history chart: no amount in legend, axis or crosshair.
3. Reload while hidden, with a slowed-down backend: no amount at any time, not even briefly.
4. Tap a booking while hidden: question appears; no keeps everything hidden, yes opens the form.
5. Tax PDF and CSV export while hidden: real numbers.
6. Switch back: every view shows the same text as before.
7. No layout shift of rows when switching, nothing cut off or wider than the screen, button reachable by keyboard.

Live after the deploy with a test user: step 1 with real quotes, desktop and phone width.

## Order of work

1. Store, `amounts` and tests.
2. Button, palette command, layout of the view switch.
3. Portfolio page, then activity, tax and position tab.
4. Chart, index comparison, question before editing.
5. Texts in both languages, CHANGELOG (`Unreleased`), screenshots, deploy, live check.

One pull request that closes #97. Frontend deploy only.

## Out of scope

PIN or biometric lock, hiding portfolio or stock names, hiding automatically after some time, masking notes.
