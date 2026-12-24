import { useSyncExternalStore } from 'react'

/** „Beträge ausblenden“: Wahl je Gerät (localStorage), wie das Thema. */
const KEY = 'stockdeck.hideAmounts'
const listeners = new Set<() => void>()
/** Gilt für die Sitzung, wenn der Speicher gesperrt ist */
let fallback = false

export function getHideAmounts(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return fallback
  }
}

export function setHideAmounts(on: boolean) {
  fallback = on
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    /* ohne Speicher gilt die Wahl für diese Sitzung */
  }
  listeners.forEach((l) => l())
}

export function subscribeHideAmounts(listener: () => void) {
  listeners.add(listener)
  // Ein zweiter offener Tab zieht mit
  const onStorage = (e: StorageEvent) => (e.key === KEY || e.key === null) && listener()
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** Synchron gelesen: schon das erste Zeichnen ist maskiert. */
export const useHideAmounts = () => useSyncExternalStore(subscribeHideAmounts, getHideAmounts, getHideAmounts)
