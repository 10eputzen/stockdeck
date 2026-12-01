// Kursverlauf und Firmen-News vom Kursanbieter (providers/) mit kurzem In-Memory-Cache.
// Der Cache lebt pro Function-Instanz; das reicht, um Zeitraum-Wechsel und Mehrfachaufrufe abzufangen.
import { provider, RANGES, type Bar, type Chart, type Range } from "./providers/index.ts";

export { RANGES };
export type { Bar, Chart, Range };

/** Cache-Dauer je Zeitraum (Sekunden) */
const TTL: Record<Range, number> = { "1d": 60, "5d": 300, "1mo": 300, "6mo": 3600, ytd: 3600, "1y": 3600, "5y": 3600, max: 3600 };

export type NewsItem = {
  time: string;
  headline: string;
  source: string;
  summary: string;
  url: string;
  image: string | null;
};

const cache = new Map<string, { until: number; value: unknown }>();
async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as T;
  const value = await load();
  if (cache.size > 500) cache.clear();
  cache.set(key, { until: Date.now() + ttl * 1000, value });
  return value;
}

export function isRange(r: unknown): r is Range {
  return typeof r === "string" && (RANGES as readonly string[]).includes(r);
}

/**
 * Kerzen für einen Zeitraum. Mit `before` (Unix-Sekunden) kommt der Block davor, zum Nachladen
 * beim Zurückscrollen. Yahoo liefert Intraday-Daten nur begrenzt zurück; ist nichts mehr da, ist `more` false.
 */
export function getChart(symbol: string, range: Range, before?: number): Promise<Chart> {
  return cached(`chart|${symbol}|${range}|${before ?? ""}`, before ? 86400 : TTL[range], () => provider().chart(symbol, range, before));
}

const GENERIC_IMAGE = [
  /^https:\/\/s\.yimg\.com\/rz\/stage\//,
  /yahoo_finance_[a-z-]+_h_p_finance/i,
  /yahoo-finance-default-logo/i,
  /\/social\/images\/[a-z-]*default/i,
  /yahoo_default_logo/i,
];
const isGeneric = (u: string) => GENERIC_IMAGE.some((re) => re.test(u));

/* ---------- Vorschaubild der Artikelseite (og:image) ---------- */

const PREVIEW_TIMEOUT_MS = 3000;
const PREVIEW_MAX_BYTES = 256 * 1024;
const PREVIEW_MAX_REDIRECTS = 3;
const PREVIEW_PARALLEL = 5;

/**
 * Eigener HTTP/1.1-Client: Yahoo schickt so große Antwort-Header, dass der HTTP/2-Abruf
 * der Edge mit „stream error“ abbricht. Ohne diese Option gibt es nur das generische Logo.
 */
const previewClient: Deno.HttpClient | undefined = (() => {
  try {
    // deno-lint-ignore no-explicit-any
    return (Deno as any).createHttpClient({ http1: true, http2: false });
  } catch {
    return undefined;
  }
})();

/** Nur öffentliche https-Ziele auf Port 443; keine IP-Adressen, kein localhost (Schutz vor SSRF). */
function safeUrl(raw: string, base?: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|arpa)$/.test(h)) return null;
  return u;
}

/**
 * HTML bis zum Ende des <head> lesen, höchstens 256 KB.
 * Yahoo liefert über 100 KB Skripte vor den Meta-Tags; ein knapperes Limit schneidet sie ab.
 */
async function readHead(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const dec = new TextDecoder();
  let html = "";
  let size = 0;
  while (size < PREVIEW_MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    size += value.length;
    html += dec.decode(value, { stream: true });
    const end = html.indexOf("</head>", Math.max(0, html.length - value.length - 7));
    if (end >= 0) {
      html = html.slice(0, end);
      break;
    }
  }
  reader.cancel().catch(() => {});
  return html;
}

const clean = (v: string) => v.replace(/&amp;/g, "&").replace(/\\\//g, "/").trim();

/** Bildkandidaten in Rangfolge: og/twitter-Meta-Tags, danach das Bild aus den strukturierten Daten (JSON-LD). */
function imageCandidates(html: string): string[] {
  const out: string[] = [];
  for (const key of ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]) {
    const a = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']+)["']`, "i").exec(html);
    const b = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${key}["']`, "i").exec(html);
    const v = (a ?? b)?.[1];
    if (v) out.push(clean(v));
  }
  for (const m of html.matchAll(/"image"\s*:\s*(?:\{[^}]*?"url"\s*:\s*"([^"]+)"|"([^"]+)"|\[\s*"([^"]+)")/g)) {
    const v = m[1] ?? m[2] ?? m[3];
    if (v) out.push(clean(v));
  }
  return out;
}

