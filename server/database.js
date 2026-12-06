// =====================================================================
// Koneksi database MySQL / MariaDB (opsional) - Ficusia Hub
//
// Kalau .env TIDAK mengisi DATABASE_URL / DB_*, file ini tidak melakukan apa-apa
// dan aplikasi tetap memakai data/db.json seperti sebelumnya.
//
// Kalau diisi:
//  - tabel dibuat otomatis (CREATE TABLE IF NOT EXISTS)
//  - database masih kosong  -> data dari data/db.json dipindah (migrasi) ke database
//  - database sudah berisi  -> data dibaca dari database
//  - setiap perubahan disalin ke database (db.json tetap ikut ditulis sebagai cadangan)
// =====================================================================

import { pool, config as cfg, ensureDatabase, ping } from './db.js'

let known = null            // tabel -> Map(id -> JSON baris) yang sudah ada di database
let getDb = null
let ready = false          // true setelah data pertama sinkron (sebelumnya mirror() diabaikan)
let timer = null, running = false, again = false

const SCHEMA = {
  users: 'id VARCHAR(100) PRIMARY KEY, pos INT, role VARCHAR(20), name VARCHAR(160), email VARCHAR(190), badge VARCHAR(20), active TINYINT, created_at VARCHAR(40), data LONGTEXT, KEY (email), KEY (role)',
  works: 'id VARCHAR(100) PRIMARY KEY, pos INT, creator_id VARCHAR(100), title VARCHAR(255), cat VARCHAR(60), status VARCHAR(20), year INT, base_likes INT, ai_status VARCHAR(20), created_at VARCHAR(40), data LONGTEXT, KEY (creator_id), KEY (status)',
  work_comments: 'id VARCHAR(100) PRIMARY KEY, work_id VARCHAR(100), pos INT, user_id VARCHAR(100), user_name VARCHAR(160), text TEXT, created_at VARCHAR(40), hidden TINYINT, KEY (work_id)',
  work_likes: 'id VARCHAR(220) PRIMARY KEY, work_id VARCHAR(100), user_id VARCHAR(100), pos INT, KEY (work_id), KEY (user_id)',
  jobs: 'id VARCHAR(100) PRIMARY KEY, pos INT, title VARCHAR(255), company VARCHAR(255), type VARCHAR(30), status VARCHAR(20), deadline VARCHAR(20), data LONGTEXT',
  experiences: 'id VARCHAR(100) PRIMARY KEY, pos INT, user_id VARCHAR(100), title VARCHAR(255), data LONGTEXT, KEY (user_id)',
  badge_requests: 'id VARCHAR(100) PRIMARY KEY, pos INT, creator_id VARCHAR(100), status VARCHAR(20), data LONGTEXT, KEY (creator_id)',
  reports: 'id VARCHAR(100) PRIMARY KEY, pos INT, work_id VARCHAR(100), status VARCHAR(20), data LONGTEXT',
  ai_scans: 'id VARCHAR(100) PRIMARY KEY, status VARCHAR(20), data LONGTEXT',
}
const COLS = {
  users: ['id', 'pos', 'role', 'name', 'email', 'badge', 'active', 'created_at', 'data'],
  works: ['id', 'pos', 'creator_id', 'title', 'cat', 'status', 'year', 'base_likes', 'ai_status', 'created_at', 'data'],
  work_comments: ['id', 'work_id', 'pos', 'user_id', 'user_name', 'text', 'created_at', 'hidden'],
  work_likes: ['id', 'work_id', 'user_id', 'pos'],
  jobs: ['id', 'pos', 'title', 'company', 'type', 'status', 'deadline', 'data'],
  experiences: ['id', 'pos', 'user_id', 'title', 'data'],
  badge_requests: ['id', 'pos', 'creator_id', 'status', 'data'],
  reports: ['id', 'pos', 'work_id', 'status', 'data'],
  ai_scans: ['id', 'status', 'data'],
}

/* ----------------------------------------------- memory object  <->  rows */
const json = (o) => JSON.stringify(o)
function toRows(db) {
  const T = Object.fromEntries(Object.keys(SCHEMA).map((t) => [t, []]))
  db.users.forEach((u, pos) => T.users.push({ id: u.id, pos, role: u.role, name: u.name, email: u.email, badge: u.badge || null, active: u.active === false ? 0 : 1, created_at: u.createdAt || null, data: json(u) }))
  db.works.forEach((w, pos) => {
    const { comments = [], likedBy = [], ...rest } = w
    T.works.push({ id: w.id, pos, creator_id: w.creator, title: w.title, cat: w.cat, status: w.status, year: w.year ?? null, base_likes: w.baseLikes || 0, ai_status: w.ai?.status || null, created_at: w.createdAt || null, data: json(rest) })
    comments.forEach((c, i) => T.work_comments.push({ id: c.id, work_id: w.id, pos: i, user_id: c.userId ?? null, user_name: c.user, text: c.text, created_at: c.at, hidden: c.hidden ? 1 : 0 }))
    likedBy.forEach((uid, i) => T.work_likes.push({ id: w.id + ':' + uid, work_id: w.id, user_id: uid, pos: i }))
  })
  db.jobs.forEach((j, pos) => T.jobs.push({ id: j.id, pos, title: j.title, company: j.company, type: j.type, status: j.status, deadline: j.deadline, data: json(j) }))
  Object.entries(db.exp || {}).forEach(([uid, list]) => list.forEach((x, pos) => T.experiences.push({ id: x.id, pos, user_id: uid, title: x.title, data: json(x) })))
  db.reqs.forEach((r, pos) => T.badge_requests.push({ id: r.id, pos, creator_id: r.creator, status: r.status, data: json(r) }))
  db.reports.forEach((r, pos) => T.reports.push({ id: r.id, pos, work_id: r.work || null, status: r.status, data: json(r) }))
  Object.entries(db.aiScans || {}).forEach(([id, s]) => T.ai_scans.push({ id, status: s.status, data: json(s) }))
  return T
}

