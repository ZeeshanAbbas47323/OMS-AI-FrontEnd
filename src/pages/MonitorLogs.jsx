import { useEffect, useState } from 'react'

// The Logs tab of the chat monitor: accounts on the left, and for the chosen
// account its API requests or its chat and tool activity. Times arrive already
// in Pakistan time.
const NO_ACCOUNT = '-'
const DIRECTION = { ws_in: 'Customer', ws_out: 'Agent', tool: 'Tool' }

const pretty = text => {
  if (!text) return ''
  try { return JSON.stringify(JSON.parse(text), null, 2) } catch { return text }
}
const when = at => at.slice(5)

function Block({ title, text }) {
  if (!text) return null
  return (
    <div className="lg-block">
      <div className="lg-label">{title}</div>
      <pre>{pretty(text)}</pre>
    </div>
  )
}

function Detail({ id, load }) {
  const [row, setRow] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const abort = new AbortController()
    load(`logs/requests/${encodeURIComponent(id)}`, abort.signal)
      .then(data => { if (data) setRow(data) })
      .catch(err => { if (err.name !== 'AbortError') setFailed(true) })
    return () => abort.abort()
  }, [id, load])

  if (failed) return <div className="lg-detail ch-error">Could not load this request.</div>
  if (!row) return <div className="lg-detail">Loading…</div>
  return (
    <div className="lg-detail">
      <Block title="Error" text={row.error} />
      <Block title="Query" text={row.query} />
      <Block title={`Request body (${row.request_bytes ?? 0} bytes)`} text={row.request_body} />
      <Block title={`Response body (${row.response_bytes ?? 0} bytes)`} text={row.response_body} />
      <Block title="Request headers" text={row.request_headers} />
      <Block title="Response headers" text={row.response_headers} />
      {row.events.map(e => <Block key={e.id} title={`${when(e.at)} · ${e.type} · ${e.name}`} text={e.data} />)}
    </div>
  )
}

