// MCP-Werkzeug list_trades: realisierte Gewinne je Verkauf. Reine Rechnung ohne Datenbankzugriff,
// damit sie sich testen lässt; dieselbe Rechenfunktion (`activity`) nutzt die App.
import { activity, eventAmount, summarize, type CostMethods, type FxRates, type Tx } from "../_shared/positions.ts";

export const LIST_TRADES_TOOL = {
  name: "list_trades",
  description:
    "Verkäufe mit realisiertem Gewinn/Verlust in EUR (Durchschnittskosten wie in der App), Haltedauer in Tagen und geschlossene Positionen, neueste zuerst. type=sell (Standard) liefert nur Verkäufe, all alle Buchungen. totals gelten für alle Buchungen des Filters (Depot, Ticker, Jahr), unabhängig von type: realized = gains + losses (nur Verkäufe), dividends, fees. Umbuchungen zwischen Depots (ended_by transfer_out) sind keine Trades.",
  inputSchema: {
    type: "object",
    properties: {
      portfolio: { type: "string", description: "Depot-Name oder -ID; leer = alle Depots" },
      symbol: { type: "string", description: "Ticker, z. B. AAPL oder SAP.DE" },
      year: { type: "integer", minimum: 1990, maximum: 2100, description: "Kalenderjahr der Buchung (bei closed: des Abschlusses)" },
      type: { type: "string", enum: ["sell", "all"], description: "sell (Standard) oder all" },
      limit: { type: "integer", minimum: 1, maximum: 1000, description: "Anzahl Buchungen, Standard 100" },
    },
    additionalProperties: false,
  },
  annotations: { title: "Trades", readOnlyHint: true },
};

const round = (n: number | null, d = 2) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

export type TradeArgs = { year?: number; type?: "sell" | "all"; limit?: number };

export function buildTrades(txs: Tx[], portfolioNames: Map<string, string>, fx: FxRates, args: TradeArgs, methods?: CostMethods) {
  const limit = Math.min(1000, Math.max(1, Math.floor(args.limit ?? 100)));
  const year = args.year ? String(args.year) : null;
  const { events, closed } = activity(txs, fx, methods);
  const inYear = events.filter((e) => !year || e.tx.date.startsWith(year));
  const totals = summarize(inYear, fx);
  const shown = args.type === "all" ? inYear : inYear.filter((e) => e.tx.type === "sell");
  return {
    currency: "EUR",
    count: Math.min(limit, shown.length),
    total_matching: shown.length,
    events: shown.slice(0, limit).map((e) => ({
      date: e.tx.date,
      symbol: e.tx.symbol,
      name: e.tx.name ?? null,
      portfolio: portfolioNames.get(e.tx.portfolio_id) ?? null,
      type: e.tx.type,
      quantity: e.tx.quantity,
      price: e.tx.price,
      currency: e.tx.currency,
      amount: round(eventAmount(e, fx)),
      realized: round(e.realized),
      realized_pct: round(e.realized_pct == null ? null : e.realized_pct * 100),
      cost_basis: round(e.cost_basis),
      held_days: e.held_days,
      closes: e.closes,
      quantity_after: e.quantity_after,
    })),
    closed: closed
      .filter((c) => !year || c.closed.startsWith(year))
      .map((c) => ({
        symbol: c.symbol,
        name: c.name,
        portfolio: portfolioNames.get(c.portfolio_id) ?? null,
        opened: c.opened,
        closed: c.closed,
        realized: round(c.realized),
        dividends: round(c.dividends),
        ended_by: c.ended_by,
      })),
    totals: {
      realized: round(totals.net),
      gains: round(totals.gains),
      losses: round(totals.losses),
      dividends: round(totals.dividends),
      fees: round(totals.fees),
      sales: totals.sales,
    },
  };
}