async function fromDatabase() {
  const all = {}
  for (const t of Object.keys(SCHEMA)) all[t] = (await pool.execute(`SELECT * FROM \`${t}\` ORDER BY ${t === 'ai_scans' ? 'id' : 'pos'}, id`))[0]
  const cm = {}, lk = {}
  all.work_comments.forEach((c) => (cm[c.work_id] ||= []).push({ id: c.id, userId: c.user_id, user: c.user_name, text: c.text, at: c.created_at, ...(c.hidden ? { hidden: true } : {}) }))
  all.work_likes.forEach((l) => (lk[l.work_id] ||= []).push(l.user_id))
  const exp = {}; all.experiences.forEach((x) => (exp[x.user_id] ||= []).push(JSON.parse(x.data)))
  return {
    users: all.users.map((r) => JSON.parse(r.data)),
    works: all.works.map((r) => ({ ...JSON.parse(r.data), likedBy: lk[r.id] || [], comments: cm[r.id] || [] })),
    jobs: all.jobs.map((r) => JSON.parse(r.data)),
    exp,
    reqs: all.badge_requests.map((r) => JSON.parse(r.data)),
    reports: all.reports.map((r) => JSON.parse(r.data)),
    aiScans: Object.fromEntries(all.ai_scans.map((r) => [r.id, JSON.parse(r.data)])),
  }
}

/* ------------------------------------------------------------------- sync */
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

async function writeAll(db, full) {
  const rows = toRows(db), conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const next = {}
    for (const t of Object.keys(SCHEMA)) {
      const cols = COLS[t], now = new Map(rows[t].map((r) => [r.id, json(r)]))
      let before = known?.[t]
      if (full || !before) before = new Map((await conn.execute(`SELECT id FROM \`${t}\``))[0].map((r) => [r.id, null])) // hanya id; semua baris ditulis ulang
      const gone = [...before.keys()].filter((id) => !now.has(id))
      const changed = rows[t].filter((r) => before.get(r.id) !== now.get(r.id))
      // Prepared statement (execute) + placeholder ?, bukan menyusun SQL dari string.
      for (const ids of chunk(gone, 500)) await conn.execute(`DELETE FROM \`${t}\` WHERE id IN (${ids.map(() => '?').join(',')})`, ids)
      const upsert = `INSERT INTO \`${t}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES (${cols.map(() => '?').join(',')}) ON DUPLICATE KEY UPDATE ${cols.filter((c) => c !== 'id').map((c) => `\`${c}\`=VALUES(\`${c}\`)`).join(',')}`
      for (const r of changed) await conn.execute(upsert, cols.map((c) => r[c] ?? null))
      next[t] = now
    }
    await conn.commit(); known = next
  } catch (e) { await conn.rollback().catch(() => {}); throw e } finally { conn.release() }
}

async function flush() {
  if (!pool || !getDb) return
  if (running) { again = true; return }
  running = true
  try { do { again = false; await writeAll(getDb(), !known) } while (again) }
  catch (e) { known = null; console.error('  [database] Failed to save to the database:', e.message, '- will retry'); timer = setTimeout(flush, 5000) }
  running = false
}

/** Dipanggil setiap save(): jadwalkan penyalinan ke database (digabung per 250 ms). */
export function mirror(get) {
  if (!pool || !ready) return
  getDb = get; clearTimeout(timer); timer = setTimeout(flush, 250)
}

/* ------------------------------------------------------------------ public */
/** Hubungkan ke database. Mengembalikan null kalau database tidak dipakai, atau { data } (data = null kalau masih kosong). */
export async function connectDatabase() {
  if (!cfg || !pool) return null
  try {
    await ensureDatabase()
    // Pastikan perubahan terakhir tidak hilang saat server dihentikan (Ctrl+C / docker stop).
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => {
      clearTimeout(timer); try { await flush() } catch { /* ignore */ } try { await pool.end() } catch { /* ignore */ }
      process.exit(0)
    })
    await ping()
    console.log(`  Connected to the database (${cfg.database} @ ${cfg.host}:${cfg.port})`)
    for (const [t, def] of Object.entries(SCHEMA)) await pool.query(`CREATE TABLE IF NOT EXISTS \`${t}\` (${def}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
    const n = (await pool.execute('SELECT COUNT(*) AS n FROM `users`'))[0][0].n
    if (!n) return { data: null }
    ready = true
    const data = await fromDatabase(); known = Object.fromEntries(Object.entries(toRows(data)).map(([t, rs]) => [t, new Map(rs.map((r) => [r.id, json(r)]))]))
    console.log(`  Database: loaded ${data.users.length} users, ${data.works.length} works from the database`)
    return { data }
  } catch (e) {
    console.error(`\n  Error connecting to the database (${cfg.host}:${cfg.port}, db "${cfg.database}"): ${e.message}\n  Check DB_HOST / DB_USER / DB_PASSWORD / DB_NAME (or DATABASE_URL) in .env and that the MySQL/MariaDB server is running.\n`)
    process.exit(1)
  }
}

/** Salin seluruh data (mis. dari db.json) ke database yang masih kosong. */
export async function pushToDatabase(get) {
  if (!pool) return
  getDb = get; await writeAll(get(), true); ready = true
  const d = get(); console.log(`  Database: migrated ${d.users.length} users, ${d.works.length} works, ${d.jobs.length} jobs into the database`)
}
