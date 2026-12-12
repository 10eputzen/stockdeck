# Plan: market map

Status: approved, ready to implement. Issue: #56.

## Goal

The watchlist heatmap (`src/watchlist/Heatmap.tsx`) shows the user's own stocks as equal tiles. Users also want a quick look at the whole market: how did the big US stocks do today, which sectors are up, which are down.

Add a **market map**: a treemap of the largest US stocks (NYSE and Nasdaq), grouped by sector. Tile area = market cap, tile colour = today's change. Clicking a tile opens the existing detail page.

## Decisions

| Topic | Decision |
| --- | --- |
| Place in the app | New top-level route `markt` with tab "Market" / "Markt" between Watchlist and Portfolio (desktop tabs and mobile nav). |
| Stocks | Top 50 (default) or top 100, switchable, ranked by current market cap from a fixed candidate list (see below). |
| Grouping | 11 GICS sectors, sector order and size by summed market cap. |
| Colour | Same scale as the watchlist heatmap: `heatLevel()` from `src/watchlist/heat.ts` (full colour at ±3 %), `--up` / `--down` mixed into `--surface`. |
| Layout | Own squarified treemap, a pure function in `src/market/treemap.ts`. No new dependency. |
| Logos | Shown on tiles at least 72 × 56 px, using the logos stockdeck already mirrors. Otherwise ticker only. |
| Data cost | One shared snapshot for all users, refreshed at most every 5 minutes during US trading hours, from Yahoo chart data (no Finnhub quota for prices). |
| Database | One new table `market_snapshot`, one new column `symbol_profiles.shares_out`. |
| MCP | Out of scope (possible follow-up: read-only tool `get_market_map`). |
| Other markets (DAX, Europe), custom lists, ETFs | Out of scope. |

## Data

### Candidate list (`supabase/functions/_shared/marketMap/universe.ts`)

