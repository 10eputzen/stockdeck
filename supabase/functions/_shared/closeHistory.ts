// Schlusskurse vieler Werte in einem Aufruf (Depotverlauf, Index-Vergleich), je Wert in `symbol_history` gemerkt.
// Am nächsten Tag kommt nur das letzte Jahr neu dazu; ältere Kurse ändern sich nur durch Splits, dann lädt alles neu.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { mergeCloses, neededRanges, prependBars, type CloseSeries, type Split } from "./closeMerge.ts";
import { provider, SYMBOL_RE, type Chart, type Range } from "./providers/index.ts";

export const MAX_HISTORY_SYMBOLS = 40;
/** Je Wert bis zu vier Abrufe; nicht mehr Werte zugleich, damit der Kursanbieter nicht drosselt. */
const PARALLEL = 4;
/** Weicht ein alter Kurs so stark vom neu geladenen ab, wurde die Reihe rückwirkend umgerechnet. */
const MAX_DRIFT = 0.01;

type LoadChart = (symbol: string, range: Range, before?: number) => Promise<Chart>;
type Row = { symbol: string; first: string; day: string; data: CloseSeries };

/** Ein hängender Abruf darf den ganzen Block nicht aufhalten; er zählt als Lücke. */
const TIMEOUT_MS = 8000;
/** Direkt vom Anbieter statt aus dem Stunden-Cache: Alle Zeiträume einer Reihe müssen denselben Split-Stand haben. */
const fromProvider: LoadChart = (symbol, range, before) => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("chart timeout")), TIMEOUT_MS)));
  return Promise.race([provider().chart(symbol, range, before), late]).finally(() => clearTimeout(timer));
};

const isoDay = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
/** Beginn des Nachlade-Blocks vor dem Jahr Tagesdaten. */
const olderBefore = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000 - 360 * 86400;

function toSeries(sets: Chart[]): CloseSeries {
  const merged = mergeCloses(sets);
  // Splits aus allen Zeiträumen, gleicher Tag nur einmal
  const withSplits = sets.filter((s) => Array.isArray(s.splits));
  const sp = withSplits.length
    ? [...new Map(withSplits.flatMap((s) => s.splits!).map((x) => [isoDay(x.t), { date: isoDay(x.t), factor: x.factor }])).values()]
    : undefined;
  return { d: merged.map((c) => c.date), c: merged.map((c) => c.close), cur: sets.find((s) => s.currency)?.currency ?? null, sp };
}

/** Alles ab `from` laden; `null`, wenn der Anbieter gar nichts liefert. */
export async function loadFull(load: LoadChart, symbol: string, from: string, day: string): Promise<CloseSeries | null> {
  const ranges = neededRanges(from, day);
  // Reicht die Historie über ein Jahr zurück, zusätzlich zwei Jahre Tageskurse davor: sonst stammt der Ausgangspunkt
  // von „1J“ (der Tag vor dem Zeitraum) aus Wochenkerzen, also aus einem Schlusskurs Tage später.
  const none = () => null;
  const [older, ...sets] = await Promise.all([
    ranges.length > 1 ? load(symbol, "1y", olderBefore(day)).catch(none) : null,
    ...ranges.map((r) => load(symbol, r).catch(none)),
  ]);
  const partial = sets.includes(null) || (ranges.length > 1 && !older);
  if (sets[0] && older) sets[0] = prependBars(sets[0], older);
  const got = sets.filter((s): s is Chart => s !== null);
  if (!got.length) return null;
  const series = trim(toSeries(got), from);
  return partial ? { ...series, partial: true } : series;
}

