import { useState } from 'react'
import { useStore, L, replace, Field, safeNext } from '../ui'
import { PROGRAMS } from '../data'

const q = () => new URLSearchParams(location.hash.split('?')[1] || '')
const home = (u) => (u.role === 'admin' ? '/admin' : '/creator')
/** Where to land after login: the page the person wanted, if their role may open it. */
const dest = (u, next) => {
  const n = safeNext(next)
  if (!n) return home(u)
  if (n.startsWith('/admin') && u.role !== 'admin') return home(u)
  if (n.startsWith('/creator') && u.role !== 'creator') return home(u)
  return n
}
const strength = (p) => {
  const n = [p.length >= 8, p.length >= 12, /[a-z]/.test(p) && /[A-Z]/.test(p), /\d/.test(p), /[^A-Za-z0-9]/.test(p)].filter(Boolean).length
  return p ? ['Too weak', 'Weak', 'Okay', 'Good', 'Strong', 'Strong'][n] : ''
}

/* ---------------------------------------------------------------- Login */
export function Login({ guard, next }) {
  const { login, say } = useStore()
  const [f, setF] = useState({ email: '', password: '', remember: true })
  const [show, setShow] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setErr('') }
  const submit = async (e) => {
    e.preventDefault()
    if (!f.email.trim() || !f.password) return setErr('Enter your email and password.')
    setBusy(true)
    try { const u = await login(f.email.trim(), f.password, f.remember); say(`Welcome back, ${u.name.split(' ')[0]}`); replace(dest(u, next || q().get('next'))) }
    catch (x) { setErr(x.message); setBusy(false) }
  }
  return <div className="wrap">
    {guard && <div className="note" style={{ marginTop: 22 }}><b>Login required.</b> This area is only for {guard === 'admin' ? 'admins' : 'creators'}. Please log in to continue.</div>}
    <form className="panel auth-one" onSubmit={submit} noValidate>
      <h1 style={{ marginBottom: 4 }}>Log In</h1>
      <p className="muted small" style={{ marginBottom: 18 }}>Welcome back to Ficusia Hub.</p>
      <Field label="Email"><input type="email" value={f.email} onChange={set('email')} placeholder="name@email.com" autoComplete="username" autoFocus /></Field>
      <Field label="Password"><div className="row" style={{ gap: 6 }}>
        <input type={show ? 'text' : 'password'} value={f.password} onChange={set('password')} autoComplete="current-password" />
        <button type="button" className="btn sm" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div></Field>
      <div className="row between small" style={{ marginBottom: 14 }}>
        <label className="chk"><input type="checkbox" checked={f.remember} onChange={set('remember')} />Remember me</label>
        <button type="button" className="small linkbtn" onClick={() => say('Password reset is handled by an admin. Please contact them.')}>Forgot password?</button>
      </div>
      {err && <div className="err" style={{ marginBottom: 10 }} role="alert">{err}</div>}
      <button className="btn pri blk" disabled={busy}>{busy ? 'Logging in…' : 'Log In'}</button>
      <p className="small muted" style={{ textAlign: 'center', marginTop: 18 }}>New here? <L to="/register" style={{ fontWeight: 700, color: 'var(--acc)' }}>Create a creator account</L></p>
      <p className="small muted" style={{ textAlign: 'center', marginTop: 8 }}>Just browsing? <L to="/" style={{ fontWeight: 700, color: 'var(--tx)' }}>Continue as guest →</L></p>
    </form>
  </div>
}

