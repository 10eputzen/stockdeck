// Supabase kappt jede Antwort bei max_rows (1000, siehe supabase/config.toml); ein größeres `.limit()` hilft nicht.
// Wer alle Zeilen braucht, liest seitenweise. Die Abfrage muss stabil sortiert sein, sonst fehlen oder doppeln sich Zeilen.

export const PAGE_SIZE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** Liest alle Seiten; `page(from, to)` liefert die Zeilen von..bis (beide inklusive), z. B. `q.range(from, to)`. */
export async function fetchAllRows<T>(page: (from: number, to: number) => Page<T>, maxRows = 100_000): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < maxRows; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const got = data ?? [];
    rows.push(...got);
    if (got.length < PAGE_SIZE) break;
  }
  return rows;
}