/** Gemerkte Reihe um das letzte Jahr ergänzen; `null`, wenn sie nicht mehr zu den neuen Kursen passt (alles neu laden). */
export function extend(old: CloseSeries, year: Chart): CloseSeries | null {
  const fresh = toSeries([year]);
  if (!old.d.length || !fresh.d.length || old.d[old.d.length - 1] < fresh.d[0]) return null;
  if ((old.cur ?? null) !== (fresh.cur ?? null)) return null;
  const known = new Set((old.sp ?? []).map((s) => s.date));
  if ((fresh.sp ?? []).some((s) => !known.has(s.date))) return null;
  // Ein gemeinsamer Tag muss gleich geblieben sein. Der letzte zählt nicht: Er war beim Merken vielleicht noch offen
  const at = new Map(fresh.d.map((d, i) => [d, fresh.c[i]]));
  let shared = old.d.length - 2;
  while (shared >= 0 && !at.has(old.d[shared])) shared--;
  if (shared < 0 || Math.abs(at.get(old.d[shared])! / old.c[shared] - 1) > MAX_DRIFT) return null;
  const keep = old.d.findIndex((d) => d >= fresh.d[0]);
  const splits: Split[] | undefined = old.sp ?? fresh.sp;
  return { d: [...old.d.slice(0, keep), ...fresh.d], c: [...old.c.slice(0, keep), ...fresh.c], cur: fresh.cur, sp: splits };
}

/** Kurse vor `from` weglassen, bis auf den letzten davor (er gilt, bis der erste neue kommt). */
export function trim(s: CloseSeries, from: string): CloseSeries {
  let i = s.d.findIndex((d) => d > from);
  if (i < 0) i = s.d.length;
  const start = Math.max(0, i - 1);
  return start === 0 ? s : { ...s, d: s.d.slice(start), c: s.c.slice(start) };
}

/**
 * Kursreihen ab `from` je Symbol, höchstens MAX_HISTORY_SYMBOLS. Werte ohne Kurse beim Anbieter fehlen in der Antwort.
 * `admin` = Service-Role.
 */
export async function getCloseHistory(admin: SupabaseClient, input: unknown[], from: string, load: LoadChart = fromProvider): Promise<Record<string, CloseSeries>> {
  const symbols = [...new Set(input.map((s) => String(s).toUpperCase()))].filter((s) => SYMBOL_RE.test(s)).slice(0, MAX_HISTORY_SYMBOLS);
  const out: Record<string, CloseSeries> = {};
  if (!symbols.length) return out;
  const day = new Date().toISOString().slice(0, 10);
  // Ohne gemerkten Stand (auch bei Lesefehlern) kommt alles vom Anbieter
  const { data, error } = await admin.from("symbol_history").select("symbol, first, day, data").in("symbol", symbols);
  if (error) console.error("symbol_history read", error);
  const stored = new Map(((data ?? []) as Row[]).filter((r) => r.first <= from).map((r) => [r.symbol, r]));
  const rows: Row[] = [];
  const work = symbols.filter((s) => {
    const r = stored.get(s);
    if (r?.day !== day) return true;
    out[s] = trim(r.data, from);
    return false;
  });
  const one = async (symbol: string) => {
    const old = stored.get(symbol);
    if (old) {
      const year = await load(symbol, "1y").catch(() => null);
      // Anbieter gerade nicht erreichbar: letzten Stand zeigen, beim nächsten Aufruf erneut versuchen
      if (!year) {
        out[symbol] = { ...trim(old.data, from), partial: true };
        return;
      }
      const next = extend(old.data, year);
      if (next) {
        rows.push({ symbol, first: old.first, day, data: next });
        out[symbol] = trim(next, from);
        return;
      }
    }
    const first = old?.first ?? from;
    const full = await loadFull(load, symbol, first, day);
    if (!full) return;
    if (!full.partial) rows.push({ symbol, first, day, data: full });
    out[symbol] = trim(full, from);
  };
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, work.length) }, async () => {
      while (i < work.length) await one(work[i++]);
    }),
  );
  if (rows.length) {
    const { error } = await admin.from("symbol_history").upsert(rows);
    if (error) console.error("symbol_history write", error);
  }
  return out;
}
