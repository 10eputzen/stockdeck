// Reine Umrechnung von Chartkerzen in Schlusskurse je Handelstag (#77).

/** `closes` aufsteigend, nur abgeschlossene Tage in Ortszeit der Börse. */
export type Series = { closes: [string, number][]; gmtoffset: number };

export const MAX_CLOSES = 90;

export function toSeries(chart: { bars: { t: number; c: number }[]; gmtoffset: number }, now = Date.now()): Series {
  const day = (ms: number) => new Date(ms + chart.gmtoffset * 1000).toISOString().slice(0, 10);
  const today = day(now);
  const byDay = new Map<string, number>();
  for (const b of chart.bars) if (Number.isFinite(b.c) && b.c > 0) byDay.set(day(b.t * 1000), b.c);
  const closes = [...byDay].filter(([d]) => d < today).sort(([a], [b]) => a.localeCompare(b));
  return { closes: closes.slice(-MAX_CLOSES), gmtoffset: chart.gmtoffset };
}
