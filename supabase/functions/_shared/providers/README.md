# Market data providers

All Edge Functions (`market`, `mcp`, `alerts`) get quotes, search, charts, news, profiles, earnings dates, key figures, signals and ISIN lookups through one interface, `MarketProvider` in [`types.ts`](types.ts). Caching, the database tables, logo mirroring and news previews live outside the provider and work the same for every provider.

The default provider `default` ([`finnhub-yahoo/`](finnhub-yahoo/)) uses Finnhub's free tier and Yahoo chart data. Both are for personal use only. If you run Stockdeck for other people, add a provider with a suitable license.

## Choosing a provider

Set the function secret `MARKET_PROVIDER` to the provider's `id` and redeploy the functions:

```bash
supabase secrets set MARKET_PROVIDER=myprovider
supabase functions deploy market alerts mcp
```

Without the secret, `default` is used. An unknown name makes every request fail with an error naming the available providers.

## Adding a provider

1. Create a folder next to `finnhub-yahoo/`, for example `myprovider/`, with an `index.ts` that exports an object implementing `MarketProvider`. Keep API keys in function secrets (`Deno.env.get(...)`), never in code.
2. Register it in [`index.ts`](index.ts): `PROVIDERS = { default: finnhubYahoo, myprovider }`.
3. Add its secrets to `supabase/functions/.env.example`.

Rules for the methods:

- Each call fetches fresh data; do not cache. The shared modules cache quotes for 60 s, profiles for 30 days, earnings for 24 h, signals for 12 h, charts and news for minutes.
- Return empty values for what the provider does not offer: `null` from `quote`, `earnings` and `profile` fields, `[]` from `search` and `news`, `NO_SIGNALS` from `signals`, `{ found: [null, …], complete: true }` from `isins`. Throw only on real fetch errors.
- `dividends(symbol)` returns only announced future ex and pay dates (never guessed) plus the last payment, or `null` if the provider has no dividend data.
- `search(query)` should also accept ISINs and, if the provider can, German WKNs.
- `dayChanges(symbols)` feeds the market map: price, previous close and quote time for many US symbols at once; return `[]` if the provider has none (the map then shows an empty state). `profile().shares_out` is the number of shares outstanding (absolute), `null` if unknown.
- Symbols follow `SYMBOL_RE`: US tickers as `AAPL` or `BRK.B`, other exchanges with a Yahoo-style suffix (`SAP.DE`, `VOD.L`), crypto as pair (`BTC-EUR`). Map them to the provider's own notation inside the provider.
- Prices are in the quote currency (`currency`), pence converted to pounds. `Metrics.source` `yahoo-range` shows a note in the app that only the 52-week range is available (and is cached briefly); `finnhub` means growth figures cover twelve months, any other value the latest quarter. `earnings` sets `estimated` for uncertain dates.
- `chart` must return bars in ascending time order without duplicate timestamps, and `more: false` when there is nothing older to load.

You can mix providers: import methods from `finnhub-yahoo/` and override only some of them.

The tests in [`providers.test.ts`](providers.test.ts) check that no code outside this folder talks to a data source directly.
