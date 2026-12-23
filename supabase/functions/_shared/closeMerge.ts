// Schlusskurse mehrerer Chart-Zeiträume zu einer Reihe je Wert zusammenführen (Depotverlauf, Index-Vergleich).
// Reine Rechnung ohne Deno- oder Browser-APIs; das Laden und Merken steckt in closeHistory.ts.

/** Schlusskurse eines Symbols, aufsteigend nach Datum (YYYY-MM-DD). */
export type Closes = { date: string; close: number }[];

export type Split = { date: string; factor: number };

/**
 * Kursreihe eines Werts: Datum und Kurs als Spalten (kompakt), Kurswährung und Splits.
 * `partial`: ein Teil der Zeiträume fehlte beim Laden; so etwas zeigen, aber nicht als vollständig merken.
 */
export type CloseSeries = { d: string[]; c: number[]; cur?: string | null; sp?: Split[]; partial?: true };

/** Welche Kurs-Zeiträume für Daten ab `first` nötig sind: 1 Jahr täglich, älter wöchentlich bzw. monatlich. */
export function neededRanges(first: string, today: string): ("1y" | "5y" | "max")[] {
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 864e5;
  return days <= 360 ? ["1y"] : days <= 5 * 365 ? ["1y", "5y"] : ["1y", "5y", "max"];
}

type Bars = {
  bars: { t: number; c: number }[];
  splits?: { t: number; factor: number }[];
};

/** Älteren Block Tageskerzen vor eine Tagesreihe setzen (nur Kerzen vor deren Beginn, Splits aus beiden). */
export function prependBars<T extends Bars>(daily: T, older: Bars): T {
  if (!older.bars.length) return daily;
  const start = daily.bars[0]?.t ?? Infinity;
  return {
    ...daily,
    bars: [...older.bars.filter((b) => b.t < start), ...daily.bars],
    splits: [...(older.splits ?? []), ...(daily.splits ?? [])],
  };
}

/**
 * Kerzen mehrerer Zeiträume (fein → grob) zu einer Tagesliste zusammenführen. Gröbere Daten
 * füllen nur die Zeit vor dem Beginn der feineren auf.
 */
export function mergeCloses(sets: { bars: { t: number; c: number }[]; gmtoffset: number }[]): Closes {
  const out: Closes = [];
  let start = "9999-12-31";
  const day = (t: number, off: number) => new Date((t + off) * 1000).toISOString().slice(0, 10);
  const before = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  sets.forEach((s, k) => {
    const add: Closes = [];
    const bars = s.bars.filter((b) => Number.isFinite(b.c) && b.c > 0);
    bars.forEach((b, i) => {
      // Wochen-/Monatskerzen stehen auf dem Periodenbeginn, tragen aber den Schlusskurs: auf das Periodenende legen
      const next = bars[i + 1];
      let date = day(b.t, s.gmtoffset);
      if (k > 0) date = next ? before(day(next.t, s.gmtoffset)) : date;
      if (k > 0 && date >= start) date = before(start);
      if (date < start && date >= (add[add.length - 1]?.date ?? "") && add[add.length - 1]?.date !== date) add.push({ date, close: b.c });
    });
    if (add.length) {
      out.unshift(...add);
      start = add[0].date;
    }
  });
  return out;
}
