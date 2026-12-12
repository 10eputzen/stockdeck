// Kurse (60-s-Cache in `quotes`), Firmenprofile (30 Tage in `symbol_profiles`) und Symbolsuche
// für alle Edge Functions. Woher die Daten kommen, entscheidet der Kursanbieter (providers/).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { provider, SYMBOL_RE, type Quote } from "./providers/index.ts";

export { SYMBOL_RE };
export type { Quote, SearchResult } from "./providers/index.ts";

const CACHE_SECONDS = 60;
export const MAX_SYMBOLS = 50;

export type Profile = { symbol: string; name: string | null; logo_url: string | null; shares_out?: number | null; fetched_at: string };

const PROFILE_DAYS = 30;

export const searchSymbols = (query: string) => provider().search(query);

/** Firmenprofile (Logo, Name) mit 30-Tage-Cache in `symbol_profiles`; `admin` = Service-Role. */
export const getProfiles = (admin: SupabaseClient, input: unknown[]) => inChunks(input, (part) => profilesChunk(admin, part));

async function profilesChunk(admin: SupabaseClient, symbols: string[]): Promise<Profile[]> {
  if (symbols.length === 0) return [];

  const { data: cached } = await admin.from("symbol_profiles").select("*").in("symbol", symbols);
  const result = new Map<string, Profile>(
    (cached ?? [])
      .filter((p) => Date.now() - new Date(p.fetched_at).getTime() < PROFILE_DAYS * 86400_000)
      .map((p) => [p.symbol, p]),
  );
  const missing = symbols.filter((s) => !result.has(s));
  const fetched = await Promise.all(
    missing.map(async (symbol): Promise<Profile | null> => {
      try {
        return { symbol, ...(await provider().profile(symbol)), fetched_at: new Date().toISOString() };
      } catch (e) {
        console.error("profile", symbol, e);
        return null;
      }
    }),
  );
  // Fremde Logo-Adressen (neu oder noch aus der Zeit vor der Kopie) einmal in den eigenen Speicher übernehmen
  const candidates = [...fetched.filter((p): p is Profile => p !== null), ...result.values()];
  const rows: Profile[] = [];
  await Promise.all(
    candidates.map(async (p) => {
      const isNew = !result.has(p.symbol);
      if (p.logo_url && /^https?:/.test(p.logo_url)) {
        const own = await mirrorLogo(admin, p.symbol, p.logo_url);
        // Vorübergehender Fehler: kein Logo ausliefern, beim nächsten Aufruf erneut versuchen
        if (own === undefined) {
          result.set(p.symbol, { ...p, logo_url: null });
          return;
        }
        p = { ...p, logo_url: own };
        rows.push(p);
      } else if (isNew) rows.push(p);
      result.set(p.symbol, p);
    }),
  );
  if (rows.length) await admin.from("symbol_profiles").upsert(rows);
  return symbols.map((s) => result.get(s)).filter((p): p is Profile => Boolean(p));
}

const LOGO_BUCKET = "logos";
const LOGO_TYPES = /^image\/(png|jpeg|svg\+xml|webp)$/;

/**
 * Logo laden und im öffentlichen Bucket ablegen (bis zu drei Versuche, Finnhubs Server wackelt).
 * Liefert den Pfad relativ zur Supabase-URL, damit er auch hinter einem Proxy (Self-Hosting) stimmt;
 * `null`, wenn es dauerhaft kein Logo gibt, `undefined` bei vorübergehenden Fehlern.
 */
async function mirrorLogo(admin: SupabaseClient, symbol: string, url: string): Promise<string | null | undefined> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
      if (!res.ok || !LOGO_TYPES.test(type)) {
        await res.body?.cancel();
        if (res.status === 404 || (res.ok && !LOGO_TYPES.test(type))) return null;
        continue;
      }
      const file = `${symbol}.${type === "image/svg+xml" ? "svg" : type.split("/")[1]}`;
      const { error } = await admin.storage
        .from(LOGO_BUCKET)
        .upload(file, await res.arrayBuffer(), { contentType: type, upsert: true, cacheControl: "2592000" });
      if (error) throw error;
      return `/storage/v1/object/public/${LOGO_BUCKET}/${encodeURIComponent(file)}`;
    } catch (e) {
      console.error("logo", symbol, e);
    }
  }
  return undefined;
}

