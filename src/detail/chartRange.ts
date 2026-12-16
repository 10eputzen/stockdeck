import type { ChartRange } from '../lib/supabase'

const KEY = 'stockdeck.chartRange'
export const DEFAULT_RANGE: ChartRange = '1d'
const VALID: readonly ChartRange[] = ['1d', '5d', '1mo', '6mo', 'ytd', '1y', '5y', 'max']

/** Last chosen chart range (one value for all positions); falls back to the default if missing or invalid. */
export function loadRange(storage: Pick<Storage, 'getItem'> = localStorage): ChartRange {
  try {
    const v = storage.getItem(KEY)
    return VALID.find((r) => r === v) ?? DEFAULT_RANGE
  } catch {
    return DEFAULT_RANGE
  }
}

export function saveRange(range: ChartRange, storage: Pick<Storage, 'setItem'> = localStorage) {
  try {
    storage.setItem(KEY, range)
  } catch {
    /* storage unavailable (private mode, quota): the range just isn't remembered */
  }
}
