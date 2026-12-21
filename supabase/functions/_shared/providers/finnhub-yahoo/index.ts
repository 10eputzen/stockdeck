// Standard-Anbieter: Finnhub (US-Kurse, Suche, News, Termine, Kennzahlen, Insider) und Yahoo
// (Kurse anderer Börsen, Charts, Vor-/Nachbörse, Analysten). Beide nur für den privaten Gebrauch.
import type { MarketProvider } from "../types.ts";
import { chart } from "./chart.ts";
import { dividends } from "./dividends.ts";
import { earnings, metrics } from "./fundamentals.ts";
import { isins } from "./isins.ts";
import { news } from "./news.ts";
import { dayChanges, profile, quote, search } from "./quotes.ts";
import { signals } from "./signals.ts";

export const finnhubYahoo: MarketProvider = { id: "default", quote, search, chart, news, profile, earnings, metrics, dividends, signals, isins, dayChanges };
