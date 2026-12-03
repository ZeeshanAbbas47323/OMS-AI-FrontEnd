import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { API_BASE } from '../config'
import { useAuth } from '../context/AuthContext'
import './Login.css'

/**
 * Arriving from the OMS: trades the one-time code in the address for a
 * session, so the person does not sign in a second time.
 */
export default function Sso() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const started = useRef(false)

  useEffect(() => {
    // The code works once, and development mode runs effects twice.
    if (started.current) return
    started.current = true

    const code = new URLSearchParams(window.location.hash.slice(1)).get('code')
    // Out of the address bar and history before anything else happens.
    window.history.replaceState(null, '', window.location.pathname)
    if (!code) {
      setError('This sign-in link is incomplete.')
      return
    }

    fetch(`${API_BASE}/api/auth/sso/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
      .then(async res => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(res.status === 401
          ? 'This sign-in link has expired or was already used.'
          : 'Could not sign you in.')
        signIn(data)
        navigate('/agents/orio', { replace: true })
      })
      .catch(err => setError(err instanceof TypeError ? 'Could not reach the server.' : err.message))
  }, [])

  return (
    <div className="login-page">
      <div className="login-card">
        <h1>{error ? 'Sign-in failed' : 'Signing you in…'}</h1>
        {error && (
          <>
            <p className="login-sub">{error} Go back to the OMS and open the assistant again.</p>
            <Link to="/login">Sign in with a password</Link>
          </>
        )}
      </div>
    </div>
  )
}
