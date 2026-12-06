import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeSeed } from './seed.js'
import { connectDatabase, pushToDatabase, mirror } from './database.js'
import { pool, ping } from './db.js'
import { registerAiScan } from './ai-scan.js'
import { CATEGORIES, BADGES, JOB_TYPES, PROGRAMS, REPORT_REASONS, badgeRules } from '../shared/constants.js'

/* ------------------------------------------------------------------ config */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'))
const UPLOADS = path.join(DATA_DIR, 'uploads')
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT) || 3000
fs.mkdirSync(UPLOADS, { recursive: true })

const readOrCreate = (file, make) => { try { return fs.readFileSync(file, 'utf8').trim() } catch { const v = make(); fs.writeFileSync(file, v, { mode: 0o600 }); return v } }
const SECRET = process.env.SESSION_SECRET || readOrCreate(path.join(DATA_DIR, 'secret.key'), () => crypto.randomBytes(48).toString('hex'))

/* ---------------------------------------------------------------- password */
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))))
const hashPwSync = (pw) => { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + crypto.scryptSync(pw, s, 64).toString('hex') }
const hashPw = async (pw) => { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + (await scrypt(pw, s)).toString('hex') }
const DUMMY = hashPwSync('dummy-password')
async function checkPw(pw, stored) {
  const [s, h] = (stored || DUMMY).split(':')
  const k = await scrypt(pw, Buffer.from(s, 'hex')), b = Buffer.from(h, 'hex')
  return !!stored && b.length === k.length && crypto.timingSafeEqual(k, b)
}

/* ---------------------------------------------------------------- database */
const DB_FILE = path.join(DATA_DIR, 'db.json')
let db
const dbConn = await connectDatabase() // null = database MySQL/MariaDB tidak dipakai (tetap db.json)
const save = () => { const tmp = DB_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, DB_FILE); mirror(() => db) }
if (dbConn?.data) db = dbConn.data
else if (fs.existsSync(DB_FILE)) db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
else {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@ficusia.local').toLowerCase()
  let adminPw = process.env.ADMIN_PASSWORD, generated = false
  if (!adminPw) { adminPw = crypto.randomBytes(9).toString('base64url'); generated = true }
  db = makeSeed({ demo: process.env.SEED_DEMO !== 'false', adminEmail, adminHash: hashPwSync(adminPw) })
  save()
  console.log('\n  First run: database created in ' + DATA_DIR)
  console.log('  Admin login  ->  ' + adminEmail + ' / ' + adminPw + (generated ? '   (generated: write it down, it is shown only once)' : '') + '\n')
}
if (dbConn && !dbConn.data) await pushToDatabase(() => db) // database masih kosong: pindahkan data yang ada ke database

/* ----------------------------------------------------------------- helpers */
const rid = (p) => p + crypto.randomBytes(6).toString('hex')
const bad = (res, msg, code = 400) => { res.status(code).json({ error: msg }) }
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const url = (v) => { v = str(v, 300); return /^https?:\/\/[^\s]+$/i.test(v) ? v : '' }
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120
const list = (v, n, len) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, len)).filter(Boolean))].slice(0, n) : [])
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const UPLOAD_URL = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp|gif|pdf)$/
const creators = () => db.users.filter((u) => u.role === 'creator')
const findWork = (id) => db.works.find((w) => w.id === id)

const hits = new Map()
const limited = (key, max, win) => { const now = Date.now(), a = (hits.get(key) || []).filter((t) => now - t < win); hits.set(key, a); return a.length >= max }
const hit = (key) => hits.set(key, [...(hits.get(key) || []), Date.now()])
setInterval(() => hits.clear(), 3600e3).unref()

