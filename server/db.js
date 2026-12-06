// =====================================================================
// db.js - pool koneksi MySQL/MariaDB (pola yang sama dengan modul Praktikum 11
// dan slide "Menghubungkan Express ke MySQL"):
//   - mysql2/promise + createPool
//   - kredensial dari .env / environment (DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME)
//   - waitForConnections + connectionLimit
//   - query memakai prepared statement (pool.execute) dengan placeholder (?)
//
// Kalau tidak ada DATABASE_URL / DB_* di environment, `pool` bernilai null dan
// aplikasi tetap memakai data/db.json seperti sebelumnya.
// =====================================================================
import mysql from 'mysql2/promise'

export function dbConfig(e = process.env) {
  if (e.DATABASE_URL) {
    const u = new URL(e.DATABASE_URL)
    return { host: u.hostname, port: Number(u.port) || 3306, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: decodeURIComponent(u.pathname.slice(1)) }
  }
  if (e.DB_HOST || e.DB_NAME) {
    return { host: e.DB_HOST || 'localhost', port: Number(e.DB_PORT) || 3306, user: e.DB_USER || 'root', password: e.DB_PASSWORD || '', database: e.DB_NAME || 'ficusia_hub' }
  }
  return null
}

export const config = dbConfig()

/** Buat database kalau belum ada (butuh izin CREATE; tanpa izin, lanjut saja). */
export async function ensureDatabase() {
  if (!config) return
  try {
    const c = await mysql.createConnection({ host: config.host, port: config.port, user: config.user, password: config.password })
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${config.database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    await c.end()
  } catch { /* abaikan */ }
}

// Pool dibuat sekali dan dipakai bersama oleh semua request.
export const pool = config
  ? mysql.createPool({ ...config, charset: 'utf8mb4', waitForConnections: true, connectionLimit: 10 })
  : null

/** Cek koneksi: dipakai saat start ("Connected to the database") dan oleh /api/health. */
export async function ping() {
  if (!pool) return false
  const [rows] = await pool.execute('SELECT 1 AS ok')
  return rows[0].ok === 1
}

export default pool