/* ------------------------------------------------------------- Register */
export function Register() {
  const { register, say } = useStore()
  const [s, setS] = useState({ name: '', email: '', prog: '', status: 'Student', password: '', pw2: '', terms: false })
  const [tried, setTried] = useState(false), [srv, setSrv] = useState(''), [busy, setBusy] = useState(false), [show, setShow] = useState(false)
  const set = (k) => (e) => { setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setSrv('') }
  const errs = {
    name: s.name.trim().length < 2 && 'Full name is required',
    email: !s.email ? 'Email is required' : !/^\S+@\S+\.\S{2,}$/.test(s.email) && 'Invalid email format',
    prog: !s.prog && 'Select your study program',
    password: s.password.length < 8 && 'Use at least 8 characters',
    pw2: s.pw2 !== s.password && 'Passwords do not match',
    terms: !s.terms && 'Please accept the Terms & Conditions',
  }
  const E = (k) => tried && errs[k]
  const submit = async (e) => {
    e.preventDefault(); setTried(true)
    if (Object.values(errs).some(Boolean)) return
    setBusy(true)
    try { await register({ name: s.name, email: s.email, prog: s.prog, status: s.status, password: s.password, terms: s.terms }); say('Account created. Welcome to Ficusia Hub!'); replace('/creator/profile') }
    catch (x) { setSrv(x.message); setBusy(false) }
  }
  return <div className="wrap">
    <form className="panel auth-one wide" onSubmit={submit} noValidate>
      <h1 style={{ marginBottom: 4 }}>Create Creator Account</h1>
      <p className="muted small" style={{ marginBottom: 18 }}>For Animation students and alumni. Your account is active immediately.</p>
      <Field label="Full Name *" err={E('name')}><input type="text" value={s.name} onChange={set('name')} placeholder="Full name" autoComplete="name" autoFocus /></Field>
      <Field label="Email *" err={E('email')}><input type="email" value={s.email} onChange={set('email')} placeholder="name@email.com" autoComplete="email" /></Field>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="grow"><Field label="Study Program *" err={E('prog')}><select value={s.prog} onChange={set('prog')}><option value="">Select program</option>{PROGRAMS.map((p) => <option key={p}>{p}</option>)}</select></Field></div>
        <div className="grow"><span className="small" style={{ fontWeight: 700, display: 'block', marginBottom: 9 }}>Status *</span>
          <div className="row">{['Student', 'Alumni'].map((x) => <label className="chk" key={x}><input type="radio" name="st" checked={s.status === x} onChange={() => setS({ ...s, status: x })} />{x}</label>)}</div></div>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="grow"><Field label="Password *" err={E('password')} hint={s.password && !errs.password ? 'Strength: ' + strength(s.password) : 'At least 8 characters'}>
          <input type={show ? 'text' : 'password'} value={s.password} onChange={set('password')} autoComplete="new-password" /></Field></div>
        <div className="grow"><Field label="Confirm Password *" err={E('pw2')}><input type={show ? 'text' : 'password'} value={s.pw2} onChange={set('pw2')} autoComplete="new-password" /></Field></div>
      </div>
      <label className="chk small" style={{ marginBottom: 10 }}><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show passwords</label>
      <label className="chk"><input type="checkbox" checked={s.terms} onChange={set('terms')} />I agree to the&nbsp;<L to="/terms" target="_blank" style={{ color: 'var(--acc)' }}>Terms & Conditions</L></label>
      {E('terms') && <div className="err">{errs.terms}</div>}
      {srv && <div className="err" role="alert" style={{ marginTop: 10 }}>{srv}</div>}
      <button className="btn pri blk" style={{ margin: '16px 0 10px' }} disabled={busy}>{busy ? 'Creating account…' : 'Sign Up'}</button>
      <p className="small muted" style={{ textAlign: 'center' }}>Already have an account? <L to="/login" style={{ fontWeight: 700, color: 'var(--acc)' }}>Log in</L></p>
      <div className="note" style={{ marginTop: 16 }}><b>Starting badge:</b> Student → Sprout, Alumni → Sapling. Upgrades are requested from your dashboard and verified by an admin.</div>
    </form>
  </div>
}

/* ---------------------------------------------------------------- Terms */
export function Terms() {
  return <div className="wrap" style={{ maxWidth: 780, padding: '34px 28px' }}>
    <h1>Terms & Privacy</h1>
    <p className="muted small" style={{ margin: '6px 0 22px' }}>Ficusia Hub · Animation Creator Portfolio & Career Directory</p>
    {[
      ['Your account', 'Accounts are for students and alumni of the Animation program. Keep your password private; you are responsible for activity on your account.'],
      ['Your content', 'You may only upload work you created or have permission to share. Works, profile details and project experience you publish are visible to everyone without login.'],
      ['Community rules', 'Comments and works must be respectful. Plagiarism, spam and inappropriate content may be hidden or removed by an admin, and accounts may be deactivated for repeated violations.'],
      ['Data we keep', 'We store your name, email, profile details, uploaded files and activity (likes, comments) so the site can work. Your email is shown on your public profile. Passwords are stored only as salted hashes.'],
      ['Removing your data', 'Contact an admin to deactivate or delete your account and the works linked to it.'],
    ].map(([t, p]) => <section key={t} style={{ marginBottom: 20 }}><h3>{t}</h3><p className="muted">{p}</p></section>)}
    <L to="/register" className="btn">← Back to sign up</L>
  </div>
}
