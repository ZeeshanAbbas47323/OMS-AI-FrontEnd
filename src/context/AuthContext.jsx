import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { API_BASE, setApiKey } from '../config'

const AuthContext = createContext(null)
const STORAGE_KEY = 'orio.auth'

function readStored() {
  try {
    const account = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    // Old builds stored a non-expiring integration key. Require a fresh login
    // once so the browser uses a revocable, expiring session instead. A
    // session that came from the OMS may be past its end: it is renewed with
    // its refresh token.
    const renewable = account?.refresh_token && account.refresh_expires_at * 1000 > Date.now()
    if (account?.api_key && (account.expires_at * 1000 > Date.now() || renewable)) return account
    localStorage.removeItem(STORAGE_KEY)
  } catch { /* Invalid local data is not an authenticated session. */ }
  return null
}

export function AuthProvider({ children }) {
  const [account, setAccount] = useState(readStored)
  const [checking, setChecking] = useState(Boolean(account))

  const signOut = useCallback(() => {
    const previous = readStored()
    localStorage.removeItem(STORAGE_KEY)
    setApiKey('')
    setAccount(null)
    setChecking(false)
    if (previous?.api_key) {
      // Explicitly send the old credential before losing it; logout revokes
      // this session server-side without revoking other logged-in devices.
      fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST', headers: { 'X-API-Key': previous.api_key },
      }).catch(() => {})
    }
  }, [])

  const signIn = (details) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(details))
    setApiKey(details.api_key)
    setAccount(details)
  }

  // A new session from the refresh token, for accounts that came in through
  // the OMS. Each refresh token works once, so the new pair replaces the old.
  const renew = useCallback(async (current) => {
    if (!current?.refresh_token) return false
    try {
      const res = await fetch(`${API_BASE}/api/auth/sso/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      })
      if (!res.ok) return false
      const details = await res.json()
      localStorage.setItem(STORAGE_KEY, JSON.stringify(details))
      setApiKey(details.api_key)
      setAccount(details)
      return true
    } catch {
      return false
    }
  }, [])

  useEffect(() => {
    setApiKey(account?.api_key || '')
    if (!account?.api_key) {
      setChecking(false)
      return
    }
    let cancelled = false
    // End of the session: renew it if it can be, otherwise sign out.
    const ended = async () => {
      if (!(await renew(account)) && !cancelled) signOut()
    }
    fetch(`${API_BASE}/api/auth/me`, { headers: { 'X-API-Key': account.api_key } })
      .then(res => (res.ok ? res.json() : null))
      .then(body => {
        if (cancelled) return
        if (!body?.authenticated) ended()
        setChecking(false)
      })
      .catch(() => !cancelled && setChecking(false))
    // A minute early, so a request in flight never meets the end.
    const lead = account.refresh_token ? 60000 : 0
    const timer = setTimeout(ended, Math.max(0, account.expires_at * 1000 - Date.now() - lead))
    const expired = (event) => {
      if (event.detail?.key === account.api_key) ended()
    }
    window.addEventListener('orio:unauthorized', expired)
    return () => {
      cancelled = true
      clearTimeout(timer)
      window.removeEventListener('orio:unauthorized', expired)
    }
  }, [account, signOut, renew])

  useEffect(() => {
    const changed = (event) => {
      if (event.key === STORAGE_KEY) setAccount(readStored())
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])

  return (
    <AuthContext.Provider value={{ account, checking, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
