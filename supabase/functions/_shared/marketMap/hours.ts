// US trading hours for the market map: when a snapshot counts as fresh.
// Holidays are not considered (a rebuild on a holiday is harmless, the map then shows the last close).

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

type Parts = { wd: string; y: number; mo: number; d: number; h: number; mi: number };

function nyParts(ms: number): Parts {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { wd: p.weekday, y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute };
}

/** The instant at which New York's wall clock shows the given time. */
function nyInstant(y: number, mo: number, d: number, h: number, mi: number): number {
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  // Two rounds settle the offset, also across a change between standard and daylight time
  for (let i = 0; i < 2; i++) {
    const p = nyParts(guess);
    guess += Date.UTC(y, mo - 1, d, h, mi) - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  }
  return guess;
}

const isWeekend = (wd: string) => wd === "Sat" || wd === "Sun";

/** Regular session Monday to Friday, 9:30 to 16:00 New York time. */
export function usSessionOpen(now: number = Date.now()): boolean {
  const p = nyParts(now);
  if (isWeekend(p.wd)) return false;
  const minutes = p.h * 60 + p.mi;
  return minutes >= 9 * 60 + 30 && minutes < 16 * 60;
}

/** Instant of the most recent regular close (16:00 New York, Monday to Friday) at or before `now`. */
export function lastCloseBefore(now: number = Date.now()): number {
  for (let back = 0; back < 8; back++) {
    // Step by whole days from midday so a change of clock never skips a date
    const p = nyParts(now - back * 86400_000);
    if (isWeekend(p.wd)) continue;
    const close = nyInstant(p.y, p.mo, p.d, 16, 0);
    if (close <= now) return close;
  }
  return now;
}

/** How long a snapshot stays valid during the session. */
export const SNAPSHOT_TTL_MS = 5 * 60_000;

/** Snapshot is fresh: younger than 5 minutes during the session, otherwise built after the last close. */
export function snapshotFresh(fetchedAt: number, now: number = Date.now()): boolean {
  if (usSessionOpen(now)) return now - fetchedAt < SNAPSHOT_TTL_MS;
  return fetchedAt >= lastCloseBefore(now);
}