/* ----------------------------------------------------------------- session */
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const mac = (b) => crypto.createHmac('sha256', SECRET).update(b).digest('base64url')
const sign = (p) => { const b = b64(p); return b + '.' + mac(b) }
function verify(t) {
  const [b, s] = String(t || '').split('.'); if (!b || !s) return null
  const e = mac(b); if (s.length !== e.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(e))) return null
  try { const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null } catch { return null }
}
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((x) => x.trim().split(/=(.*)/s).slice(0, 2)).filter((x) => x[0]))
function startSession(req, res, u, remember) {
  const ttl = remember ? 30 * 864e5 : 864e5
  const flags = ['Path=/', 'HttpOnly', 'SameSite=Lax', req.secure && 'Secure', remember && `Max-Age=${ttl / 1000}`].filter(Boolean).join('; ')
  res.setHeader('Set-Cookie', `sid=${sign({ uid: u.id, tv: u.tv, exp: Date.now() + ttl, r: remember ? 1 : 0 })}; ${flags}`)
}
const endSession = (res) => res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0')
const sessionUser = (u) => u && { id: u.id, role: u.role, name: u.name, email: u.email }
const need = (role) => (req, res, next) => (!req.user ? bad(res, 'Please log in first.', 401) : role && req.user.role !== role ? bad(res, 'You do not have access to this action.', 403) : next())

/* -------------------------------------------------------------------- views */
const pubCreator = (u) => ({ id: u.id, name: u.name, spec: u.spec, status: u.status, badge: u.badge, email: u.email, active: u.active !== false, skills: u.skills || [], bio: u.bio || '', showreel: u.showreel || '', links: u.links || {}, cv: u.cv || null, avatar: u.avatar || null, banner: u.banner || null, education: u.education, honors: u.honors })
const workView = (w, user) => {
  const admin = user?.role === 'admin'
  const { baseLikes, likedBy, ...rest } = w
  return { ...rest, likes: baseLikes + likedBy.length, liked: !!user && likedBy.includes(user.id), comments: w.comments.filter((c) => admin || !c.hidden) }
}

/* --------------------------------------------------------------------- app */
const app = express()
app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
  }); next()
})
app.use('/api', express.json({ limit: '200kb' }))
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); if (req.method !== 'GET' && req.get('x-requested-with') !== 'ficusia') return bad(res, 'Bad request.', 403); next() })
app.use('/api', (req, res, next) => {
  const t = verify(cookies(req).sid)
  req.user = (t && db.users.find((u) => u.id === t.uid && u.tv === t.tv && u.active !== false)) || null
  req.remember = !!t?.r; next()
})

/* ----------------------------------------------------------------- auth */
app.get('/api/health', h(async (req, res) => {
  if (!pool) return res.json({ ok: true, database: 'file' }) // tanpa MySQL: data/db.json
  try { await ping(); res.json({ ok: true, database: 'connected' }) }
  catch (e) { console.error('  [health] database:', e.message); res.status(503).json({ ok: false, database: 'unreachable' }) }
}))
app.get('/api/me', (req, res) => res.json({ user: sessionUser(req.user) }))

app.post('/api/auth/login', h(async (req, res) => {
  const email = str(req.body.email, 120).toLowerCase(), pw = typeof req.body.password === 'string' ? req.body.password : ''
  if (!email || !pw) return bad(res, 'Enter your email and password.')
  const k1 = `login:${req.ip}:${email}`, k2 = `loginip:${req.ip}`
  if (limited(k1, 5, 15 * 60e3) || limited(k2, 40, 15 * 60e3)) return bad(res, 'Too many attempts. Please try again in a few minutes.', 429)
  const u = db.users.find((x) => x.email === email)
  if (!(await checkPw(pw.slice(0, 200), u?.hash))) { hit(k1); hit(k2); return bad(res, 'Incorrect email or password.', 401) }
  if (u.active === false) return bad(res, 'This account is inactive. Please contact an admin.', 403)
  hits.delete(k1); startSession(req, res, u, !!req.body.remember)
  res.json({ user: sessionUser(u) })
}))

