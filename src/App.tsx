import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Session } from '@supabase/supabase-js'
import { signOutThisDevice, storedUser, supabase } from './lib/supabase'
import { Watchlist } from './Watchlist'
import { clearCache } from './lib/cache'
import { disablePush, syncPushLang } from './lib/alerts'
import { CONSENT_PATH, OAuthConsent } from './OAuthConsent'

// Zustimmung für OAuth-Clients (claude.ai-Connector); nach dem Login wieder hierher zurück
const consent = window.location.pathname === CONSENT_PATH

export default function App() {
  const { t } = useTranslation()
  // Gespeicherte Anmeldung sofort nutzen: Liste aus dem Cache erscheint, während das Token im Hintergrund erneuert wird
  const [user, setUser] = useState<{ id: string; email?: string } | null>(storedUser)
  const [ready, setReady] = useState(user !== null)

  useEffect(() => {
    const apply = (s: Session | null) => setUser((old) => (s ? (old?.id === s.user.id && old.email === s.user.email ? old : { id: s.user.id, email: s.user.email }) : null))
    supabase.auth.getSession().then(({ data }) => {
      apply(data.session)
      setReady(true)
      if (data.session) syncPushLang().catch(() => {})
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => apply(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const login = () =>
    supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: consent ? window.location.origin + CONSENT_PATH + window.location.search : window.location.origin,
      },
    })

  const logout = async () => {
    // Push-Abo zuerst entfernen, solange die Anmeldung noch gilt, sonst gehen Alarme weiter an dieses Gerät
    await disablePush().catch(() => {})
    clearCache()
    window.history.replaceState(null, '', '/')
    await signOutThisDevice()
  }

  return (
    <div className={`shell ${user ? 'authed' : ''}`}>
      <header className="topbar">
        <span className="brand">Stockdeck</span>
        {user && (
          <span className="user">
            <span className="muted">{user.email}</span>
            <button className="ghost" onClick={logout}>
              {t('common.signOut')}
            </button>
          </span>
        )}
      </header>
      <main>
        {!ready ? null : user && consent ? (
          <OAuthConsent email={user.email} />
        ) : user ? (
          <Watchlist userId={user.id} email={user.email} onSignOut={logout} />
        ) : (
          <section className="login">
            <h1>{consent ? t('common.signInToAllowAccess') : t('common.loginTitle')}</h1>
            <p className="muted">
              {consent ? t('common.appWantsToConnect') : t('common.loginSubtitle')}
            </p>
            <button className="primary" onClick={login}>
              {t('common.signInWithGoogle')}
            </button>
          </section>
        )}
      </main>
    </div>
  )
}
