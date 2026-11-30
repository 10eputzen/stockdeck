import { useCallback, useEffect, useState } from 'react'
import { readCache, writeCache } from './cache'
import { supabase } from './supabase'

/** Nutzereinstellungen in `user_settings.settings` (gelten auf allen Geräten). */
export type Settings = { columns?: unknown; prefer_ext?: boolean }

const loads = new Map<string, Promise<Settings>>()
const known = new Map<string, Settings>()

/** Einstellungen einmal je Nutzer laden; alle Hooks teilen sich die Anfrage. */
export function loadSettings(userId: string): Promise<Settings> {
  let p = loads.get(userId)
  if (!p) {
    p = Promise.resolve(supabase.from('user_settings').select('settings').maybeSingle()).then(
      ({ data }) => {
        const saved = (data?.settings ?? {}) as Settings
        // Was vor dem Laden schon geändert wurde, gewinnt
        const merged = { ...saved, ...known.get(userId) }
        known.set(userId, merged)
        return merged
      },
      () => known.get(userId) ?? {},
    )
    loads.set(userId, p)
  }
  return p
}

/** Einen Teil ändern, den Rest behalten (sonst löscht das Speichern der Spalten andere Einstellungen). */
export async function saveSettings(userId: string, patch: Settings) {
  known.set(userId, { ...known.get(userId), ...patch })
  await loadSettings(userId)
  const { error } = await supabase
    .from('user_settings')
    .upsert({ user_id: userId, settings: known.get(userId), updated_at: new Date().toISOString() })
  if (error) console.error('Einstellungen nicht gespeichert', error)
}

/**
 * Vor-/nachbörslichen Kurs als Standard: sofort aus dem Browser, dann aus der Datenbank.
 * Standard aus, dann rechnet die App mit dem Schlusskurs und zeigt den anderen nur zusätzlich.
 */
export function usePreferExt(userId: string) {
  const cacheKey = `preferExt:${userId}`
  const [on, setOn] = useState(() => readCache<boolean>(cacheKey) === true)

  useEffect(() => {
    let live = true
    loadSettings(userId).then((s) => {
      if (!live || typeof s.prefer_ext !== 'boolean') return
      setOn(s.prefer_ext)
      writeCache(cacheKey, s.prefer_ext)
    })
    return () => {
      live = false
    }
  }, [userId, cacheKey])

  const update = useCallback(
    (next: boolean) => {
      setOn(next)
      writeCache(cacheKey, next)
      void saveSettings(userId, { prefer_ext: next })
    },
    [userId, cacheKey],
  )
  return [on, update] as const
}