app.post('/api/auth/register', h(async (req, res) => {
  const b = req.body, name = str(b.name, 80), email = str(b.email, 120).toLowerCase(), pw = typeof b.password === 'string' ? b.password : ''
  if (name.length < 2) return bad(res, 'Full name is required.')
  if (!emailOk(email)) return bad(res, 'Enter a valid email address.')
  if (!PROGRAMS.includes(b.prog)) return bad(res, 'Select your study program.')
  if (!['Student', 'Alumni'].includes(b.status)) return bad(res, 'Select Student or Alumni.')
  if (pw.length < 8 || pw.length > 128) return bad(res, 'Password must be 8–128 characters.')
  if (b.terms !== true) return bad(res, 'Please accept the Terms & Conditions.')
  if (limited(`reg:${req.ip}`, 10, 3600e3)) return bad(res, 'Too many sign-ups from this network. Try again later.', 429)
  if (db.users.some((x) => x.email === email)) return bad(res, 'This email is already registered. Try logging in.', 409)
  const u = { id: rid('u_'), role: 'creator', name, email, hash: await hashPw(pw), tv: 0, active: true, createdAt: new Date().toISOString(), spec: b.prog, status: b.status, badge: b.status === 'Student' ? 'Sprout' : 'Sapling', skills: [], bio: '', links: {} }
  db.users.push(u); save(); hit(`reg:${req.ip}`); startSession(req, res, u, false)
  res.status(201).json({ user: sessionUser(u) })
}))

app.post('/api/auth/logout', (req, res) => { endSession(res); res.json({ ok: true }) })

app.post('/api/auth/password', need(), h(async (req, res) => {
  const cur = typeof req.body.current === 'string' ? req.body.current : '', next = typeof req.body.next === 'string' ? req.body.next : ''
  if (!(await checkPw(cur, req.user.hash))) return bad(res, 'Current password is incorrect.', 400)
  if (next.length < 8 || next.length > 128) return bad(res, 'New password must be 8–128 characters.')
  req.user.hash = await hashPw(next); req.user.tv++; save(); startSession(req, res, req.user, req.remember)
  res.json({ ok: true })
}))

app.put('/api/auth/email', need('admin'), h(async (req, res) => {
  const email = str(req.body.email, 120).toLowerCase()
  if (!emailOk(email)) return bad(res, 'Enter a valid email address.')
  if (!(await checkPw(String(req.body.current || ''), req.user.hash))) return bad(res, 'Current password is incorrect.')
  if (db.users.some((x) => x.email === email && x.id !== req.user.id)) return bad(res, 'This email is already in use.', 409)
  req.user.email = email; save(); res.json({ user: sessionUser(req.user) })
}))

/* ----------------------------------------------------------------- data */
app.get('/api/data', (req, res) => {
  const u = req.user, admin = u?.role === 'admin'
  const cs = creators().filter((c) => admin || c.active !== false)
  const ids = new Set(cs.map((c) => c.id))
  res.json({
    creators: cs.map(pubCreator),
    works: db.works.filter((w) => ids.has(w.creator) && (admin || w.status === 'Published' || w.creator === u?.id)).map((w) => workView(w, u)),
    jobs: db.jobs.filter((j) => admin || j.status !== 'Draft'),
    exp: Object.fromEntries(Object.entries(db.exp).filter(([id]) => ids.has(id))),
    reqs: admin ? db.reqs : u ? db.reqs.filter((r) => r.creator === u.id) : [],
    reports: admin ? db.reports : [],
  })
})

/* --------------------------------------------------------------- uploads */
const sniff = (b) => b.length < 12 ? null
  : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'jpg'
  : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
  : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp'
  : b.toString('latin1', 0, 4) === 'GIF8' ? 'gif'
  : b.toString('latin1', 0, 5) === '%PDF-' ? 'pdf' : null
