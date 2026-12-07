/** Mindestabstand zwischen zwei automatischen Neuladungen, schützt vor einer Reload-Schleife. */
export const RELOAD_GUARD_MS = 10_000
const KEY = 'preload-reload-at'

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

/**
 * Lädt die Seite still neu, wenn ein Chunk nach einem Update nicht mehr existiert.
 * Gibt true zurück, wenn neu geladen wird. Liegt die letzte Neuladung kürzer als
 * RELOAD_GUARD_MS zurück, bleibt der Fehler stehen (kein Endlos-Neuladen).
 */
export function reloadOnce(storage: Storage, reload: () => void, now = Date.now()): boolean {
  let last = 0
  try {
    last = Number(storage.getItem(KEY)) || 0
  } catch {
    return false
  }
  if (now - last < RELOAD_GUARD_MS) return false
  try {
    storage.setItem(KEY, String(now))
  } catch {
    return false
  }
  reload()
  return true
}

/** Hängt den Handler an das Vite-Event für fehlgeschlagene dynamische Importe. */
export function installPreloadReload(win: Window = window): void {
  win.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce(win.sessionStorage, () => win.location.reload())) event.preventDefault()
  })
}
