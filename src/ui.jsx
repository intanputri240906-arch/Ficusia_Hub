import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { img } from './data'
import AiBadge from './components/AiBadge'

export const Ctx = createContext(null)
export const useStore = () => useContext(Ctx)

export function useHash() {
  const get = () => location.hash.replace(/^#/, '') || '/'
  const [p, setP] = useState(get)
  useEffect(() => {
    const f = () => { setP(get()); window.scrollTo(0, 0) }
    addEventListener('hashchange', f); return () => removeEventListener('hashchange', f)
  }, [])
  return p
}
export const go = (p) => { location.hash = p }
export const replace = (p) => location.replace('#' + p)
export const L = ({ to, children, ...r }) => <a href={'#' + to} {...r}>{children}</a>
export function Redirect({ to }) { useEffect(() => { replace(to) }, [to]); return null }
/** Only allow in-app paths as a post-login destination. */
export const safeNext = (n) => (typeof n === 'string' && /^\/[^/\\]/.test(n) ? n : '')

const EMPTY = { creators: [], works: [], jobs: [], exp: {}, reqs: [], reports: [] }

export function Provider({ children }) {
  const [data, setData] = useState(EMPTY)
  const [user, setUser] = useState(null) // {id, role, name, email}
  const [ready, setReady] = useState(false)
  const [fail, setFail] = useState('')
  const [toast, setToast] = useState('')
  const timer = useRef(0)
  const say = useCallback((m) => { setToast(m); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 3000) }, [])
  const refresh = useCallback(async () => setData(await api('GET', '/data')), [])

  const boot = useCallback(async () => {
    setFail('')
    try { const [m, d] = await Promise.all([api('GET', '/me'), api('GET', '/data')]); setUser(m.user); setData(d) }
    catch (e) { setFail(e.message) }
    setReady(true)
  }, [])
  useEffect(() => { boot() }, [boot])

  /** Call the API, then reload data. Errors become a toast and the result is null. */
  const act = async (method, path, body, ok) => {
    try {
      const r = await api(method, path, body); await refresh().catch(() => {})
      if (ok) say(ok)
      return r ?? true
    } catch (e) {
      if (e.status === 401) { setUser(null); refresh().catch(() => {}); say('Your session has expired. Please log in again.') }
      else say(e.message)
      return null
    }
  }
  const authenticate = async (path, body) => { const r = await api('POST', path, body); setUser(r.user); await refresh(); return r.user }
  const login = (email, password, remember) => authenticate('/auth/login', { email, password, remember })
  const register = (body) => authenticate('/auth/register', body)
  const logout = async () => { try { await api('POST', '/auth/logout') } catch { /* already out */ } setUser(null); await refresh().catch(() => {}); say('You have been logged out') }

  const creator = (id) => data.creators.find((c) => c.id === id)
  const me = user?.role === 'creator' ? creator(user.id) : null
  const v = { ...data, user, setUser, ready, fail, boot, say, act, login, register, logout, creator, me, refresh }
  return <Ctx.Provider value={v}>{children}{toast && <div className="toast" role="status">{toast}</div>}</Ctx.Provider>
}

export const timeAgo = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (isNaN(s)) return ''
  if (s < 60) return 'Just now'
  const m = s / 60, hr = m / 60, d = hr / 24
  if (m < 60) return `${Math.floor(m)} min ago`
  if (hr < 24) return `${Math.floor(hr)} hour${Math.floor(hr) > 1 ? 's' : ''} ago`
  if (d < 30) return `${Math.floor(d)} day${Math.floor(d) > 1 ? 's' : ''} ago`
  return new Date(iso).toLocaleDateString('en-GB')
}
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export const initials = (n = '') => n.split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase()
export const Avatar = ({ c, cls = '' }) => c?.avatar
  ? <img className={'av ' + cls} src={c.avatar} alt={c.name} />
  : <span className={'av ' + cls} aria-hidden>{initials(c?.name)}</span>