const LIMITS = { avatar: 2, work: 20, cv: 10 }
app.post('/api/upload', need(), express.raw({ type: () => true, limit: '20mb' }), (req, res) => {
  const kind = req.query.kind
  if (!LIMITS[kind]) return bad(res, 'Unknown upload type.')
  if (!Buffer.isBuffer(req.body) || !req.body.length) return bad(res, 'No file received.')
  if (req.body.length > LIMITS[kind] * 1024 * 1024) return bad(res, `File is larger than ${LIMITS[kind]} MB.`, 413)
  const ext = sniff(req.body)
  if (kind === 'cv' ? ext !== 'pdf' : !['jpg', 'png', 'webp', 'gif'].includes(ext)) return bad(res, kind === 'cv' ? 'Please choose a PDF file.' : 'Please choose an image file (JPG, PNG, WebP).')
  const name = crypto.randomBytes(16).toString('hex') + '.' + ext
  fs.writeFileSync(path.join(UPLOADS, name), req.body)
  res.status(201).json({ url: '/uploads/' + name })
})

/* ---------------------------------------------------------------- profile */
app.put('/api/profile', need('creator'), (req, res) => {
  const u = req.user, b = req.body
  const name = str(b.name, 80), spec = str(b.spec, 80)
  if (name.length < 2 || !spec) return bad(res, 'Name and specialization are required.')
  const keep = (v, old) => (v === old || UPLOAD_URL.test(v || '') ? v : null)
  const links = {}
  for (const k of ['ArtStation', 'Behance', 'LinkedIn']) { const v = url(b.links?.[k]); if (v) links[k] = v }
  const ig = str(b.links?.Instagram, 120).replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '')
  if (ig) { if (!/^[A-Za-z0-9._]{1,30}$/.test(ig)) return bad(res, 'Instagram username is not valid.'); links.Instagram = 'https://instagram.com/' + ig }
  Object.assign(u, { name, spec, bio: str(b.bio, 1000), skills: list(b.skills, 20, 40), showreel: url(b.showreel), links, avatar: keep(b.avatar, u.avatar), cv: keep(b.cv, u.cv) })
  save(); res.json({ ok: true })
})

/* --------------------------------------------------------------- AI check */
const { aiFor } = registerAiScan(app, { getDb: () => db, uploads: UPLOADS, need, bad, save, uploadUrl: UPLOAD_URL })