/**
 * Kurse beliebig vieler Symbole, intern in Blöcken zu MAX_SYMBOLS; `admin` = Service-Role (Cache-Schreibzugriff).
 * `swr`: Kurse bis SWR_SECONDS Alter sofort aus dem Cache liefern und im Hintergrund erneuern
 * (für das Polling der App, das so nicht auf Finnhub warten muss). Ohne `swr` immer frisch (Alarme, MCP).
 * `start`: wie `swr`, aber jeder gespeicherte Kurs gilt, egal wie alt (App-Start: sofort etwas zeigen,
 * die App holt die frischen Kurse kurz danach). Nur Symbole ganz ohne gespeicherten Kurs warten auf den Anbieter.
 */
export const getQuotes = (admin: SupabaseClient, input: unknown[], opts: { swr?: boolean; start?: boolean } = {}) =>
  inChunks(input, (part) => quotesChunk(admin, part, opts.start ? Infinity : opts.swr ? SWR_SECONDS * 1000 : 0));

const SWR_SECONDS = 15 * 60;

/** Gültige, eindeutige Symbole in Blöcken zu MAX_SYMBOLS nacheinander abarbeiten (schont das Finnhub-Kontingent). */
async function inChunks<T>(input: unknown[], fn: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const symbols = [...new Set(input.map(String))].filter((s) => SYMBOL_RE.test(s));
  const out: T[] = [];
  for (let i = 0; i < symbols.length; i += MAX_SYMBOLS) out.push(...(await fn(symbols.slice(i, i + MAX_SYMBOLS))));
  return out;
}

/** Kurse frisch holen und in `quotes` ablegen. */
async function refreshQuotes(admin: SupabaseClient, symbols: string[]): Promise<Quote[]> {
  const rows = (await Promise.all(symbols.map((s) =>
    provider().quote(s).catch((e) => {
      console.error("quote", s, e);
      return null;
    })
  ))).filter((r): r is Quote => r !== null);
  if (rows.length) await admin.from("quotes").upsert(rows);
  return rows;
}

/** Symbole, deren Erneuerung in dieser Instanz gerade im Hintergrund läuft (keine doppelten Abrufe). */
const refreshing = new Set<string>();

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

/** Erneuerung nach der Antwort weiterlaufen lassen (Supabase Edge Runtime), sonst im selben Aufruf abwarten. */
function inBackground(admin: SupabaseClient, symbols: string[]): void {
  const todo = symbols.filter((s) => !refreshing.has(s));
  if (todo.length === 0) return;
  for (const s of todo) refreshing.add(s);
  const job = refreshQuotes(admin, todo)
    .catch((e) => console.error("quotes refresh", e))
    .finally(() => todo.forEach((s) => refreshing.delete(s)));
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(job);
}

/** `maxAgeMs`: bis zu diesem Alter gilt ein gespeicherter Kurs sofort (Erneuerung im Hintergrund), 0 = immer frisch. */
async function quotesChunk(admin: SupabaseClient, symbols: string[], maxAgeMs: number): Promise<Quote[]> {
  if (symbols.length === 0) return [];

  const { data: cached } = await admin.from("quotes").select("*").in("symbol", symbols);
  const age = (q: Quote) => Date.now() - new Date(q.fetched_at).getTime();
  const fresh = new Map<string, Quote>(
    (cached ?? []).filter((q) => age(q) < CACHE_SECONDS * 1000).map((q) => [q.symbol, q]),
  );

  if (maxAgeMs > 0) {
    // Nicht zu alte Kurse sofort liefern, im Hintergrund erneuern; nur ganz alte oder fehlende abwarten
    const usable = (cached ?? []).filter((q) => !fresh.has(q.symbol) && age(q) < maxAgeMs);
    inBackground(admin, usable.map((q) => q.symbol));
    for (const q of usable) fresh.set(q.symbol, q);
  }

  const stale = symbols.filter((s) => !fresh.has(s));
  for (const r of await refreshQuotes(admin, stale)) fresh.set(r.symbol, r);

  // Fehlt ein frischer Kurs, lieber den alten zeigen als nichts
  return symbols
    .map((s) => fresh.get(s) ?? (cached ?? []).find((q) => q.symbol === s))
    .filter((q): q is Quote => Boolean(q));
}