export const Badge = ({ b }) => <span className={'badge ' + b}>{b}</span>
export const Status = ({ s }) => <span className={'st ' + s}>{s}</span>
export const fmt = (d) => { const x = new Date(d); return isNaN(x) ? d : `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}` }
export const workSrc = (w, t) => w.url || (w.file ? img(w.file, t) : undefined)

export function WorkCard({ w, to }) {
  const { creator } = useStore()
  const c = creator(w.creator)
  return (
    <L to={to || `/works/${w.id}`} className="card">
      <div className="thumb"><img src={workSrc(w, true)} alt={w.title} loading="lazy" /><AiBadge ai={w.ai} /></div>
      <div className="cap">
        <b>{w.title}</b>
        <div className="meta"><span>by {c?.name}</span><span>♥ {w.likes} · ✎ {w.comments.length}</span></div>
        {c && <Badge b={c.badge} />}
      </div>
    </L>
  )
}
export const JobLogo = ({ j }) => {
  const cols = ['#13aff0', '#3ecf8e', '#f5b942', '#c792ea', '#ff8a65']
  return <span className="logo-sq" style={{ background: cols[(j.company.length) % 5] }}>{j.company[0]}</span>
}
export function Pager({ page, pages, set }) {
  if (pages < 2) return null
  return <div className="pager">
    <button aria-label="Previous page" onClick={() => set(Math.max(1, page - 1))}>‹</button>
    {Array.from({ length: pages }, (_, i) => <button key={i} className={page === i + 1 ? 'on' : ''} onClick={() => set(i + 1)}>{i + 1}</button>)}
    <button aria-label="Next page" onClick={() => set(Math.min(pages, page + 1))}>›</button>
  </div>
}
export function Modal({ children, onClose }) {
  useEffect(() => { const f = (e) => e.key === 'Escape' && onClose(); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [onClose])
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal" role="dialog" aria-modal="true">{children}</div></div>
}
export function Confirm({ title, text, ok = 'Delete', onOk, onClose }) {
  return <Modal onClose={onClose}><h3>{title}</h3><p className="muted" style={{ margin: '8px 0 18px' }}>{text}</p>
    <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn dan" onClick={() => { onOk(); onClose() }}>{ok}</button></div></Modal>
}
export const Field = ({ label, err, hint, children }) => <label className="field"><span>{label}</span>{children}{err && <div className="err">{err}</div>}{hint && <div className="hint">{hint}</div>}</label>

export function download(name, rows) {
  const safe = (x) => { const t = String(x); return /^[=+\-@\t\r]/.test(t) ? "'" + t : t }
  const csv = rows.map((r) => r.map((x) => `"${safe(x).replace(/"/g, '""')}"`).join(',')).join('\n')
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name; a.click()
}

export function PasswordPanel() {
  const { say } = useStore()
  const [f, setF] = useState({ current: '', next: '', again: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setErr('') }
  const submit = async (e) => {
    e.preventDefault()
    if (f.next.length < 8) return setErr('New password must be at least 8 characters.')
    if (f.next !== f.again) return setErr('New passwords do not match.')
    setBusy(true)
    try { await api('POST', '/auth/password', { current: f.current, next: f.next }); setF({ current: '', next: '', again: '' }); say('Password updated') } catch (x) { setErr(x.message) }
    setBusy(false)
  }
  return <form className="panel" onSubmit={submit}><h3>Change Password</h3>
    <Field label="Current password"><input type="password" value={f.current} onChange={set('current')} autoComplete="current-password" /></Field>
    <Field label="New password" hint="At least 8 characters"><input type="password" value={f.next} onChange={set('next')} autoComplete="new-password" /></Field>
    <Field label="Repeat new password"><input type="password" value={f.again} onChange={set('again')} autoComplete="new-password" /></Field>
    {err && <div className="err" role="alert" style={{ marginBottom: 10 }}>{err}</div>}
    <button className="btn pri" disabled={busy || !f.current}>{busy ? 'Saving…' : 'Update password'}</button></form>
}