/* ------------------------------------------------------------------ works */
function workFields(b, old, res) {
  const title = str(b.title, 120), status = b.status === 'Draft' ? 'Draft' : 'Published'
  if (!title) return bad(res, 'Work title is required.')
  const cat = CATEGORIES.includes(b.cat) ? b.cat : status === 'Draft' ? 'Others' : null
  if (!cat) return bad(res, 'Category is required.')
  const u = typeof b.url === 'string' && UPLOAD_URL.test(b.url) && !b.url.endsWith('.pdf') ? b.url : null
  const hasImage = !!(u || old?.url || old?.file)
  if (status === 'Published' && !hasImage) return bad(res, 'A work file is required.')
  return { title, status, cat, desc: str(b.desc, 2000), tools: list(b.tools, 12, 30), ...(u && u !== old?.url ? { url: u, file: null } : {}), ...aiFor(u || old?.url) }
}
app.post('/api/works', need('creator'), (req, res) => {
  const f = workFields(req.body, null, res); if (!f) return
  const w = { id: rid('w_'), year: new Date().getFullYear(), creator: req.user.id, baseLikes: 0, likedBy: [], comments: [], createdAt: new Date().toISOString(), url: null, file: null, ...f }
  db.works.unshift(w); save(); res.status(201).json({ id: w.id })
})
app.put('/api/works/:id', need('creator'), (req, res) => {
  const w = findWork(req.params.id); if (!w || w.creator !== req.user.id) return bad(res, 'Work not found.', 404)
  const f = workFields(req.body, w, res); if (!f) return
  Object.assign(w, f); save(); res.json({ ok: true })
})
app.delete('/api/works/:id', need('creator'), (req, res) => {
  const w = findWork(req.params.id); if (!w || w.creator !== req.user.id) return bad(res, 'Work not found.', 404)
  db.works = db.works.filter((x) => x !== w); db.reports = db.reports.filter((r) => r.work !== w.id); save(); res.json({ ok: true })
})
const visible = (w, u) => w && (w.status === 'Published' || w.creator === u?.id || u?.role === 'admin')
app.post('/api/works/:id/like', need(), (req, res) => {
  const w = findWork(req.params.id); if (!visible(w, req.user)) return bad(res, 'Work not found.', 404)
  const i = w.likedBy.indexOf(req.user.id); i < 0 ? w.likedBy.push(req.user.id) : w.likedBy.splice(i, 1)
  save(); res.json({ ok: true })
})
app.post('/api/works/:id/comments', need(), (req, res) => {
  const w = findWork(req.params.id); if (!visible(w, req.user)) return bad(res, 'Work not found.', 404)
  const text = str(req.body.text, 500); if (!text) return bad(res, 'Write something first.')
  if (limited(`cm:${req.user.id}`, 20, 600e3)) return bad(res, 'You are commenting too fast. Please wait a moment.', 429)
  hit(`cm:${req.user.id}`)
  w.comments.push({ id: rid('c_'), userId: req.user.id, user: req.user.role === 'admin' ? 'Admin' : req.user.name, text, at: new Date().toISOString() })
  save(); res.status(201).json({ ok: true })
})
app.put('/api/works/:id/comments/:cid', need(), (req, res) => {
  const w = findWork(req.params.id), c = w?.comments.find((x) => x.id === req.params.cid)
  if (!c || c.userId !== req.user.id) return bad(res, 'Comment not found.', 404)
  const text = str(req.body.text, 500); if (!text) return bad(res, 'Comment cannot be empty.')
  c.text = text; save(); res.json({ ok: true })
})
app.delete('/api/works/:id/comments/:cid', need(), (req, res) => {
  const w = findWork(req.params.id), c = w?.comments.find((x) => x.id === req.params.cid)
  if (!c || (c.userId !== req.user.id && req.user.role !== 'admin')) return bad(res, 'Comment not found.', 404)
  w.comments = w.comments.filter((x) => x !== c); save(); res.json({ ok: true })
})

/* ---------------------------------------------------------------- reports */
app.post('/api/reports', need(), (req, res) => {
  const w = findWork(req.body.work); if (!visible(w, req.user)) return bad(res, 'Work not found.', 404)
  const reason = REPORT_REASONS.includes(req.body.reason) ? req.body.reason : 'Inappropriate'
  const c = req.body.kind === 'Comment' ? w.comments.find((x) => x.id === req.body.comment) : null
  if (req.body.kind === 'Comment' && !c) return bad(res, 'Comment not found.', 404)
  const author = c ? c.user : db.users.find((u) => u.id === w.creator)?.name
  const dup = db.reports.some((r) => r.by === req.user.name && r.work === w.id && (r.comment || null) === (c?.id || null) && ['Pending', 'Under review'].includes(r.status))
  if (!dup) db.reports.unshift({ id: rid('r_'), kind: c ? 'Comment' : 'Work', text: c ? c.text : w.title, work: w.id, comment: c?.id || null, by: req.user.name, author, reason, status: 'Pending', date: today() })
  save(); res.status(201).json({ ok: true })
})
app.post('/api/reports/:id/action', need('admin'), (req, res) => {
  const r = db.reports.find((x) => x.id === req.params.id); if (!r) return bad(res, 'Report not found.', 404)
  const w = r.work && findWork(r.work), c = w && r.comment && w.comments.find((x) => x.id === r.comment)
  const a = req.body.action
  if (a === 'hide') { if (c) c.hidden = true; else if (w) w.status = 'Draft'; r.status = 'Hidden' }
  else if (a === 'dismiss') r.status = 'Dismissed'
  else if (a === 'delete') { if (c) w.comments = w.comments.filter((x) => x !== c); else if (w) { db.works = db.works.filter((x) => x !== w); db.reports = db.reports.filter((x) => x.work !== w.id || x === r) } db.reports = db.reports.filter((x) => x !== r) }
  else return bad(res, 'Unknown action.')
  save(); res.json({ ok: true })
})

