import { useCallback, useEffect, useRef, useState } from 'react'
import MarkdownText from '../components/MarkdownText'
import MonitorLive from './MonitorLive'
import MonitorLogs from './MonitorLogs'
import { API_BASE } from '../config'
import './ChatHistory.css'

// Management's read-only view of every account's chats. It has its own login,
// unrelated to the OMS or staff sign-in.
const TOKEN_KEY = 'orio_monitor_token'
const ZONE = 'Asia/Karachi'
const FLAG_LABEL = { no_reply: 'No reply', error: 'Error shown', disliked: 'Disliked' }
const REASON_LABEL = {
  wrong_numbers: 'Wrong numbers', misunderstood: 'Misunderstood', too_slow: 'Too slow',
  incomplete: 'Incomplete', other: 'Other',
}

// The server stores UTC without a zone marker.
const asDate = ts => new Date(ts.slice(0, 19) + 'Z')
const dayKey = date => date.toLocaleDateString('en-CA', { timeZone: ZONE })
const daysAgo = n => dayKey(new Date(Date.now() - n * 86400000))
const clock = ts => asDate(ts).toLocaleTimeString('en-PK', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' })
const longDay = ts => asDate(ts).toLocaleDateString('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const listTime = ts => dayKey(asDate(ts)) === daysAgo(0)
  ? clock(ts)
  : asDate(ts).toLocaleDateString('en-GB', { timeZone: ZONE, day: 'numeric', month: 'short' })
const scoreClass = score => (score === null || score === undefined ? 'none' : score >= 90 ? 'good' : score >= 75 ? 'ok' : 'low')
const initials = name => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()

const RANGES = [
  ['today', 'Today', () => [daysAgo(0), daysAgo(0)]],
  ['yesterday', 'Yesterday', () => [daysAgo(1), daysAgo(1)]],
  ['week', 'Last 7 days', () => [daysAgo(6), daysAgo(0)]],
  ['all', 'All time', () => ['', '']],
]

// Share of questions answered properly: no reply, error shown or a thumbs-down count against it.
function Score({ score, stars, judged }) {
  if (score === null || score === undefined) return <span className="ch-score none" title="Nothing to rate yet">–</span>
  return (
    <span className={`ch-score ${scoreClass(score)}`}
      title={`${stars} out of 5 · ${judged} question${judged === 1 ? '' : 's'} rated`}>
      {score}%
    </span>
  )
}

function SignIn({ onToken, notice }) {
  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async e => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`${API_BASE}/api/monitor/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Could not sign in.')
      onToken(data.token)
    } catch (err) {
      setError(err instanceof TypeError ? 'Could not reach the server.' : err.message)
    } finally {
      setBusy(false)
    }
  }

  const field = name => ({
    id: `ch-${name}`, value: form[name], required: true,
    onChange: e => setForm({ ...form, [name]: e.target.value }),
  })

  return (
    <div className="ch-signin">
      <form onSubmit={submit}>
        <h1>Orio Chat Monitor</h1>
        <p>Management access only</p>
        {notice && <div className="ch-error">{notice}</div>}
        <label htmlFor="ch-username">Username</label>
        <input {...field('username')} autoComplete="username" />
        <label htmlFor="ch-password">Password</label>
        <input {...field('password')} type="password" autoComplete="current-password" />
        {error && <div className="ch-error">{error}</div>}
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  )
}

export default function ChatHistory() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '')
  const [notice, setNotice] = useState('')
  const [tab, setTab] = useState('chats')
  const [logFocus, setLogFocus] = useState(null)
  const [range, setRange] = useState('today')
  const [dates, setDates] = useState(() => RANGES[0][2]())
  const [search, setSearch] = useState('')
  const [attention, setAttention] = useState(false)
  const [list, setList] = useState(null)
  const [page, setPage] = useState(1)
  const [openIds, setOpenIds] = useState(() => new Set())
  const [selected, setSelected] = useState('')
  const [thread, setThread] = useState(null)
  const [error, setError] = useState('')
  const endRef = useRef(null)

  const signOut = useCallback(message => {
    sessionStorage.removeItem(TOKEN_KEY)
    setToken('')
    setList(null)
    setThread(null)
    setSelected('')
    setNotice(message || '')
  }, [])

  const load = useCallback(async (path, signal) => {
    const res = await fetch(`${API_BASE}/api/monitor/${path}`, {
      headers: { 'X-Monitor-Token': token }, signal,
    })
    if (res.status === 403) {
      signOut('Your session ended. Please sign in again.')
      return null
    }
    if (!res.ok) throw new Error('Could not load chats.')
    return res.json()
  }, [token, signOut])

  // Reload on every filter change, then once a minute.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick(t => t + 1), 60000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!token) return
    const abort = new AbortController()
    const query = new URLSearchParams({
      date_from: dates[0], date_to: dates[1], search, attention: String(attention), page: String(page),
    })
    const timer = setTimeout(() => {
      load(`conversations?${query}`, abort.signal)
        .then(data => { if (data) { setList(data); setError('') } })
        .catch(err => { if (err.name !== 'AbortError') setError('Could not load chats.') })
    }, 250)
    return () => { clearTimeout(timer); abort.abort() }
  }, [token, dates, search, attention, page, tick, load])

  useEffect(() => {
    if (!token || !selected) return
    const abort = new AbortController()
    load(`conversations/${encodeURIComponent(selected)}`, abort.signal)
      .then(data => { if (data) setThread(data) })
      .catch(err => { if (err.name !== 'AbortError') setError('Could not open that chat.') })
    return () => abort.abort()
  }, [token, selected, tick, load])

  const messageCount = thread?.messages.length
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [thread?.session_id, messageCount])

  if (!token) {
    return <SignIn notice={notice} onToken={t => { sessionStorage.setItem(TOKEN_KEY, t); setNotice(''); setToken(t) }} />
  }

  // The log of the account at the moment a message was sent.
  const viewLog = (acno, ts) => {
    setLogFocus({ acno: acno || '-', time: asDate(ts).getTime() / 1000 })
    setTab('logs')
  }
  const stats = list?.stats
  const open = thread && thread.session_id === selected ? thread : null
  const goTo = update => { setPage(1); setOpenIds(new Set()); update() }
  const idOf = a => a.acno || 'unknown'
  const toggle = id => setOpenIds(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const allOpen = !!list?.accounts.length && list.accounts.every(a => openIds.has(idOf(a)))
  const account = list?.accounts.find(a => a.conversations.some(c => c.session_id === selected))
  const setCustom = (index, value) => {
    setRange('custom')
    goTo(() => setDates(d => d.map((old, i) => (i === index ? value : old))))
  }

  return (
    <div className="ch-page">
      <header className="ch-top">
        <div>
          <h1>Chat Monitor</h1>
          <span>{{ chats: 'Customer questions and agent replies', live: 'What is happening right now', logs: 'Everything that passed through the server' }[tab]} · Pakistan time</span>
        </div>
        <div className="ch-tabs">
          {[['chats', 'Chats'], ['live', 'Live'], ['logs', 'Logs']].map(([key, label]) => (
            <button key={key} className={`ch-button ${tab === key ? 'on' : ''}`} onClick={() => { setLogFocus(null); setTab(key) }}>{label}</button>
          ))}
        </div>
        {tab === 'chats' && <div className="ch-stats">
          <div><b>{stats?.accounts ?? '–'}</b><span>Accounts</span></div>
          <div><b>{stats?.questions ?? '–'}</b><span>Questions</span></div>
          <div className={`ch-overall ${scoreClass(stats?.score)}`} title={stats?.stars != null ? `${stats.stars} out of 5` : ''}>
            <b>{stats?.score != null ? `${stats.score}%` : '–'}</b><span>Overall rating</span>
          </div>
          <div className={stats?.no_reply ? 'warn' : ''}><b>{stats?.no_reply ?? '–'}</b><span>No reply</span></div>
          <div className={stats?.error ? 'bad' : ''}><b>{stats?.error ?? '–'}</b><span>Errors</span></div>
          <div className="ch-liked"><b>{stats?.liked ?? '–'}</b><span>Liked</span></div>
          <div className={stats?.disliked ? 'thumb' : ''}><b>{stats?.disliked ?? '–'}</b><span>Disliked</span></div>
        </div>}
        <button className="ch-button" onClick={() => signOut()}>Sign out</button>
      </header>

      {tab !== 'live' && <div className="ch-filters">
        {RANGES.map(([key, label, value]) => (
          <button key={key} className={`ch-button ${range === key ? 'on' : ''}`}
            onClick={() => goTo(() => { setRange(key); setDates(value()) })}>{label}</button>
        ))}
        <input type="date" aria-label="From date" value={dates[0]} onChange={e => setCustom(0, e.target.value)} />
        <span>to</span>
        <input type="date" aria-label="To date" value={dates[1]} onChange={e => setCustom(1, e.target.value)} />
        {tab === 'chats' && <label className="ch-attention">
          <input type="checkbox" checked={attention} onChange={e => goTo(() => setAttention(e.target.checked))} />
          Needs attention only
        </label>}
      </div>}

      {tab === 'live' && <MonitorLive load={load} onOpen={acno => { setLogFocus({ acno }); setTab('logs') }} />}
      {tab === 'logs' && <MonitorLogs load={load} dates={dates} tick={tick} focus={logFocus} />}

      {tab === 'chats' && <>
      {error && <div className="ch-error">{error}</div>}

      <div className={`ch-body ${selected ? 'has-selection' : ''}`}>
        <aside className="ch-list">
          <div className="ch-searchbar">
            <input className="ch-search" placeholder="Search account or message" aria-label="Search"
              value={search} onChange={e => goTo(() => setSearch(e.target.value))} />
            <button className="ch-button" disabled={!list?.accounts.length}
              onClick={() => setOpenIds(allOpen ? new Set() : new Set(list.accounts.map(idOf)))}>
              {allOpen ? 'Collapse all' : 'Expand all'}
            </button>
          </div>
          <div className="ch-items">
            {!list && !error && <p className="ch-empty">Loading…</p>}
            {list?.accounts.length === 0 && <p className="ch-empty">No chats for this filter.</p>}
            {list?.accounts.map(a => {
              const id = idOf(a)
              const expanded = openIds.has(id)
              return (
                <div key={id} className="ch-account">
                  <button className={`ch-item ${expanded ? 'on' : ''}`}
                    aria-expanded={expanded}
                    onClick={() => toggle(id)}>
                    <span className="ch-avatar">{initials(a.name)}</span>
                    <span className="ch-item-main">
                      <span className="ch-item-head"><b>{a.name}</b><time>{listTime(a.last_at)}</time></span>
                      <span className="ch-meta">
                        {a.acno} · {a.chats} chat{a.chats === 1 ? '' : 's'} · {a.questions} question{a.questions === 1 ? '' : 's'}
                        {Object.keys(FLAG_LABEL).filter(f => a[f]).map(f => (
                          <em key={f} className={`ch-flag ${f}`}>{a[f]} {FLAG_LABEL[f].toLowerCase()}</em>
                        ))}
                        {a.liked > 0 && <em className="ch-flag liked">👍 {a.liked}</em>}
                      </span>
                    </span>
                    <Score score={a.score} stars={a.stars} judged={a.judged} />
                    <span className={`ch-chevron ${expanded ? 'open' : ''}`} aria-hidden="true">›</span>
                  </button>
                  {expanded && a.conversations.map(c => (
                    <button key={c.session_id} className={`ch-chat ${c.session_id === selected ? 'on' : ''}`}
                      onClick={() => setSelected(c.session_id)}>
                      <span className="ch-item-head"><span className="ch-preview">{c.preview}</span><time>{listTime(c.last_at)}</time></span>
                      <span className="ch-meta">
                        {c.questions} question{c.questions === 1 ? '' : 's'}
                        {Object.keys(FLAG_LABEL).filter(f => c[f]).map(f => (
                          <em key={f} className={`ch-flag ${f}`}>{FLAG_LABEL[f]}</em>
                        ))}
                        {c.liked > 0 && <em className="ch-flag liked">👍 {c.liked}</em>}
                      </span>
                    </button>
                  ))}
                </div>
              )
            })}
          </div>
          {list && list.pages > 1 && (
            <div className="ch-pager">
              <button className="ch-button" disabled={list.page <= 1} onClick={() => setPage(list.page - 1)}>Previous</button>
              <span>Page {list.page} of {list.pages} · {list.total} accounts</span>
              <button className="ch-button" disabled={list.page >= list.pages} onClick={() => setPage(list.page + 1)}>Next</button>
            </div>
          )}
        </aside>

        <main className="ch-thread">
          {!open && <p className="ch-empty">{selected ? 'Opening…' : 'Select a chat to read it.'}</p>}
          {open && (
            <>
              <div className="ch-thread-head">
                <button className="ch-button ch-back" onClick={() => setSelected('')}>Back</button>
                <span className="ch-avatar">{initials(open.name)}</span>
                <div><b>{open.name}</b><span>{open.acno}</span></div>
                {account && <Score score={account.score} stars={account.stars} judged={account.judged} />}
                {open.messages.length > 0 && (
                  <button className="ch-button ch-headlog" onClick={() => viewLog(open.acno, open.messages[open.messages.length - 1].timestamp)}>Logs</button>
                )}
              </div>
              <div className="ch-messages">
                {open.messages.map((m, i) => {
                  const day = longDay(m.timestamp)
                  const newDay = i === 0 || day !== longDay(open.messages[i - 1].timestamp)
                  const customer = m.role === 'user'
                  return (
                    <div key={i} className="ch-row">
                      {newDay && <div className="ch-day">{day}</div>}
                      <div className={`ch-bubble ${customer ? 'customer' : 'agent'} ${m.flags.some(f => FLAG_LABEL[f]) ? 'flagged' : ''}`}>
                        <div className="ch-who">{customer ? 'Customer' : 'Orio Agent'}<time>{clock(m.timestamp)}</time></div>
                        {customer ? <div className="ch-text">{m.text}</div> : <MarkdownText>{m.text}</MarkdownText>}
                        {m.flags.filter(f => f !== 'disliked' && FLAG_LABEL[f]).map(f => <em key={f} className={`ch-flag ${f}`}>{FLAG_LABEL[f]}</em>)}
                        {m.feedback && (
                          <em className={`ch-flag ${m.feedback.rating === 'up' ? 'liked' : 'disliked'}`}>
                            {m.feedback.rating === 'up'
                              ? '👍 Customer liked this'
                              : `👎 Customer disliked this${m.feedback.reason ? ` · ${REASON_LABEL[m.feedback.reason] || m.feedback.reason}` : ''}`}
                          </em>
                        )}
                        {m.flags.some(f => FLAG_LABEL[f]) && (
                          <button className="ch-button ch-viewlog" onClick={() => viewLog(open.acno, m.timestamp)}>View log →</button>
                        )}
                      </div>
                    </div>
                  )
                })}
                <div ref={endRef} />
              </div>
            </>
          )}
        </main>
      </div>
      </>}
    </div>
  )
}
