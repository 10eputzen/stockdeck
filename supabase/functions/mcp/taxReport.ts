// MCP-Werkzeug tax_report: realisierte Gewinne nach FIFO je Jahr, Depot und Anlageklasse.
// Reine Rechnung ohne Datenbankzugriff; dieselbe Rechenfunktion (`realize`) nutzt die App.
import { rateLookup, realize, taxYears, type AssetClass } from "../_shared/fifo.ts";
import type { FxRates, Tx } from "../_shared/positions.ts";

export const TAX_REPORT_TOOL = {
  name: "tax_report",
  description:
    "Steuerreport: realisierte Gewinne und Verluste eines Kalenderjahres nach FIFO je Depot (wie es das deutsche Steuerrecht verlangt), getrennt nach Anlageklasse (stock, fund, derivative, crypto, other), mit Dividenden, einbehaltenen Steuern und Gebühren. Jede Seite eines Geschäfts zum EZB-Kurs ihres Handelstags. Einbehaltene Steuern sind nicht vom Gewinn abgezogen. flags markieren Verkäufe, die geprüft werden sollten (missing_buys, missing_fx, transfer_cost, unclassified). Keine Steuerberatung.",
  inputSchema: {
    type: "object",
    properties: {
      year: { type: "integer", minimum: 1990, maximum: 2100, description: "Kalenderjahr (Verkaufsdatum)" },
      portfolio: { type: "string", description: "Depot-Name oder -ID; leer = alle Depots" },
      detail: { type: "string", enum: ["summary", "sales"], description: "summary (Standard) oder sales: zusätzlich jeder Verkauf und jede Dividende" },
    },
    required: ["year"],
    additionalProperties: false,
  },
  annotations: { title: "Steuerreport", readOnlyHint: true },
};

const round = (n: number | null) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

export type TaxArgs = { year: number; portfolioId?: string; detail?: "summary" | "sales" };

export function buildTaxReport(
  txs: Tx[],
  portfolioNames: Map<string, string>,
  series: Record<string, Record<string, number>>,
  fallback: FxRates,
  classes: Record<string, AssetClass>,
  args: TaxArgs,
) {
  // FIFO braucht die ganze Historie des Depots; gefiltert wird erst danach
  const r = realize(txs, { rateAt: rateLookup(series), fallback, classes });
  const pf = (id: string) => !args.portfolioId || id === args.portfolioId;
  const y = String(args.year);
  const years = taxYears(r, args.year).filter((s) => pf(s.portfolio_id));
  const rnd = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" && k !== "sales" && k !== "count" ? round(v) : v]));
  const sales = r.sales.filter((s) => pf(s.portfolio_id) && s.sale_date.startsWith(y));
  const dividends = r.dividends.filter((d) => pf(d.portfolio_id) && d.date.startsWith(y));
  return {
    currency: "EUR",
    method: "FIFO",
    year: args.year,
    portfolios: years.map((s) => ({
      portfolio: portfolioNames.get(s.portfolio_id) ?? null,
      classes: Object.fromEntries(Object.entries(s.classes).map(([k, c]) => [k, rnd(c!)])),
      dividends: rnd(s.dividends),
      fees: round(s.fees),
      taxes_withheld: round(s.taxes_withheld),
      flagged: s.flagged,
    })),
    flags: [...new Set([...sales.flatMap((s) => s.flags), ...dividends.flatMap((d) => d.flags)])],
    ...(args.detail === "sales"
      ? {
          sales: sales.map((s) => ({
            date: s.sale_date,
            portfolio: portfolioNames.get(s.portfolio_id) ?? null,
            symbol: s.symbol,
            isin: s.isin,
            name: s.name,
            asset_class: s.asset_class,
            quantity: s.quantity,
            proceeds: round(s.proceeds_eur),
            cost: round(s.cost_eur),
            gain: round(s.gain_eur),
            gain_tax_free: round(s.gain_tax_free_eur),
            taxes_withheld: round(s.taxes_withheld_eur),
            held_days: [s.held_days_min, s.held_days_max],
            flags: s.flags,
          })),
          dividends: dividends.map((d) => ({
            date: d.date,
            portfolio: portfolioNames.get(d.portfolio_id) ?? null,
            symbol: d.symbol,
            isin: d.isin,
            name: d.name,
            gross: round(d.gross_eur),
            taxes: round(d.taxes_eur),
            net: round(d.net_eur),
          })),
        }
      : {}),
  };
}
