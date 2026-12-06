import { useEffect, useState } from 'react'
import { api } from '../api'
import './ai-detect.css'

const TEXT = {
  clean: 'No AI marker found',
  maybe: 'Possibly AI-generated',
  ai: 'AI-generated work detected',
}

/** Pemeriksaan AI di form Upload: otomatis saat file karya dipilih + deklarasi dari kreator. */
export default function AiCheckPanel({ url }) {
  const [r, setR] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false)

  useEffect(() => {
    let off = false
    setR(null); setErr('')
    api('GET', '/ai-scan?url=' + encodeURIComponent(url)).then((x) => !off && setR(x)).catch((e) => !off && setErr(e.message))
    return () => { off = true }
  }, [url])

  const declare = async (declared) => {
    const prev = r
    setR({ ...r, declared }); setBusy(true) // langsung tampil, lalu disimpan di server
    try { setR(await api('POST', '/ai-scan/declare', { url, declared })) } catch (e) { setR(prev); setErr(e.message) }
    setBusy(false)
  }

  if (err && !r) return <div className="ai-box"><h4>AI check</h4><p className="small muted">The file could not be checked right now ({err}). You can still declare below if this work used AI.</p></div>
  if (!r) return <div className="ai-box"><h4>AI check</h4><p className="small muted">Checking your file…</p></div>
  const block = r.policy === 'block'
  return <div className={'ai-box ' + r.status}>
    <h4>AI check <span className={'ai-state ' + r.status}>{TEXT[r.status]}</span>{r.declared && <span className="ai-state maybe">Declared as AI-assisted</span>}</h4>
    {r.reasons.length > 0 && <ul>{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
    {r.notes.map((x) => <p className="small muted" key={x}>{x}</p>)}
    <label className="chk" style={{ marginTop: 10 }}>
      <input type="checkbox" checked={r.declared} disabled={busy} onChange={(e) => declare(e.target.checked)} />
      <span>This work was made with AI assistance</span>
    </label>
    {r.status === 'ai' && !r.declared && !block && <p className="small" style={{ color: 'var(--warn)' }}>To publish this work, tick the box above. It will be shown with an “AI-Assisted” label. You can also save it as a draft.</p>}
    {block && (r.status === 'ai' || r.declared) && <p className="small" style={{ color: 'var(--bad)' }}>AI-generated works cannot be published on this platform. You can save it as a draft or choose a different file.</p>}
  </div>
}