There is no free source for "the 100 largest US stocks" (Finnhub's index constituents are a paid endpoint). Keep a static list of about 140 US large caps with their GICS sector:

```ts
export type Sector = "tech" | "communication" | "consumer_disc" | "consumer_staples" | "health" | "financials" | "industrials" | "energy" | "materials" | "utilities" | "real_estate";
export const UNIVERSE: { symbol: string; sector: Sector }[] = [{ symbol: "AAPL", sector: "tech" }, /* … */];
```

- 140 candidates leave enough room for the top 100 to shift over months. Ranking is done live (shares × price), so the list only needs a review now and then (a comment in the file says so).
- Only US listings (no ADRs of foreign companies, no second share classes: `GOOGL` yes, `GOOG` no; `BRK.B` yes).
- Sector labels are app strings in `src/locales/*.json` under `market.sector.*`, keyed by the ids above.

### Market cap

`market cap = shares outstanding × price`.

- Shares outstanding come from Finnhub `/stock/profile2` (`shareOutstanding`, in millions). stockdeck already calls this endpoint for names and logos and caches the result for 30 days in `symbol_profiles`. Add `shares_out numeric` to that table and `shares_out: number | null` to `ProfileData` (`_shared/providers/types.ts`); the default provider fills it, other providers may return `null`.
- First fill: the candidates without a cached profile are fetched in blocks of at most 40 per refresh, so a cold start never exceeds Finnhub's free limit of 60 calls per minute. Until all profiles exist, the map shows the candidates that have one.
- Candidates without `shares_out` are skipped.

### Price and today's change

Per-symbol Finnhub quotes (the watchlist path) would need about 140 calls per refresh and break the free limit. Instead:

- New provider method `dayChanges(symbols: string[]): Promise<{ symbol: string; price: number; prev_close: number; time: string }[]>`.
- Default provider: Yahoo chart data (the same request `extendedHours()` in `finnhub-yahoo/quotes.ts` already makes), run in parallel blocks of 20 symbols. Reason for the block size: Yahoo throttles bursts; note it as a comment at the call.
- Change = price ÷ previous close − 1. Before the US open this is the last session's change; the map then says "Close of <date>".
- Providers without the method return `[]`; the map then shows an empty state.

### Snapshot (`market_snapshot`)

```sql
create table market_snapshot (
  id text primary key,            -- 'us'
  data jsonb not null,            -- see MarketMap below
  fetched_at timestamptz not null default now()
);
alter table market_snapshot enable row level security;
create policy "read for signed-in users" on market_snapshot for select to authenticated using (true);
-- writes only with the service role (market function)
```

Plus `alter table symbol_profiles add column shares_out numeric;` in the same migration.

```ts
type MarketMap = {
  as_of: string;                  // newest quote time
  session: "open" | "closed";
  items: { symbol: string; name: string | null; sector: Sector; cap: number; price: number; change_pct: number; logo: string | null }[];
};
```

`items` holds every candidate with data (up to ~140), sorted by `cap` descending. The client takes the first 50 or 100.

### `market` function: action `market_map`

1. Read `market_snapshot` row `us`.
2. Fresh enough → return it. Fresh means: younger than 5 minutes during US trading hours (reuse `src/lib/marketHours` logic, moved or mirrored to `_shared`), otherwise younger than the last session close.
3. Otherwise rebuild: profiles (cached, at most 40 new), `dayChanges` for all candidates with `shares_out`, compute, upsert the row, return it. Stale-while-revalidate like the quote cache: if a rebuild fails, return the old row with its `as_of`.
4. Two users at the same moment may rebuild twice; acceptable (no lock).

Cost per day: about 80 refreshes during US hours × 7 Yahoo blocks, zero Finnhub calls after the first fill. Finnhub and Yahoo data are for personal use only (see `_shared/providers/README.md`); the feature goes through the provider interface, so self-hosters with another provider can supply `dayChanges` and `shares_out`.

## UI

Follows the "Terminal" design in `src/styles/theme.css` (monospace, dense, square corners, amber accent). Styles in a new `src/styles/market.css`, imported in `main.tsx` like the others.

```
MARKT                                       [Top 50 | Top 100]   ⟳
▲ 31  ▼ 19 · Ø +0,42 %          Stand 15:42 (New York 09:42)
┌ INFORMATION TECHNOLOGY ───────────────┬ COMMUNICATION ─────┬ …
│ ┌────────────┐┌───────┐┌─────┐        │ ┌─────────┐┌────┐  │
│ │ [logo] AAPL││ NVDA  ││AVGO │        │ │ GOOGL   ││META│  │
│ │ −0,68 %    ││−0,17 %││+1,4%│        │ │ +0,67 % ││    │  │
│ └────────────┘└───────┘└─────┘        │ └─────────┘└────┘  │
```

- Header line: page title, segmented control Top 50 / Top 100 (existing `.seg` style), refresh button like the watchlist.
- Breadth line: reuse `breadth()` from `heat.ts` and the `.heat-breadth` markup, plus the time of the snapshot in local time.
- Sector block: thin uppercase label (`.heat-title` style) on top of its area, 1 px gap in `--bg` between tiles, 3 px between sectors.
- Tile text, depending on tile size: ticker + change (≥ 48 × 32 px), + logo and price (≥ 72 × 56 px), nothing below that. Font size scales in three steps, never below 10 px.
- Tile is a `<button>`; `title` and `aria-label` hold name, ticker, change, price and market cap. Keyboard: Tab through tiles in size order.
- Click opens the detail page of the symbol (works for symbols that are not in the watchlist; verify, and add the existing "add to watchlist" button there if missing).
- Light and dark theme through the existing variables only; no new colours.

### Size and responsiveness

- The map fills the content width; height = width × 0.55 on desktop, capped to the visible viewport so there is no page scrollbar on 1080p.
- Below 768 px: height = width × 1.3 (portrait), Top 50 fixed (the toggle is hidden), sector labels only for sectors wider than 80 px.
- The layout is recomputed on resize through a `ResizeObserver` (debounced with `requestAnimationFrame`). Tiles must not jump when data refreshes: keep the order stable (sorted by cap, rebuilt only when the snapshot changes) and animate colour only, not position.
- Loading: a `Skeleton` block with the final height, so nothing shifts when data arrives.
- Empty state (no provider data): one muted line "Market data is not available for this data provider."

### Treemap function (`src/market/treemap.ts`)

```ts
export type Rect = { x: number; y: number; w: number; h: number };
export function squarify<T>(items: T[], value: (t: T) => number, box: Rect): (T & Rect)[];
```

Standard squarified algorithm (Bruls, Huizing, van Wijk). Used twice: sectors in the full box, then stocks inside each sector box (minus the label height). Pure, no DOM, unit-tested.

## Files

| File | Change |
| --- | --- |
| `supabase/migrations/<timestamp>_market_snapshot.sql` | table, RLS, `shares_out` column |
| `supabase/functions/_shared/marketMap/universe.ts` | candidate list with sectors |
| `supabase/functions/_shared/marketMap/build.ts` | build `MarketMap` from profiles and day changes (pure part testable under Node) |
| `supabase/functions/_shared/providers/types.ts`, `finnhub-yahoo/*` | `shares_out`, `dayChanges` |
| `supabase/functions/_shared/finnhub.ts` | store `shares_out` in `symbol_profiles` |
| `supabase/functions/market/index.ts` | action `market_map` |
| `src/market/MarketPage.tsx`, `MarketMap.tsx`, `treemap.ts`, `useMarketMap.ts` | page, map, layout, data hook (poll every 5 min while visible and US market open) |
| `src/App.tsx`, `src/watchlist/Nav.tsx` | route and tab `markt` |
| `src/styles/market.css` | styles |
| `src/locales/de.json`, `en.json` | `market.*` incl. 11 sector names |
| `CHANGELOG.md` | line under Unreleased |

Each file stays under 500 lines.

## Tests

- `treemap.test.ts`: areas proportional to values (±1 px), no overlaps, everything inside the box, aspect ratios better than slice-and-dice, empty and single-item input.
- `build.test.ts`: cap = shares × price, ranking, skipping of candidates without shares or price, change from previous close.
- Provider test: `dayChanges` exists on the default provider; `providers.test.ts` keeps checking that only the provider folder talks to data sources.
- Universe test: no duplicates, every symbol matches `SYMBOL_RE`, every sector id has a label in all locale files (extend `locales.test.ts`).
- PGlite DB test: signed-in user can read `market_snapshot`, cannot write it.
- UI check with the Playwright mock (fake Supabase as in earlier features): page renders, no console warnings, no layout shift on refresh, no page scrollbar at 1920 × 1080 and 390 × 844, screenshots in light and dark.

## Out of scope

- Other indices or countries, ETFs, crypto.
- Choosing the colour metric (week, month, year) or size metric.
- Zooming into a sector.
- MCP tool.
