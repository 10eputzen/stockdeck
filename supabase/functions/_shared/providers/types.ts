// Schnittstelle zum Kursanbieter (#8). Die Edge Functions sprechen nur über `provider()` mit dem
// Anbieter; Cache, Datenbank und Bildvorschau bleiben in den _shared-Modulen und gelten für jeden.
// Neue Anbieter: siehe README.md in diesem Ordner.

/** Erlaubte Symbole: US-Ticker (AAPL, BRK.B), Börsenkürzel (SAP.DE), Kryptopaare (BTC-EUR). */
export const SYMBOL_RE = /^[A-Z0-9.\-:]{1,20}$/;

export const RANGES = ["1d", "5d", "1mo", "6mo", "ytd", "1y", "5y", "max"] as const;
export type Range = (typeof RANGES)[number];

export type Quote = {
  symbol: string;
  price: number;
  change: number;
  change_pct: number;
  prev_close: number;
  day_high: number;
  day_low: number;
  quote_time: string | null;
  fetched_at: string;
  ext_session: "pre" | "post" | null;
  ext_price: number | null;
  ext_change_pct: number | null;
  ext_time: string | null;
  currency: string;
};

export type SearchResult = { symbol: string; name: string };

/**
 * Name und Logo-Adresse (http/https); das Logo spiegelt stockdeck in den eigenen Speicher.
 * `shares_out`: ausstehende Aktien (absolute Zahl) für die Marktkarte, `null` wenn unbekannt.
 */
export type ProfileData = { name: string | null; logo_url: string | null; shares_out: number | null };

/** Kurs und Vortagesschluss für die Marktkarte; `time` ist der Zeitpunkt des Kurses (ISO). */
export type DayChange = { symbol: string; price: number; prev_close: number; time: string };

export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Chart = {
  symbol: string;
  range: Range;
  interval: string;
  /** Sekunden zur UTC-Zeit der Börse, damit die Achse Ortszeit zeigt. */
  gmtoffset: number;
  prev_close: number | null;
  /** Gibt es ältere Daten, die man nachladen kann? */
  more: boolean;
  bars: Bar[];
  /** Währung der Kurse (z. B. USD, EUR, GBP); Pence rechnet der Anbieter in Pfund um */
  currency?: string | null;
  /** Splits im Zeitraum (Unix-Sekunden, Faktor neu/alt); die Kurse sind darum schon bereinigt. */
  splits?: { t: number; factor: number }[];
};

/** Meldung, wie der Anbieter sie liefert; Dubletten, Platzhalterbilder und Längen bereinigt history.ts. */
export type RawNews = { datetime: number; headline: string; source: string; summary: string; url: string; image: string };

export type EarningsEvent = {
  symbol: string;
  next_date: string | null;
  hour: "bmo" | "amc" | "dmh" | null;
  quarter: number | null;
  fiscal_year: number | null;
  eps_estimate: number | null;
  revenue_estimate: number | null;
  /** Termin ist eine Schätzung oder Spanne: angezeigt als „voraussichtlich“, kein Push */
  estimated: boolean;
  fetched_at: string;
};

/** Angekündigte Dividendentermine (nur künftige, sonst null) und die letzte Zahlung je Aktie. */
export type DividendInfo = {
  ex_date: string | null;
  pay_date: string | null;
  last_amount: number | null;
  last_date: string | null;
  /** Kurswährung; Pence sind in Pfund umgerechnet */
  currency: string | null;
};

export type Metrics = {
  symbol: string;
  currency: string | null;
  /** in Millionen der Währung */
  market_cap: number | null;
  pe: number | null;
  ps: number | null;
  pb: number | null;
  eps: number | null;
  /** alle Prozentwerte als Prozent, also 1.5 = 1,5 % */
  dividend_yield: number | null;
  beta: number | null;
  week52_high: number | null;
  week52_low: number | null;
  gross_margin: number | null;
  operating_margin: number | null;
  net_margin: number | null;
  revenue_growth: number | null;
  eps_growth: number | null;
  roe: number | null;
  /** Datenquelle; bei `yahoo-range` zeigt die App den Hinweis, dass gerade nur die 52-Wochen-Spanne da ist */
  source: string;
};

export type Analysts = {
  strong_buy: number;
  buy: number;
  hold: number;
  sell: number;
  strong_sell: number;
  /** 1 = stark kaufen … 5 = stark verkaufen */
  score: number | null;
  label: "Stark kaufen" | "Kaufen" | "Halten" | "Verkaufen" | "Stark verkaufen" | null;
};
export type Target = { mean: number; high: number | null; low: number | null; count: number | null; currency: string | null };
export type Surprise = { quarter: string; actual: number | null; estimate: number | null; surprise_pct: number | null };
export type InsiderTx = { name: string; date: string; buy: boolean; shares: number; price: number | null };
export type Insiders = { months: number; buys: number; sells: number; buy_value: number; sell_value: number; recent: InsiderTx[] };
export type Short = { pct_float: number | null; days_to_cover: number | null; date: string | null };

/** Was der Anbieter zu den Signalen beiträgt; die Technik rechnet signals.ts aus dem Chart. */
export type SignalData = { analysts: Analysts | null; target: Target | null; earnings: Surprise[]; short: Short | null; insiders: Insiders | null };
export const NO_SIGNALS: SignalData = { analysts: null, target: null, earnings: [], short: null, insiders: null };

/** Treffer je ISIN in der Reihenfolge der Anfrage; `complete` false = Fehlschläge nicht merken (z. B. Limit erreicht). */
export type IsinResult = { found: ({ symbol: string; name: string | null } | null)[]; complete: boolean };

/**
 * Ein Kursanbieter. Alle Methoden holen frisch, ohne Cache. Was ein Anbieter nicht kann, liefert
 * er leer (`null`, `[]`, `NO_SIGNALS`), statt zu werfen; Fehler beim Abruf dürfen werfen.
 */
export interface MarketProvider {
  /** Name für das Secret MARKET_PROVIDER */
  id: string;
  /** Kurs eines Symbols; `null`, wenn unbekannt */
  quote(symbol: string): Promise<Quote | null>;
  /** Suche nach Name, Ticker oder ISIN, höchstens 12 Treffer */
  search(query: string): Promise<SearchResult[]>;
  /** Kerzen für einen Zeitraum; mit `before` (Unix-Sekunden) der Block davor */
  chart(symbol: string, range: Range, before?: number): Promise<Chart>;
  /** Meldungen der letzten `days` Tage */
  news(symbol: string, days: number): Promise<RawNews[]>;
  profile(symbol: string): Promise<ProfileData>;
  /** Nächster Quartalstermin; `null` ohne Termin */
  earnings(symbol: string): Promise<Omit<EarningsEvent, "symbol" | "fetched_at"> | null>;
  metrics(symbol: string): Promise<Metrics>;
  /** `null`, wenn der Anbieter keine Dividendendaten hat (oder der Wert keine haben kann) */
  dividends(symbol: string): Promise<DividendInfo | null>;
  signals(symbol: string): Promise<SignalData>;
  /** Bis zu 10 ISINs auf Kurssymbole abbilden */
  isins(isins: string[]): Promise<IsinResult>;
  /** Kurs und Vortagesschluss vieler US-Symbole auf einmal (Marktkarte); Anbieter ohne Daten liefern `[]` */
  dayChanges(symbols: string[]): Promise<DayChange[]>;
}
