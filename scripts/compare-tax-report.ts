// Abgleich des Steuerreports mit Werten eines externen Depot-Trackers.
//
//   node scripts/compare-tax-report.ts <transaktionen.json> <tracker.json> <jahr> [--all]
//
// transaktionen.json: stockdeck-Buchungen (Array oder { transactions: [...] }, z. B. Export des MCP-Werkzeugs list_transactions)
// tracker.json: { depots: { <Name>: { positionen: [{ isin, name, gainGross }] } } } (realisierte Gewinne vor Steuern)
//
// Gibt nur Abweichungen über 1 € aus (mit --all jede Position). Die Dateien bleiben lokal, nie ins Repository.
// Depots werden über die verkauften ISINs automatisch zugeordnet.

import { readFileSync } from "node:fs";
import { fxNeeds, rateLookup, realize } from "../supabase/functions/_shared/fifo.ts";
import type { Tx } from "../supabase/functions/_shared/positions.ts";

const [txFile, trackerFile, yearArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const showAll = process.argv.includes("--all");
if (!txFile || !trackerFile || !yearArg) {
  console.error("usage: node scripts/compare-tax-report.ts <transactions.json> <tracker.json> <year> [--all]");
  process.exit(1);
}
const year = Number(yearArg);
const raw = JSON.parse(readFileSync(txFile, "utf8"));
const txs: Tx[] = (Array.isArray(raw) ? raw : raw.transactions).map((t: Tx) => ({ ...t, quantity: Number(t.quantity), price: Number(t.price), fees: Number(t.fees), taxes: Number(t.taxes) }));
const tracker = JSON.parse(readFileSync(trackerFile, "utf8")) as {
  depots: Record<string, { positionen: { isin: string; name: string; gainGross: number }[] }>;
};

const need = fxNeeds(txs);
let series: Record<string, Record<string, number>> = {};
if (need.currencies.length) {
  const to = new Date().toISOString().slice(0, 10);
  const res = await fetch(`https://api.frankfurter.dev/v1/${need.from}..${to}?from=EUR&to=${need.currencies.join(",")}`);
  if (!res.ok) throw new Error(`frankfurter ${res.status}`);
  series = (await res.json()).rates;
}
const result = realize(txs, { rateAt: rateLookup(series), fallback: {} });
const sales = result.sales.filter((s) => s.sale_date.startsWith(String(year)));

// stockdeck-Depot → Tracker-Depot über gemeinsame ISINs der Verkäufe
const pfMap = new Map<string, string>();
for (const pf of new Set(sales.map((s) => s.portfolio_id))) {
  const isins = new Set(sales.filter((s) => s.portfolio_id === pf).map((s) => s.isin));
  let best = "";
  let hits = 0;
  for (const [name, d] of Object.entries(tracker.depots)) {
    const h = d.positionen.filter((p) => isins.has(p.isin)).length;
    if (h > hits) [best, hits] = [name, h];
  }
  pfMap.set(pf, best || `? ${pf.slice(0, 8)}`);
}

const ours = new Map<string, { name: string; gain: number; sales: number; flags: Set<string>; dates: string[] }>();
for (const s of sales) {
  const k = `${pfMap.get(s.portfolio_id)}|${s.isin ?? s.symbol}`;
  const o = ours.get(k) ?? { name: s.name ?? s.symbol, gain: 0, sales: 0, flags: new Set(), dates: [] };
  o.gain += s.gain_eur + s.gain_tax_free_eur;
  o.sales += 1;
  s.flags.forEach((f) => o.flags.add(f));
  o.dates.push(s.sale_date);
  ours.set(k, o);
}
const theirs = new Map<string, { name: string; gain: number }>();
for (const [depot, d] of Object.entries(tracker.depots))
  for (const p of d.positionen) theirs.set(`${depot}|${p.isin}`, { name: p.name, gain: p.gainGross });

const keys = [...new Set([...ours.keys(), ...theirs.keys()])].sort();
const fmt = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let sumOurs = 0;
let sumTheirs = 0;
let diffs = 0;
for (const k of keys) {
  const o = ours.get(k);
  const t = theirs.get(k);
  sumOurs += o?.gain ?? 0;
  sumTheirs += t?.gain ?? 0;
  const d = (o?.gain ?? 0) - (t?.gain ?? 0);
  if (Math.abs(d) <= 1 && !showAll) continue;
  if (Math.abs(d) > 1) diffs++;
  const [depot, id] = k.split("|");
  console.log(
    `${depot.padEnd(16)} ${id.padEnd(14)} ${(o?.name ?? t?.name ?? "").slice(0, 24).padEnd(24)} stockdeck ${fmt(o?.gain ?? 0).padStart(12)}  tracker ${fmt(t?.gain ?? 0).padStart(12)}  diff ${fmt(d).padStart(10)}` +
      (o ? `  sales ${o.sales} (${o.dates.join(", ")})` : "") +
      (o?.flags.size ? `  flags ${[...o.flags].join(",")}` : ""),
  );
}
console.log(`\n${diffs} positions differ by more than 1 €. Total stockdeck ${fmt(sumOurs)}, tracker ${fmt(sumTheirs)}, diff ${fmt(sumOurs - sumTheirs)}`);
