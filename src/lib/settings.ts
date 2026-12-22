import { useCallback, useEffect, useState } from 'react'
import { readCache, writeCache } from './cache'
import { supabase } from './supabase'

/** Nutzereinstellungen in `user_settings.settings` (gelten auf allen Geräten). */
export type Settings = { columns?: unknown; prefer_ext?: boolean; total_currency?: string }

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

/** Eine Einstellung: sofort aus dem Browser, dann aus der Datenbank. */
function useSetting<K extends 'prefer_ext' | 'total_currency'>(userId: string, field: K, cacheName: string, fallback: NonNullable<Settings[K]>) {
  const cacheKey = `${cacheName}:${userId}`
  const [value, setValue] = useState<NonNullable<Settings[K]>>(() => readCache<NonNullable<Settings[K]>>(cacheKey) ?? fallback)

  useEffect(() => {
    let live = true
    loadSettings(userId).then((s) => {
      const saved = s[field]
      if (!live || typeof saved !== typeof fallback) return
      setValue(saved as NonNullable<Settings[K]>)
      writeCache(cacheKey, saved)
    })
    return () => {
      live = false
    }
  }, [userId, cacheKey, field, fallback])

  const update = useCallback(
    (next: NonNullable<Settings[K]>) => {
      setValue(next)
      writeCache(cacheKey, next)
      void saveSettings(userId, { [field]: next })
    },
    [userId, cacheKey, field],
  )
  return [value, update] as const
}

/** Vor-/nachbörslichen Kurs als Standard; aus heißt: Schlusskurs, der andere steht nur zusätzlich da. */
export const usePreferExt = (userId: string) => useSetting(userId, 'prefer_ext', 'preferExt', false)

/** Währung der Gesamtsumme über alle Depots (#92), Standard Euro. */
export const useTotalCurrency = (userId: string) => useSetting(userId, 'total_currency', 'totalCurrency', 'EUR')
