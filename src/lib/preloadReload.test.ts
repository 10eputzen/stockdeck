import { describe, expect, it, vi } from 'vitest'
import { RELOAD_GUARD_MS, installPreloadReload, reloadOnce } from './preloadReload'

function memoryStorage() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

describe('Neuladen bei fehlenden Chunks', () => {
  it('lädt beim ersten Fehler neu', () => {
    const reload = vi.fn()
    expect(reloadOnce(memoryStorage(), reload, 1_000_000)).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
  })
  it('lädt kurz danach nicht erneut (keine Schleife)', () => {
    const storage = memoryStorage()
    const reload = vi.fn()
    reloadOnce(storage, reload, 1_000_000)
    expect(reloadOnce(storage, reload, 1_000_000 + RELOAD_GUARD_MS - 1)).toBe(false)
    expect(reload).toHaveBeenCalledOnce()
  })
  it('lädt nach Ablauf der Sperre wieder neu', () => {
    const storage = memoryStorage()
    const reload = vi.fn()
    reloadOnce(storage, reload, 1_000_000)
    expect(reloadOnce(storage, reload, 1_000_000 + RELOAD_GUARD_MS)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })
  it('lädt nicht neu, wenn der Speicher gesperrt ist', () => {
    const reload = vi.fn()
    const blocked = { getItem: () => { throw new Error('blocked') }, setItem: () => {} }
    expect(reloadOnce(blocked, reload)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
  it('unterdrückt den Fehler nur, wenn neu geladen wird', () => {
    const target = new EventTarget()
    const reload = vi.fn()
    const win = Object.assign(target, { sessionStorage: memoryStorage(), location: { reload } }) as unknown as Window
    installPreloadReload(win)
    const first = new Event('vite:preloadError', { cancelable: true })
    win.dispatchEvent(first)
    expect(first.defaultPrevented).toBe(true)
    const second = new Event('vite:preloadError', { cancelable: true })
    win.dispatchEvent(second)
    expect(second.defaultPrevented).toBe(false)
    expect(reload).toHaveBeenCalledOnce()
  })
})