/* ------------------------------------------------------------- experience */
function expFields(b, res) {
  const title = str(b.title, 120), role = str(b.role, 80)
  if (!title || !role) { bad(res, 'Project title and role are required.'); return null }
  const start = str(b.start, 10), end = str(b.end, 10) || start || 'Present'
  return { title, role, org: str(b.org, 120), start, end, type: b.type === 'Academic' ? 'Academic' : 'Commercial', desc: str(b.desc, 1000), link: url(b.link) }
}
app.post('/api/exp', need('creator'), (req, res) => {
  const f = expFields(req.body, res); if (!f) return
  const id = rid('e_'); db.exp[req.user.id] = [{ id, ...f }, ...(db.exp[req.user.id] || [])]; save(); res.status(201).json({ id })
})
app.put('/api/exp/:id', need('creator'), (req, res) => {
  const item = (db.exp[req.user.id] || []).find((x) => x.id === req.params.id); if (!item) return bad(res, 'Not found.', 404)
  const f = expFields(req.body, res); if (!f) return
  Object.assign(item, f); save(); res.json({ ok: true })
})
app.delete('/api/exp/:id', need('creator'), (req, res) => {
  db.exp[req.user.id] = (db.exp[req.user.id] || []).filter((x) => x.id !== req.params.id); save(); res.json({ ok: true })
})

/* ----------------------------------------------------------------- badges */
app.post('/api/badge-requests', need('creator'), (req, res) => {
  const u = req.user, to = req.body.to, from = u.badge
  if (BADGES.indexOf(to) !== BADGES.indexOf(from) + 1) return bad(res, 'You can only request the next badge.')
  if (db.reqs.some((r) => r.creator === u.id && r.status === 'Pending')) return bad(res, 'You already have a pending request.')
  const nW = db.works.filter((w) => w.creator === u.id && w.status === 'Published').length, ex = db.exp[u.id] || []
  if (!badgeRules(u, nW, ex)[to].every((r) => r[1])) return bad(res, 'Requirements for this badge are not met yet.')
  const reason = str(req.body.reason, 1000); if (!reason) return bad(res, 'Please enter a reason.')
  db.reqs.unshift({ id: rid('b_'), creator: u.id, from, to, date: today(), status: 'Pending', works: nW, exp: ex.length, showreel: !!u.showreel, reason, evidence: url(req.body.evidence), note: '' })
  save(); res.status(201).json({ ok: true })
})
app.post('/api/badge-requests/:id/decision', need('admin'), (req, res) => {
  const r = db.reqs.find((x) => x.id === req.params.id); if (!r || r.status !== 'Pending') return bad(res, 'Request not found or already decided.', 404)
  const ok = req.body.approve === true, note = str(req.body.note, 500)
  if (!ok && !note) return bad(res, 'A note is required when rejecting.')
  r.status = ok ? 'Approved' : 'Rejected'; r.note = note || (ok ? 'Approved.' : '')
  if (ok) { const c = db.users.find((x) => x.id === r.creator); if (c) c.badge = r.to }
  save(); res.json({ ok: true })
})

