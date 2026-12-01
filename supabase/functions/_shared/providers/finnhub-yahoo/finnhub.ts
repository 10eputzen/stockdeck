// Finnhub-REST-Aufruf; der API-Key bleibt serverseitig (Supabase-Secret FINNHUB_API_KEY).
const FINNHUB = "https://finnhub.io/api/v1";

export async function finnhub(path: string, params: Record<string, string> = {}) {
  const url = new URL(FINNHUB + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { "X-Finnhub-Token": Deno.env.get("FINNHUB_API_KEY") ?? "" } });
  if (!res.ok) throw new Error(`Finnhub ${path} ${res.status}`);
  return res.json();
}

export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