async function findPreview(articleUrl: string): Promise<string | null> {
  let url = safeUrl(articleUrl);
  const signal = AbortSignal.timeout(PREVIEW_TIMEOUT_MS);
  for (let hop = 0; url && hop <= PREVIEW_MAX_REDIRECTS; hop++) {
    const res = await fetch(url, {
      ...(previewClient ? { client: previewClient } : {}),
      redirect: "manual",
      signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; stockdeck)", Accept: "text/html" },
    });
    if (res.status >= 300 && res.status < 400) {
      res.body?.cancel().catch(() => {});
      const next = res.headers.get("location");
      url = next ? safeUrl(next, url.href) : null;
      continue;
    }
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) {
      res.body?.cancel().catch(() => {});
      return null;
    }
    const base = url.href;
    for (const raw of imageCandidates(await readHead(res))) {
      const img = safeUrl(raw, base);
      if (img && !isGeneric(img.href)) return img.href;
    }
    return null;
  }
  return null;
}

/** Vorschaubild je Artikel, 24 h gemerkt; Fehlschläge 1 h, damit kaputte Seiten nicht ständig bremsen. */
async function previewFor(articleUrl: string): Promise<string | null> {
  const key = `img|${articleUrl}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as string | null;
  let img: string | null = null;
  try {
    img = await findPreview(articleUrl);
  } catch {
    img = null;
  }
  cache.set(key, { until: Date.now() + (img ? 86400 : 3600) * 1000, value: img });
  return img;
}

/** Fehlende Bilder für diese Meldungen nachladen, höchstens fünf Seiten gleichzeitig. */
async function fillImages(items: NewsItem[]): Promise<NewsItem[]> {
  const out = items.map((n) => ({ ...n }));
  const todo = out.filter((n) => !n.image);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const n = todo[i++];
      n.image = await previewFor(n.url);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PREVIEW_PARALLEL, todo.length) }, worker));
  return out;
}

export const NEWS_PAGE = 10;

/** Eine Seite News mit Bildern: Liste aus dem Cache, Bilder nur für die ausgelieferten Meldungen. */
export async function getNewsPage(symbol: string, offset = 0, limit = NEWS_PAGE) {
  const all = await getNews(symbol);
  const page = await fillImages(all.slice(offset, offset + limit));
  return { news: page, total: all.length };
}

/** Firmen-News der letzten `days` Tage, neueste zuerst, höchstens 50 (die App zeigt sie in Zehnerschritten). */
export async function getNews(symbol: string, days = 7): Promise<NewsItem[]> {
  return cached(`news|${symbol}|${days}`, 900, async () => {
    const data = await provider().news(symbol, days);
    const https = (u: string) => (typeof u === "string" && u.startsWith("https://") ? u : null);
    // Platzhalterbilder der Anbieter (z. B. Yahoos lila Logo) zählen als „kein Bild“:
    // bekannte Muster und jede Bild-URL, die bei drei oder mehr Meldungen gleich ist.
    const imageCount = new Map<string, number>();
    for (const n of Array.isArray(data) ? data : []) if (n.image) imageCount.set(n.image, (imageCount.get(n.image) ?? 0) + 1);
    const realImage = (u: string) => {
      const img = https(u);
      if (!img || isGeneric(img) || (imageCount.get(u) ?? 0) >= 3) return null;
      return img;
    };
    const seen = new Set<string>();
    return (Array.isArray(data) ? data : [])
      .filter((n) => {
        // Dubletten (gleiche Überschrift oder gleicher Link) nur einmal
        const h = n.headline?.trim().toLowerCase()
        if (!h || !https(n.url) || seen.has(h) || seen.has(n.url)) return false
        seen.add(h).add(n.url)
        return true
      })
      .sort((a, b) => b.datetime - a.datetime)
      .slice(0, 50)
      .map((n) => ({
        time: new Date(n.datetime * 1000).toISOString(),
        headline: n.headline.slice(0, 300),
        source: String(n.source ?? "").slice(0, 60),
        summary: String(n.summary ?? "").slice(0, 400),
        url: n.url,
        image: realImage(n.image),
      }));
  });
}
