import { useEffect, useRef, useState } from 'react'

// The Logs tab of the chat monitor. An overview says what keeps failing and
// why; an account shows one timeline of what it did, in plain words. The raw
// request is a click further. Times arrive already in Pakistan time.
const NO_ACCOUNT = '-'
const pktDay = seconds => new Date(seconds * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })
const pktTime = seconds => new Date(seconds * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const SHOW = [['all', 'Everything'], ['problems', 'Problems'], ['chat', 'Chat'], ['signin', 'Sign in'], ['account', 'Accounts']]

const parsed = text => {
  try { return JSON.parse(text) } catch { return null }
}
const pretty = text => {
  if (!text) return ''
  const data = parsed(text)
  return data && typeof data === 'object' ? JSON.stringify(data, null, 2) : text
}
const clockOf = at => at.slice(11)
const dayOf = at => new Date(`${at.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const took = ms => (ms == null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// The same thing again and again (the chat reopening, a retry) is one line.
function fold(rows) {
  const out = []
  for (const row of rows) {
    const last = out[out.length - 1]
    const same = last && row.kind === 'request' && last.row.title === row.title &&
      last.row.failed === row.failed && last.row.note === row.note && last.row.at.slice(0, 10) === row.at.slice(0, 10)
    if (same) last.items.push(row)
    else out.push({ key: row.key, row, items: [row] })
  }
  return out
}

function Copy({ text }) {
  const [done, setDone] = useState(false)
  return (
    <button className="ch-button lg-copy" onClick={e => {
      e.preventDefault()
      navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) })
    }}>{done ? 'Copied' : 'Copy'}</button>
  )
}

function Section({ title, text, open }) {
  if (!text) return null
  const shown = pretty(text)
  return (
    <details className="lg-section" open={open}>
      <summary>{title}<Copy text={shown} /></summary>
      <pre>{shown}</pre>
    </details>
  )
}

function RequestDetail({ item, load }) {
  const [row, setRow] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const abort = new AbortController()
    load(`logs/requests/${encodeURIComponent(item.id)}`, abort.signal)
      .then(data => { if (data) setRow(data) })
      .catch(err => { if (err.name !== 'AbortError') setFailed(true) })
    return () => abort.abort()
  }, [item.id, load])

  if (failed) return <div className="lg-detail ch-error">Could not load this request.</div>
  if (!row) return <div className="lg-detail">Loading…</div>
  return (
    <div className="lg-detail">
      <dl className="lg-facts">
        <dt>Result</dt>
        <dd className={item.failed ? 'bad' : 'good'}>{item.failed ? `Failed: ${item.note}` : 'Worked'} (status {row.status})</dd>
        <dt>When</dt><dd>{row.at} · took {took(row.duration_ms)}</dd>
        <dt>From</dt><dd>{row.ip}</dd>
        <dt>Address</dt><dd>{row.method} {row.path}{row.query && `?${row.query}`}</dd>
      </dl>
      <Section title="What was sent" text={row.request_body} open={item.failed} />
      <Section title="What we replied" text={row.response_body} open={item.failed} />
      <Section title="Crash details" text={row.error} open />
      <Section title="Headers received" text={row.request_headers} />
      <Section title="Headers sent" text={row.response_headers} />
      {row.events.length > 0 && (
        <Section title={`Steps inside (${row.events.length})`}
          text={row.events.map(e => `${clockOf(e.at)}  ${e.type}  ${e.name}\n${e.data}`).join('\n\n')} />
      )}
    </div>
  )
}

function EventDetail({ item }) {
  if (item.kind === 'tool') {
    const data = parsed(item.data)
    return (
      <div className="lg-detail">
        <Section title="Asked the tool for" text={data ? JSON.stringify(data.input) : ''} open />
        <Section title={`Tool answered${data?.ms != null ? ` in ${took(data.ms)}` : ''}`}
          text={data ? JSON.stringify(data.result) : item.data} open />
      </div>
    )
  }
  return (
    <div className="lg-detail">
      <div className="lg-message">{item.note}</div>
      <Section title="Raw message" text={item.data} />
    </div>
  )
}

// The rows that belong to a chat message sent at `mark`: its question, the
// tools run for it and the reply.
const isMarked = (row, mark) => !!mark && row.ts > mark - 90 && row.ts < mark + 30

function Timeline({ rows, load, mark }) {
  const [openKey, setOpenKey] = useState('')
  const [unfolded, setUnfolded] = useState(() => new Set())
  const firstMarked = useRef(null)
  useEffect(() => { firstMarked.current?.scrollIntoView({ block: 'center' }) }, [])
  const groups = fold(rows).flatMap(g => (unfolded.has(g.key) ? g.items.map(row => ({ key: row.key, row, items: [row] })) : [g]))

  const scrollTo = groups.findIndex(g => g.items.some(r => isMarked(r, mark)))

  return groups.map((g, i) => {
    const { row } = g
    const newDay = i === 0 || row.at.slice(0, 10) !== groups[i - 1].row.at.slice(0, 10)
    const open = openKey === row.key
    return (
      <div key={g.key} ref={i === scrollTo ? firstMarked : null}>
        {newDay && <div className="ch-day lg-day">{dayOf(row.at)}</div>}
        <div className={`lg-row ${row.failed ? 'failed' : ''} ${g.items.some(r => isMarked(r, mark)) ? 'marked' : ''}`}>
          <button className="lg-line" aria-expanded={open} onClick={() => setOpenKey(open ? '' : row.key)}>
            <time>{clockOf(row.at)}</time>
            <i className={`lg-dot ${row.failed ? 'failed' : row.kind}`} />
            <span className="lg-what">
              <b>{row.title}</b>
              {row.note && <span>{row.note}</span>}
            </span>
            {g.items.length > 1 && (
              <span className="lg-times" role="button" title="Show each one"
                onClick={e => { e.stopPropagation(); setUnfolded(old => new Set(old).add(g.key)) }}>
                ×{g.items.length}
              </span>
            )}
            {row.ms != null && <small>{took(row.ms)}</small>}
          </button>
          {open && (row.kind === 'request' ? <RequestDetail item={row} load={load} /> : <EventDetail item={row} />)}
        </div>
      </div>
    )
  })
}

function Overview({ data, onPick }) {
  const max = Math.max(1, ...data.busy.map(b => b.total))
  const rate = data.requests ? Math.round(100 * (data.requests - data.failed) / data.requests) : null
  return (
    <div className="lg-overview">
      <div className="ch-stats">
        <div><b>{data.accounts}</b><span>Accounts active</span></div>
        <div><b>{data.questions}</b><span>Questions asked</span></div>
        <div><b>{data.tools}</b><span>Tools run</span></div>
        <div><b>{data.requests}</b><span>Requests</span></div>
        <div className={data.failed ? 'bad' : ''}><b>{data.failed}</b><span>Failed</span></div>
        <div><b>{rate == null ? '–' : `${rate}%`}</b><span>Worked</span></div>
      </div>

      {data.busy.length > 1 && (
        <section className="lg-card">
          <h2>When it was busy <span>red part = failed</span></h2>
          <div className="lg-chart">
            {data.busy.map(b => (
              <div key={b.slot} className="lg-bar" title={`${b.slot.length > 10 ? `${b.slot.slice(5)}:00` : b.slot}\n${plural(b.total, 'request')}, ${b.failed} failed`}>
                <div style={{ height: `${100 * b.total / max}%` }}>
                  <i style={{ height: `${100 * b.failed / b.total}%` }} />
                </div>
                <span>{b.slot.length > 10 ? b.slot.slice(11) : b.slot.slice(8)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="lg-card">
        <h2>What keeps failing</h2>
        {!data.problems.length && <p className="ch-empty">Nothing failed in this period.</p>}
        {data.problems.map(p => (
          <div key={`${p.title}|${p.reason}`} className="lg-problem">
            <b className="lg-count">{p.count}×</b>
            <div>
              <strong>{p.title}</strong>
              <span>{p.reason}</span>
              <div className="lg-chips">
                {p.accounts.map(a => <button key={a.acno} className="ch-button" onClick={() => onPick(a.acno)}>{a.name}</button>)}
                {p.account_count > p.accounts.length && <small>+{p.account_count - p.accounts.length} more</small>}
              </div>
            </div>
            <time>last {p.last_at.slice(5, 16)}</time>
          </div>
        ))}
      </section>
    </div>
  )
}

export default function MonitorLogs({ load, dates, tick, focus }) {
  const [search, setSearch] = useState('')
  const [accounts, setAccounts] = useState(null)
  const [overview, setOverview] = useState(null)
  const [selected, setSelected] = useState(focus?.acno || '')
  const [anchor, setAnchor] = useState(focus?.time || null)
  const [datesAtOpen] = useState(() => dates.join())
  const [show, setShow] = useState('all')
  const [text, setText] = useState('')
  const [page, setPage] = useState(null)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [from, to] = dates
  // Opened from a chat message: show its own day up to just after it, whatever
  // the date filter says, until the filter or the account is changed.
  const mark = anchor && dates.join() === datesAtOpen ? anchor : null

  useEffect(() => {
    const abort = new AbortController()
    const query = new URLSearchParams({ date_from: from, date_to: to, search })
    const failed = err => { if (err.name !== 'AbortError') setError('Could not load logs.') }
    const timer = setTimeout(() => {
      load(`logs/accounts?${query}`, abort.signal)
        .then(data => { if (data) { setAccounts(data.accounts); setError('') } })
        .catch(failed)
      load(`logs/overview?${new URLSearchParams({ date_from: from, date_to: to })}`, abort.signal)
        .then(data => { if (data) setOverview(data) })
        .catch(failed)
    }, 250)
    return () => { clearTimeout(timer); abort.abort() }
  }, [from, to, search, tick, reload, load])

  const query = before => new URLSearchParams({
    acno: selected, date_from: mark ? pktDay(mark) : from, date_to: mark ? pktDay(mark) : to, search: text, show,
    ...(before || mark ? { before: String(before || mark + 180) } : {}),
  })
  // Rows are tagged with what they were loaded for, so a slow reply for one
  // account is never drawn under another.
  const source = `${selected}|${show}|${mark || ''}`
  const rows = page?.source === source ? page.rows : null
  const next = rows ? page.next : null

  // Not refreshed on a timer, so an opened row stays put while being read.
  useEffect(() => {
    if (!selected) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      load(`logs/timeline?${query()}`, abort.signal)
        .then(data => { if (data) { setPage({ source, rows: data.rows, next: data.next_before }); setError('') } })
        .catch(err => { if (err.name !== 'AbortError') setError('Could not load logs.') })
    }, 250)
    return () => { clearTimeout(timer); abort.abort() }
  }, [selected, show, text, from, to, mark, reload, load])

  const more = () => load(`logs/timeline?${query(next)}`)
    .then(data => {
      if (data) setPage(old => (old?.source === source
        ? { source, rows: [...old.rows, ...data.rows], next: data.next_before }
        : old))
    })
    .catch(() => setError('Could not load more.'))

  const account = accounts?.find(a => a.acno === selected)
  const pick = acno => { setText(''); setShow('all'); setAnchor(null); setSelected(acno) }

  return (
    <>
      {error && <div className="ch-error">{error}</div>}
      <div className={`ch-body ${selected ? 'has-selection' : ''}`}>
        <aside className="ch-list">
          <div className="ch-searchbar">
            <input className="ch-search" placeholder="Search account" aria-label="Search account"
              value={search} onChange={e => setSearch(e.target.value)} />
            <button className="ch-button" onClick={() => setReload(n => n + 1)}>Refresh</button>
          </div>
          <div className="ch-items">
            <button className={`ch-item lg-all ${selected ? '' : 'on'}`} onClick={() => pick('')}>
              <b>Overview</b><span className="ch-meta">All accounts</span>
            </button>
            {!accounts && !error && <p className="ch-empty">Loading…</p>}
            {accounts?.length === 0 && <p className="ch-empty">No logs for this filter.</p>}
            {accounts?.map(a => (
              <button key={a.acno} className={`ch-item ${a.acno === selected ? 'on' : ''}`} onClick={() => pick(a.acno)}>
                <span className="ch-item-main">
                  <span className="ch-item-head"><b>{a.name}</b><time>{a.last_at.slice(11, 16)}</time></span>
                  <span className="ch-meta">
                    {a.acno !== NO_ACCOUNT && a.acno !== a.name && `${a.acno} · `}
                    {a.messages > 0 ? plural(a.messages, 'question') : plural(a.requests, 'request')}
                    {a.errors > 0 && <em className="ch-flag">{a.errors} failed</em>}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </aside>

        <main className="ch-thread">
          {!selected && (overview
            ? <Overview data={overview} onPick={pick} />
            : <p className="ch-empty">Loading…</p>)}
          {selected && (
            <>
              <div className="ch-thread-head lg-head">
                <button className="ch-button ch-back" onClick={() => setSelected('')}>Back</button>
                <div>
                  <b>{account?.name ?? selected}</b>
                  <span>{selected === NO_ACCOUNT ? 'Requests we could not tie to an account' : selected}
                    {account && ` · ${plural(account.requests, 'request')} · ${plural(account.messages, 'question')} · ${account.errors} failed`}</span>
                </div>
                <div className="lg-filters">
                  {SHOW.map(([key, label]) => (
                    <button key={key} className={`ch-button ${show === key ? 'on' : ''}`} onClick={() => setShow(key)}>{label}</button>
                  ))}
                </div>
                <input className="ch-search" placeholder="Search words, order number, IP…" aria-label="Search logs"
                  value={text} onChange={e => setText(e.target.value)} />
              </div>
              {mark && (
                <div className="lg-banner">
                  <span>Showing the log around <b>{pktTime(mark)}</b>. The lines of that message are outlined.</span>
                  <button className="ch-button" onClick={() => setAnchor(null)}>Show latest</button>
                </div>
              )}
              <div className="lg-rows">
                {!rows && !error && <p className="ch-empty">Loading…</p>}
                {rows?.length === 0 && <p className="ch-empty">{mark ? 'No log for that time. Logging started on 14 December 2026 at about 1:10 pm.' : 'Nothing here for this filter.'}</p>}
                {rows && <Timeline key={source} rows={rows} load={load} mark={mark} />}
                {next && <button className="ch-button lg-more" onClick={more}>Load older</button>}
              </div>
            </>
          )}
        </main>
      </div>
    </>
  )
}
