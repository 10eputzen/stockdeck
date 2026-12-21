# Plan: search by German WKN

Status: ready to implement. Issue: #79.

## Goal

The search finds names, tickers and ISINs. A WKN such as `703000` (Rheinmetall) finds nothing, although German banks and news sites use it everywhere.

## Source

OpenFIGI, which stockdeck already uses to resolve ISINs, accepts WKNs as `ID_WERTPAPIER`. Checked without an API key:

| WKN | Result |
| --- | --- |
| `703000` | Rheinmetall: `RHM` in Germany, over-the-counter ticker in the US |
| `865985` | Apple: `AAPL` in the US, `APC` in Germany |
| `A0RPWH` | iShares Core MSCI World: `EUNL` in Germany |
| `999999` | "No identifier found." |

## Decisions

| Topic | Decision |
| --- | --- |
| When | The query has exactly 6 letters or digits and at least one digit, ignoring spaces and case. Queries without a digit are treated as names or tickers only. |
| Normal search | Runs in parallel as today, so a six-character ticker with a digit is still found. WKN hits come first. |
| Several listings | Return both: the US listing if there is a real one (not over the counter), and the German one. The user picks, as with every other search. |
| Static list of WKNs | No. It would need care and never be complete. |

## Implementation

- `yahoo.ts`: `figiBatch(ids, idType = "ID_ISIN")`. Split the choice of listings out of `resolveIsin()` into a pure `figiListings(data)` that returns the US ticker (same rule for over-the-counter listings) and the German candidates in the existing order. `resolveIsin()` uses it and behaves as before.
- `quotes.ts`, `search()`: for a WKN, resolve in parallel with the other sources. German candidates are checked with `yahooQuote()` in order until one has a price, as for ISINs. The result name gets the suffix "· WKN 703000" so the match is clear.
- **Limit:** 25 requests per minute without a key. The app waits 300 ms after typing, and only six-character queries count. Found WKNs are kept in memory for 24 hours, "not found" for 1 hour, a reached limit not at all.
- **Failure:** if OpenFIGI fails or the limit is reached, the normal results are returned.
- The MCP tool `search_stock` uses the same function; only its description changes.
- Search placeholder: "Name, ticker, ISIN or WKN" / "Name, Ticker, ISIN oder WKN". Check that it fits at 390 px.
- README of the providers: the search should accept WKNs if the provider can.

No database change.

## Tests

- Detection: `703000`, `a0rpwh`, ` 865 985 ` yes; `GOOGLE`, `SAP.DE`, `BTC-EUR`, an ISIN, 5 and 7 characters no.
- `figiListings()` with trimmed responses for the four rows above; the ISIN tests stay unchanged.
- `search()`: WKN hits first, no duplicates with the normal results, OpenFIGI error and limit return the normal results.
- Live: the four WKNs above in the app and through the MCP tool.

## Out of scope

WKNs in the CSV and watchlist import, showing the WKN on the stock page.