/* ------------------------------------------------------------------- jobs */
function jobFields(b, res) {
  const title = str(b.title, 120), company = str(b.company, 120), apply = url(b.apply)
  const deadline = /^\d{4}-\d{2}-\d{2}$/.test(b.deadline) ? b.deadline : ''
  const status = ['Active', 'Draft', 'Closed'].includes(b.status) ? b.status : 'Draft'
  if (!title || !company || !JOB_TYPES.includes(b.type) || !deadline || !apply) { bad(res, 'Please complete all required fields (valid link and date).'); return null }
  return { title, company, type: b.type, location: str(b.location, 80), deadline, apply, desc: str(b.desc, 3000), qual: list(b.qual, 20, 200), status }
}
app.post('/api/jobs', need('admin'), (req, res) => {
  const f = jobFields(req.body, res); if (!f) return
  const j = { id: rid('j_'), interested: 0, posted: today(), skills: list(req.body.skills, 12, 40), ...f }
  db.jobs.unshift(j); save(); res.status(201).json({ id: j.id })
})
app.put('/api/jobs/:id', need('admin'), (req, res) => {
  const j = db.jobs.find((x) => x.id === req.params.id); if (!j) return bad(res, 'Job not found.', 404)
  const f = jobFields(req.body, res); if (!f) return
  Object.assign(j, f); save(); res.json({ ok: true })
})
app.delete('/api/jobs/:id', need('admin'), (req, res) => { db.jobs = db.jobs.filter((x) => x.id !== req.params.id); save(); res.json({ ok: true }) })
app.post('/api/jobs/:id/interest', (req, res) => {
  const j = db.jobs.find((x) => x.id === req.params.id && x.status === 'Active'), k = `int:${req.ip}:${req.params.id}`
  if (j && !limited(k, 1, 3600e3)) { j.interested++; hit(k); save() }
  res.json({ ok: true })
})

/* ---------------------------------------------------------- admin: creators */
app.put('/api/creators/:id', need('admin'), (req, res) => {
  const c = creators().find((x) => x.id === req.params.id); if (!c) return bad(res, 'Creator not found.', 404)
  if (BADGES.includes(req.body.badge)) c.badge = req.body.badge
  if (typeof req.body.active === 'boolean') { c.active = req.body.active; if (!c.active) c.tv++ }
  save(); res.json({ ok: true })
})
const TEMP = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
app.post('/api/creators/:id/reset-password', need('admin'), h(async (req, res) => {
  const c = creators().find((x) => x.id === req.params.id); if (!c) return bad(res, 'Creator not found.', 404)
  const pw = Array.from(crypto.randomBytes(10), (b) => TEMP[b % TEMP.length]).join('')
  c.hash = await hashPw(pw); c.tv++; save(); res.json({ password: pw })
}))
app.delete('/api/creators/:id', need('admin'), (req, res) => {
  const c = creators().find((x) => x.id === req.params.id); if (!c) return bad(res, 'Creator not found.', 404)
  const mine = new Set(db.works.filter((w) => w.creator === c.id).map((w) => w.id))
  db.users = db.users.filter((x) => x !== c); db.works = db.works.filter((w) => w.creator !== c.id)
  delete db.exp[c.id]; db.reqs = db.reqs.filter((r) => r.creator !== c.id); db.reports = db.reports.filter((r) => !mine.has(r.work))
  db.works.forEach((w) => { w.likedBy = w.likedBy.filter((x) => x !== c.id); w.comments = w.comments.filter((x) => x.userId !== c.id) })
  save(); res.json({ ok: true })
})

/* ------------------------------------------------------------ static files */
app.use('/api', (req, res) => bad(res, 'Not found.', 404))
app.use('/uploads', express.static(UPLOADS, { maxAge: '30d', immutable: true, fallthrough: false }))
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { setHeaders: (res, p) => p.endsWith('.html') && res.setHeader('Cache-Control', 'no-cache') }))
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(DIST, 'index.html')) : next()))
} else app.get('/', (req, res) => res.type('text').send('API is running. Run "npm run build" to serve the website from this server.'))

app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return bad(res, 'File is too large.', 413)
  if (err.type === 'entity.parse.failed') return bad(res, 'Bad request.')
  if (err.status === 404) return res.status(404).end()
  console.error(err); bad(res, 'Server error. Please try again.', 500)
})
app.listen(PORT, () => console.log(`Ficusia Hub running on http://localhost:${PORT}`))
