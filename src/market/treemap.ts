// Squarified treemap (Bruls, Huizing, van Wijk): areas proportional to the values, tiles as close
// to square as possible. Pure function, no DOM.

export type Rect = { x: number; y: number; w: number; h: number }

/** Lays `items` out in `box`; the result keeps the input order (sort descending beforehand for the best shapes). Values <= 0 are dropped. */
export function squarify<T>(items: T[], value: (t: T) => number, box: Rect): (T & Rect)[] {
  const list = items.map((item) => ({ item, v: value(item) })).filter((e) => e.v > 0 && Number.isFinite(e.v))
  const total = list.reduce((s, e) => s + e.v, 0)
  if (!list.length || total <= 0 || box.w <= 0 || box.h <= 0) return []
  const scale = (box.w * box.h) / total
  const out: (T & Rect)[] = []
  let { x, y, w, h } = box
  let i = 0
  while (i < list.length) {
    // Lay out along the shorter side
    const side = Math.min(w, h)
    const row: typeof list = []
    let sum = 0
    let best = Infinity
    while (i < list.length) {
      const next = list[i]
      const area = sum + next.v * scale
      const ratio = worst([...row, next].map((e) => e.v * scale), area, side)
      if (row.length && ratio > best) break
      row.push(next)
      sum = area
      best = ratio
      i++
    }
    const thick = sum / side
    let offset = 0
    for (const e of row) {
      const len = (e.v * scale) / thick
      out.push(
        w >= h
          ? { ...e.item, x, y: y + offset, w: thick, h: len }
          : { ...e.item, x: x + offset, y, w: len, h: thick },
      )
      offset += len
    }
    if (w >= h) {
      x += thick
      w -= thick
    } else {
      y += thick
      h -= thick
    }
  }
  return out
}

/** Worst aspect ratio of a row with the given areas laid along a side of length `side`. */
function worst(areas: number[], sum: number, side: number): number {
  const max = Math.max(...areas)
  const min = Math.min(...areas)
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min))
}