export default function MonitorLogs({ load, dates, errorsOnly, tick, initialAccount }) {
  const [search, setSearch] = useState('')
  const [accounts, setAccounts] = useState(null)
  const [selected, setSelected] = useState(initialAccount || '')
  const [view, setView] = useState('requests')
  const [text, setText] = useState('')
  const [page, setPage] = useState(null)
  const [openId, setOpenId] = useState('')
  const [error, setError] = useState('')
  const [from, to] = dates
  // Rows are tagged with what they were loaded for: a request row and a chat
  // row have different fields, so one view must never draw the other's rows.
  const source = `${selected}|${view}`
  const rows = page?.source === source ? page.rows : null
  const next = rows ? page.next : null

  useEffect(() => {
    const abort = new AbortController()
    const query = new URLSearchParams({ date_from: from, date_to: to, search, errors: String(errorsOnly) })
    const timer = setTimeout(() => {
      load(`logs/accounts?${query}`, abort.signal)
        .then(data => { if (data) { setAccounts(data.accounts); setError('') } })
        .catch(err => { if (err.name !== 'AbortError') setError('Could not load logs.') })
    }, 250)
    return () => { clearTimeout(timer); abort.abort() }
  }, [from, to, search, errorsOnly, tick, load])

  const query = before => new URLSearchParams({
    acno: selected, date_from: from, date_to: to, search: text,
    errors: String(errorsOnly), ...(before ? { before: String(before) } : {}),
  })

  // The newest page again on every filter change. It is not refreshed on a
  // timer, so an opened row stays where it is while being read.
  useEffect(() => {
    if (!selected) return
    const abort = new AbortController()
    setPage(null)
    setOpenId('')
    const timer = setTimeout(() => {
      load(`logs/${view}?${query()}`, abort.signal)
        .then(data => { if (data) { setPage({ source, rows: data.rows, next: data.next_before }); setError('') } })
        .catch(err => { if (err.name !== 'AbortError') setError('Could not load logs.') })
    }, 250)
    return () => { clearTimeout(timer); abort.abort() }
  }, [selected, view, text, from, to, errorsOnly, load])

  const more = () => load(`logs/${view}?${query(next)}`)
    .then(data => {
      if (data) setPage(old => (old?.source === source
        ? { source, rows: [...old.rows, ...data.rows], next: data.next_before }
        : old))
    })
    .catch(() => setError('Could not load more.'))

  const account = accounts?.find(a => a.acno === selected)
  const toggle = id => setOpenId(old => (old === id ? '' : id))

  return (
    <>
      {error && <div className="ch-error">{error}</div>}
      <div className={`ch-body ${selected ? 'has-selection' : ''}`}>
        <aside className="ch-list">
          <div className="ch-searchbar">
            <input className="ch-search" placeholder="Search account" aria-label="Search account"
              value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div className="ch-items">
            {!accounts && !error && <p className="ch-empty">Loading…</p>}
            {accounts?.length === 0 && <p className="ch-empty">No logs for this filter.</p>}
            {accounts?.map(a => (
              <button key={a.acno} className={`ch-item ${a.acno === selected ? 'on' : ''}`}
                onClick={() => setSelected(a.acno)}>
                <span className="ch-item-main">
                  <span className="ch-item-head"><b>{a.name}</b><time>{when(a.last_at)}</time></span>
                  <span className="ch-meta">
                    {a.acno !== NO_ACCOUNT && `${a.acno} · `}{a.requests} requests · {a.messages} messages · {a.tools} tools
                    {a.errors > 0 && <em className="ch-flag">{a.errors} failed</em>}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </aside>

        <main className="ch-thread">
          {!selected && <p className="ch-empty">Select an account to see its logs.</p>}
          {selected && (
            <>
              <div className="ch-thread-head lg-head">
                <button className="ch-button ch-back" onClick={() => setSelected('')}>Back</button>
                <div><b>{account?.name ?? selected}</b><span>{selected === NO_ACCOUNT ? '' : selected}</span></div>
                <button className={`ch-button ${view === 'requests' ? 'on' : ''}`} onClick={() => setView('requests')}>Requests</button>
                <button className={`ch-button ${view === 'activity' ? 'on' : ''}`} onClick={() => setView('activity')}>Chat &amp; tools</button>
                <input className="ch-search" placeholder={view === 'requests' ? 'Search path, IP or body' : 'Search messages and tools'}
                  aria-label="Search logs" value={text} onChange={e => setText(e.target.value)} />
              </div>
              <div className="lg-rows">
                {!rows && !error && <p className="ch-empty">Loading…</p>}
                {rows?.length === 0 && <p className="ch-empty">Nothing here for this filter.</p>}
                {rows?.map(r => view === 'requests' ? (
                  <div key={r.id} className={`lg-row ${r.failed ? 'failed' : ''}`}>
                    <button className="lg-line" aria-expanded={openId === r.id} onClick={() => toggle(r.id)}>
                      <time>{when(r.at)}</time>
                      <b>{r.method}</b>
                      <span className="lg-path">{r.path}</span>
                      <em>{r.status}</em>
                      <span>{r.duration_ms} ms</span>
                      <span>{r.ip}</span>
                    </button>
                    {openId === r.id && <Detail id={r.id} load={load} />}
                  </div>
                ) : (
                  <div key={r.id} className="lg-row">
                    <button className="lg-line" aria-expanded={openId === r.id} onClick={() => toggle(r.id)}>
                      <time>{when(r.at)}</time>
                      <b>{DIRECTION[r.type]}</b>
                      <span className="lg-path">{r.name} · {r.data.slice(0, 160)}</span>
                    </button>
                    {openId === r.id && <div className="lg-detail"><Block title={r.name} text={r.data} /></div>}
                  </div>
                ))}
                {rows && next && <button className="ch-button lg-more" onClick={more}>Load older</button>}
              </div>
            </>
          )}
        </main>
      </div>
    </>
  )
}
