import { useEffect, useState } from 'react'

// What the system is doing right now: who has the chat open, what they asked,
// which tool is running, and the last five minutes of activity.
const REFRESH_MS = 3000
const duration = s => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`)

export default function MonitorLive({ load, onOpen }) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const abort = new AbortController()
    let timer
    // The next call waits for this one, so a slow server is not piled onto.
    const poll = () => load('logs/live', abort.signal)
      .then(next => { if (next) { setData(next); setFailed(false) } })
      .catch(err => { if (err.name !== 'AbortError') setFailed(true) })
      .finally(() => { if (!abort.signal.aborted) timer = setTimeout(poll, REFRESH_MS) })
    poll()
    return () => { abort.abort(); clearTimeout(timer) }
  }, [load])

  if (!data) return <p className="ch-empty">{failed ? 'Could not load the live view.' : 'Loading…'}</p>

  const answering = data.chats.filter(c => c.question).length
  const who = item => (
    <button className="lv-who" onClick={() => onOpen(item.acno)} title="Open this account's logs">
      <b>{item.name}</b><span>{item.acno === '-' ? item.ip : item.acno}</span>
    </button>
  )

  return (
    <div className="lv-page">
      <div className="ch-stats">
        <div><b>{data.active_accounts}</b><span>Active (5 min)</span></div>
        <div><b>{data.chats.length}</b><span>Chats open</span></div>
        <div><b>{answering}</b><span>Being answered</span></div>
        <div><b>{data.working.length}</b><span>Requests running</span></div>
      </div>
      <p className={failed ? 'ch-error' : 'lv-updated'}>
        {failed ? `Lost contact. Last update ${data.at}` : `Updated ${data.at} · refreshes every ${REFRESH_MS / 1000} seconds`}
      </p>

      <div className="lv-columns">
        <section className="lv-card">
          <h2>Right now</h2>
          <div className="lv-list">
            {!data.chats.length && !data.working.length && <p className="ch-empty">Nobody is connected.</p>}
            {data.working.map(w => (
              <div key={w.id} className="lv-item busy">
                {who(w)}
                <span className="lv-what">{w.what}{w.tool && ` · tool: ${w.tool}`}</span>
                <time>{duration(w.seconds)}</time>
              </div>
            ))}
            {data.chats.map(c => (
              <div key={c.id} className={`lv-item ${c.question ? 'busy' : ''}`}>
                {who(c)}
                <span className="lv-what">
                  {c.question ? `Asked: ${c.question}` : 'Chat open, waiting for the customer'}
                  {c.tool && <em className="ch-flag liked">running {c.tool}</em>}
                </span>
                <time>{c.question ? `answering ${duration(c.answering_seconds)}` : duration(c.connected_seconds)}</time>
              </div>
            ))}
          </div>
        </section>

        <section className="lv-card">
          <h2>Last 5 minutes</h2>
          <div className="lv-list">
            {!data.feed.length && <p className="ch-empty">Nothing yet.</p>}
            {data.feed.map((f, i) => (
              <div key={`${f.at}-${i}`} className={`lv-item ${f.failed ? 'failed' : ''}`}>
                {who(f)}
                <span className="lv-what">{f.what}</span>
                <time>{f.at.slice(11)}</time>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
