# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Hide amounts: an eye button on the portfolio page and in the position tab (also in the command palette) masks all sums and share counts, so you can show the app without showing how large your portfolio is. Percentages, weights, curves and prices stay. Saved per device; exports and the tax PDF keep the real numbers (#97).
- Display currency (euro or US dollar) per portfolio (portfolio menu), per watchlist group (while editing) and for the total value (Account → Prices). The stock page uses the currency of the place it was opened from and shows the trading price below. Needs the migration `20261222000000_group_currency.sql` and a redeploy of the `market` function (#92).
- Announced ex-dividend and payment dates on the stock page, and a list of upcoming dividend and earnings dates of held stocks on the portfolio page. Only dates the data source knows are shown, nothing is guessed. Needs the migration `20261221200000_dividends` (deploy it first) and the updated `market` function (#78).
- New alert "moved by x % within n trading days", per stock or for the whole watchlist. Needs the migration `20261221100000_move_alert` (deploy it first) and the updated `alerts` function (#77).
- Active price alerts appear as lines in the stock chart, and a price picked in the chart (bell button, or right-click on desktop) opens the alert dialog prefilled (#76).
- Portfolio history: optional comparison that puts the same money into an index fund (MSCI World, S&P 500, DAX, FTSE All-World) on the same days, and the largest drop in the chosen range (#75).
- Stocks outside the US show key figures and the next earnings date (from Yahoo); uncertain dates read "expected" and send no push. Needs the migration `20261221000000_event_estimated` (deploy it first) and the updated `market`, `mcp` and `alerts` functions (#74).
- The search finds German securities numbers (WKN), e.g. `703000`. Needs the updated `market` and `mcp` functions (#79).

### Changed

- The portfolio page is much faster. The history chart loads its prices in a few requests instead of several per stock, keeps them on the server and in the browser, and afterwards only fetches what is new (nothing for sold stocks). Its calculation no longer blocks the page, and values appear without waiting for logos. Needs the migration `20261223000000_symbol_history` and the updated `market` function (deploy both before the frontend).

### Fixed

- Sign out now only signs out the current device. Other devices and the MCP connector stay signed in.
- Without a valid sign-in the app no longer shows "No access": it goes to the sign-in screen, or keeps the cached list while the sign-in cannot be renewed (offline).
- Tax report on narrow phones: an opened sale no longer reaches past the screen; each booking is shown in two lines.
- Multi-day alerts for crypto wait until yesterday's closing price has arrived instead of comparing against the wrong day. Needs the updated `alerts` function (#77).
- London stocks: chart and portfolio history use pounds like the quotes. Before, prices came in pence, so the history valued these positions 100 times too high on every day except the last (#80). Redeploy the `market`, `mcp` and `alerts` functions before the frontend.

## [1.6.0] – 2026-12-20

### Added

- DKB connector (`npm run connect -- dkb`): reads your depot holdings over FinTS on your own computer and compares the quantity per ISIN with your stockdeck portfolio "DKB" (read-only, nothing is uploaded). Needs your own FinTS product registration number (see `connectors/README.md`).
- MCP tool `list_portfolio` returns the ISIN of each position. Needs the updated `mcp` function.
- Position charts remember the last chosen range (one setting for all positions) instead of always starting at 1 day.
- Cost method per portfolio: average cost (default, unchanged) or FIFO, switched in the portfolio menu. It drives cost basis, realized gain and holding period in positions, activity, the history chart and the MCP tools `list_portfolio` and `list_trades`. The tax report always uses FIFO. Needs the migration `20261213010000_portfolio_cost_method` (deploy it first).
- Market tab: a map of the largest US stocks grouped by sector. Tile size is market cap, colour is today's change, a click opens the detail page. Top 50 or top 100 (top 50 on phones). One shared snapshot refreshed at most every 5 minutes during the US session. Needs the migration `20261213000000_market_snapshot` and the updated `market` function (deploy the migration first). Custom providers can supply `dayChanges` and `shares_out` (see `supabase/functions/_shared/providers/README.md`).

### Fixed

- Portfolio history: the gain of the chosen range no longer counts a sale's realized result as profit. Selling a position at a loss showed up as a gain of the same size (and a sale at a profit as a loss); now a sale leaves the range's gain unchanged.
- Portfolio history: positions without any price data (for example delisted stocks) are left out on every day, as in the overview. Before, they counted at cost and dropped out only on the last day, so value and cost fell at the end of the chart.
- Portfolio history, 1 year range: the starting point used a weekly close from a few days later instead of the daily close, which could shift the range's result by several percent. Histories longer than a year now load two more years of daily prices.
- Portfolio history: transfers between portfolios or to an untracked depot count at market value, like a deposit or withdrawal. Before, a transfer out showed the position's unrealized gain as a loss (and a transfer in as a gain). The MCP tool `list_trades` now reports `cost_basis` for transfers out.
- Portfolio history: holdings in foreign currencies are valued at the ECB rate of each day, and purchases and sales at the rate of their booking day. Before, every day used today's rate, so a currency move over the range was left out of the result (with a stronger dollar, the 1 year loss looked about a fifth larger than it was). The dashed cost line still matches the overview.
- iOS home-screen app (iOS 26+): the blur over the status bar and the top of the page is gone. A solid bar at the top replaces it, only in the installed app on iOS.

## [1.5.0] – 2026-12-13

### Added

- Tax report: realized gains and losses per year, portfolio and asset class computed with FIFO lots, each leg at the ECB rate of its trade date; dividends, withheld taxes, flags for bookings that need checking; CSV export and a print layout for a PDF for the tax adviser; own asset class per symbol; MCP tool `tax_report`. Needs the migration `20261212170000_asset_classes` and the updated `market` and `mcp` functions.
- Tax report details: each sale lists the sale and its purchase lots with price per share, fees and amount; the PDF shows prices per share as well.

### Fixed

- Tax report: a reverse split with a new ISIN in the same portfolio keeps purchase date and cost; tiny rounding remainders from imports no longer count as missing purchases.

## [1.4.0] – 2026-12-10

### Added

- Activity view: all transactions with realized gain and holding period per sale, closed positions, yearly summary; MCP tool `list_trades`.
- Portfolios without open positions can be archived instead of deleted. Archived portfolios leave the positions view, their transactions stay in Activity, and they can be restored. Needs the migration `20261210000000_portfolio_archive`.

### Fixed

- Portfolios with more than 1000 transactions: the app, the MCP portfolio tools and the alert evaluation now read all transactions page by page. Before, everything beyond the first 1000 rows was silently ignored (#44).
- Chart: after reverse splits the chart shows the prices actually traded at the time instead of the split-adjusted ones (for example a few dollars instead of 200,000 $ in 2008). Very wide price ranges use a logarithmic scale, so the axis no longer shows negative prices. Colour and percentage change follow the displayed prices, and split days are marked in the chart (for example 1:30).

## [1.3.1] – 2026-12-09

### Added

- Pull to refresh on the watchlist and the portfolio (touch devices). Automatic quote updates stay as before.

### Changed

- Faster start: the watchlist loads with one request instead of about ten, shows the stored quotes right away (even older ones) and fetches fresh quotes a few seconds later. Logos, earnings dates and analyst signals come in one more request. The portfolio also shows stored quotes first. The app no longer waits for the login token to be renewed before showing the cached list. Redeploy the `market` function before the frontend.

### Fixed

- "Today" in the portfolio counts a position bought today only from its purchase price on, not the full move of the day. For a partial purchase, only the shares bought today are measured against the purchase price. Redeploy the `mcp` function.
- "Today" no longer shows a move over several days for US stocks whose previous close Finnhub reports out of date (seen after an IPO). The previous close is checked against Yahoo and corrected when they differ. Redeploy the `market` and `mcp` functions.
- After an update the app reloads once by itself when a part of the old version is no longer on the server, instead of failing to open a view.

- Phones and tablets: watchlist entries can be moved by long press and drag again, for example from "Ungrouped" into a group. Touches were taken by the mouse/pen handler and cancelled as soon as the finger moved.

- Portfolio "Today" now only counts moves of the current calendar day. Values that have not traded yet today (US stocks in the European morning, closed exchanges) count as 0 instead of repeating the previous session's move, so the total no longer jumps when the US market opens. With the pre/post-market setting, today's pre-market move counts. The MCP tool `list_portfolio` uses the same rule (day start in Europe/Berlin); redeploy the `mcp` function.

## [1.3.0] – 2026-12-01

### Added

- Earnings reminder (#3): an opt-in push on the trading day before a stock reports (Friday for Monday), for the whole watchlist (Account → Notifications) or per stock (alert dialog). Sent once per report and user, in the device language, with before/after market if known. Apply the new migration and redeploy the `alerts` function.

### Changed

- Swappable market data provider (#8): the Edge Functions now get all market data through one provider interface, chosen with the function secret `MARKET_PROVIDER` (default: Finnhub + Yahoo as before). How to add a licensed provider: `supabase/functions/_shared/providers/README.md`. Redeploy the `market`, `alerts` and `mcp` functions.

## [1.2.0] – 2026-12-01

### Added

- Pre- and after-market price as default (Account → Prices, off by default): outside US trading hours the watchlist, stock page and portfolio use the pre- or after-market price for price, value, gain/loss and totals, like brokers do, marked with the sunrise/moon icon. The stock page then shows the closing price below. Off, the closing price counts and the pre-/after-market price is shown in addition as before. The choice is saved per account.
- Crypto in dollars: search offers each coin as euro and dollar pair (`BTC-EUR`, `BTC-USD`). Exchange-style queries like `btc-usdt`, `BTCUSDT` or `eth/usd` list the dollar pair first (Yahoo has no stablecoin pairs, USDT/USDC track the dollar 1:1). The portfolio converts dollar crypto to euros like US stocks. Redeploy the `market` and `mcp` functions.
- Crypto (BTC, ETH, SOL …) in the watchlist and portfolio, free and without an extra key: search finds coins by name or ticker and adds them as euro pair (`BTC-EUR`, quotes and charts via Yahoo chart data), with coin name and logo from CoinGecko's public API and crypto news from Finnhub. Small prices and fractional quantities show enough decimals (0.00001234 €, 0.0123 BTC). Outside stock market hours the watchlist keeps updating crypto every minute. Trade Republic's crypto pseudo-ISINs (`XF000BTC0017`) resolve to the euro pair, TradingView crypto pairs (`BINANCE:BTCUSDT`) are imported, and the MCP tools accept crypto symbols. Redeploy the `market` and `mcp` functions.
- Local bank connectors (#10): `npm run connect -- tr --upload` reads your own Trade Republic transactions via pytr on your computer and uploads them into your instance; later runs fetch only what is new since the last import (`--full` for everything); without `--upload` it writes a file the CSV import recognizes. Only date, type, ISIN, quantity, amount, currency, fees and taxes are kept. Personal use only, see `connectors/README.md`.
- Export portfolio transactions as CSV (#4): "Export" on the portfolio page saves all transactions, the depot menu (⋮) saves one depot. The file uses the simple import format and re-imports 1:1, including FX rate and note; a re-import into the same account recognizes the transactions as duplicates.
- Watchlist import (#6): besides TradingView exports, the import now takes a pasted ticker list (separated by commas, spaces, semicolons or new lines) or a CSV with a Symbol/Ticker column (optional Group column). The preview shows company names, flags unknown symbols and skips them, and symbols without a group can go to a chosen group.

- Portfolio history chart (#5): the portfolio page shows the value of the open positions and the invested capital over time (1M / 6M / 1Y / Max), with the gain in the chosen period (change in value minus newly invested money). It is computed in the browser from your transactions and historical closes (split-adjusted, valued in EUR at today's ECB rates), ends at the live portfolio value, and loads the closes once per day. The `market` function now also returns split events and the quote currency with chart data, so positions sold before a later split are valued correctly (redeploy the function).

- Portfolio analysis below the positions: a donut chart shows how the portfolio value splits across holdings, depots or currencies (click a holding to open it), and a dividend panel shows net dividends received in the last 12 months, this year and per year.

- Manage the sign-up allowlist in the app (#2): admins see an "Access" section on the Account page to grant access by email, make someone an admin or remove the role, and revoke access. Revoking locks the app but keeps the account and its data. The database enforces it through admin-only functions (the table itself stays unreadable); an admin cannot revoke or demote themselves, so there is always one admin left. Needs the new migration.
- Database tests: `npm test` runs all migrations in PGlite and checks the allowlist permissions.

- Command palette: Ctrl+K / Cmd+K (or `/`) opens a quick switcher on desktop. Type to jump to a stock in your watchlist, find new stocks and open them (Shift+Enter adds them to the watchlist), go to Watchlist/Portfolio/Account, create a group, import, or switch light/dark. Fully keyboard-driven; a "Search & commands" button in the tab bar opens it too.

- Notes per stock: a "Notes" tab on the detail page for your thesis, reasons to buy and what to watch. Saves while you type, private per user (new table `stock_notes` with Row Level Security). The MCP server gets `get_notes` and `set_note` (replace or append with date), so an assistant can keep your notes up to date. Needs the new migration and a redeploy of the `mcp` function.

- Heatmap view for the watchlist: "Tiles" next to the columns menu (grid icon on phones) shows every stock as a tile colored by today's move (full color from ±3 %), per group and shared list, with a market breadth line (rising / falling, average move). Click a tile to open the stock. The choice is remembered per device. On phones the Edit button becomes a pencil icon so the title has room.

### Changed

- Segmented controls size to their number of buttons (the Today/Total switch no longer has an empty third slot).
- Tests for the Edge Functions (#7): alert rule evaluation (price above/below, daily move, take-profit/stop, dedupe keys) and the MCP checks (key extraction, OAuth vs. API key, origin, protocol version, rate limit, user scoping of every query) now run with `npm test`, so CI covers them on every pull request. The pure logic moved into `alerts/evaluate.ts` and `mcp/guard.ts`; behaviour is unchanged.

### Fixed

- Alerts (#16): accounts whose access was revoked get no more alert pushes; the alert run only evaluates rules of users still on the access list. Redeploy the `alerts` function.
- Trade Republic connector (#23): IPO allotments arrive as buys once pytr 0.4.11 or newer is installed; the connector README says how to install it before the release.

## [1.1.0] – 2026-11-14

### Added

- API keys for the MCP server can be created and revoked on the Account page (#1). The key is generated in the browser and shown once; only its hash is stored. The page also shows the MCP address with a copy button.
- `npm run setup`: one command sets up a new instance on a hosted Supabase project (migrations, secrets, functions, auth, first admin, frontend `.env`). The README quickstart shrinks to four steps.
- `npm run setup -- --self-hosted <folder>`: the same setup for the official self-hosted Supabase stack (Docker), tested against the official stack.
- Navigation animations: a glowing line glides to the active tab (bottom bar on phones, underline on desktop) and pages slide in from the direction of the tab. Respects reduced motion.

### Changed

- Faster, leaner quote updates: the watchlist refreshes quotes every 30 s while markets are open (US pre-market to after-hours, European session included) and every 15 min otherwise, and pauses while the tab is hidden. Polled quotes are served from the server cache immediately and refreshed in the background.
- Quotes for known symbols load in parallel with the watchlist instead of after it, which shortens startup.
- The browser remembers the CORS preflight of the market function for 2 h instead of repeating it before almost every call.
- Switching back to the portfolio within 30 s shows the cached state instead of reloading transactions, quotes and logos.

### Fixed

- A toast no longer disappears when switching between Watchlist, Portfolio and Account.
- Company logos are copied once into a public Supabase Storage bucket and served from there with a 30-day cache. Finnhub's logo server sends no cache headers and sometimes fails, which left errors in the browser console.

### Security

- Build tooling: `glob` (via `workbox-build`) pinned to a patched version through an npm override; fixes the `glob` and `minimatch` advisories.
- MCP server: accepts only tokens issued by the OAuth server (not app session tokens), runs OAuth calls with the user's own rights (RLS), limits tool calls to 60 per minute per user, rejects foreign browser origins, unsupported protocol versions and batch requests, and logs one line per tool call. Protocol version 2025-11-25 added.

## [1.0.0] – 2026-11-13

First public version.

### Added

- Watchlist with groups, drag & drop, configurable and resizable columns, pre-/post-market quotes and company logos.
- Detail view per stock: chart, key metrics, news, analyst consensus, price target, insider trades, earnings history, short interest and technicals.
- Portfolios with transactions, CSV import (Parqet export or a simple format) and valuation in EUR.
- Web push alerts: price above/below, daily move, take-profit and stop rules.
- Shared watchlists: invite by email, members edit together, owner manages access.
- MCP server with 13 tools, OAuth 2.1 (dynamic client registration) and API keys.
- English and German UI (i18next), push notifications in each device's language.
- Invite-only sign-up via an auth hook and allowlist.
- CI for pull requests: lint, type check, tests.
