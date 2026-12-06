// =====================================================================
// Deteksi karya AI - Ficusia Hub (sisi server)
//
// Dijalankan saat kreator memilih file karya di form Upload. Yang diperiksa:
//  1. Metadata di dalam file: PNG text chunk (Stable Diffusion / ComfyUI /
//     NovelAI / InvokeAI), XMP/IPTC "trainedAlgorithmicMedia", nama tool AI
//     (Midjourney, DALL·E, Firefly, Leonardo, dll.), Content Credentials (C2PA).
//  2. (Opsional) layanan deteksi eksternal dari isi gambar. Isi AI_DETECT_URL
//     di .env: endpoint POST multipart (field "image") yang membalas JSON
//     { "ai_probability": 0..1 }.
//
// BATAS: kalau metadata sudah terhapus (screenshot, export ulang, kompres
// sosmed) dan tidak ada layanan eksternal, karya AI tidak bisa dikenali.
// Karena itu ada juga deklarasi dari kreator ("dibuat dengan bantuan AI").
//
// Kebijakan (AI_POLICY di .env):
//   label (default) = karya AI boleh tampil, tapi wajib diberi label publik.
//   block           = karya AI tidak boleh dipublikasikan (draft tetap boleh).
// =====================================================================
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const POLICY = process.env.AI_POLICY === 'block' ? 'block' : 'label'
const API_URL = process.env.AI_DETECT_URL || ''
const API_KEY = process.env.AI_DETECT_KEY || ''

const NAME_RULES = [
  [/midjourney/i, 'Metadata mentions Midjourney'],
  [/dall[-·\s]?e/i, 'Metadata mentions DALL·E (OpenAI)'],
  [/stable[\s-]?diffusion|stablediffusion/i, 'Metadata mentions Stable Diffusion'],
  [/novelai/i, 'Metadata mentions NovelAI'],
  [/leonardo\.?ai/i, 'Metadata mentions Leonardo.Ai'],
  [/adobe firefly/i, 'Metadata mentions Adobe Firefly'],
  [/generative (fill|expand)/i, 'Metadata mentions Generative Fill/Expand (Adobe)'],
  [/bing image creator/i, 'Metadata mentions Bing Image Creator'],
  [/made with google ai|google imagen|\bimagen\b/i, 'Metadata mentions Google AI / Imagen'],
  [/comfyui/i, 'Metadata mentions ComfyUI'],
  [/invokeai/i, 'Metadata mentions InvokeAI'],
  [/ideogram/i, 'Metadata mentions Ideogram'],
]

const latin1 = (b) => b.toString('latin1')

/* ------------------------------------------------------------ metadata reader */
// Hanya membaca bagian METADATA (bukan data piksel) supaya tidak ada salah deteksi.
function pngMeta(buf) {
  const items = []; let raw = ''
  let pos = 8
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), type = latin1(buf.subarray(pos + 4, pos + 8)), start = pos + 8, end = start + len
    if (end > buf.length) break
    const d = buf.subarray(start, end)
    try {
      if (type === 'tEXt') { const n = d.indexOf(0); if (n > 0) items.push([latin1(d.subarray(0, n)), latin1(d.subarray(n + 1))]) }
      else if (type === 'zTXt') { const n = d.indexOf(0); if (n > 0) items.push([latin1(d.subarray(0, n)), zlib.inflateSync(d.subarray(n + 2)).toString('utf8')]) }
      else if (type === 'iTXt') {
        const n = d.indexOf(0)
        if (n > 0) {
          let p = n + 3; while (p < d.length && d[p] !== 0) p++; p++; while (p < d.length && d[p] !== 0) p++; p++
          const body = d.subarray(p)
          items.push([latin1(d.subarray(0, n)), (d[n + 1] === 1 ? zlib.inflateSync(body) : body).toString('utf8')])
        }
      } else if (type === 'caBX' || type === 'eXIf') raw += latin1(d.subarray(0, 200000)) + '\n'
    } catch { /* chunk rusak: lewati */ }
    if (type === 'IEND') break
    pos = end + 4
  }
  return { items, raw }
}
function jpegMeta(buf) {
  let raw = '', pos = 2
  while (pos + 4 <= buf.length && buf[pos] === 0xff) {
    const m = buf[pos + 1]
    if (m === 0xda || m === 0xd9) break // mulai data piksel
    const len = buf.readUInt16BE(pos + 2)
    if (m >= 0xe0 && m <= 0xef || m === 0xfe) raw += latin1(buf.subarray(pos + 4, Math.min(pos + 2 + len, pos + 4 + 400000))) + '\n'
    pos += 2 + len
  }
  return { items: [], raw }
}
function webpMeta(buf) {
  let raw = '', pos = 12
  while (pos + 8 <= buf.length) {
    const type = latin1(buf.subarray(pos, pos + 4)), len = buf.readUInt32LE(pos + 4)
    if (['EXIF', 'XMP ', 'C2PA'].includes(type)) raw += latin1(buf.subarray(pos + 8, Math.min(pos + 8 + len, pos + 8 + 400000))) + '\n'
    pos += 8 + len + (len & 1)
  }
  return { items: [], raw }
}
function readMeta(buf) {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50) return pngMeta(buf)
    if (buf[0] === 0xff && buf[1] === 0xd8) return jpegMeta(buf)
    if (latin1(buf.subarray(0, 4)) === 'RIFF') return webpMeta(buf)
    if (latin1(buf.subarray(0, 3)) === 'GIF') return { items: [], raw: latin1(buf.subarray(0, 4096)) }
  } catch { /* file aneh: anggap tanpa metadata */ }
  return { items: [], raw: '' }
}

/* ------------------------------------------------------------------ analysis */
export async function analyzeImage(buf) {
  const reasons = [], notes = []
  let strong = false
  const { items, raw: rawMeta } = readMeta(buf)
  for (const [key, value] of items) {
    const k = key.toLowerCase()
    if (k === 'parameters' && /steps:/i.test(value) && /sampler/i.test(value)) { reasons.push('Image-generator parameters (Steps / Sampler) found in PNG metadata'); strong = true }
    if ((k === 'prompt' || k === 'workflow') && /class_type|"nodes"/.test(value)) { reasons.push('ComfyUI workflow found in PNG metadata'); strong = true }
    if (['sd-metadata', 'dream', 'invokeai_metadata'].includes(k)) { reasons.push(`AI generator metadata (${key}) found`); strong = true }
  }
  const raw = rawMeta + '\n' + items.map(([k, v]) => `${k}=${v}`).join('\n')
  if (/trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia/i.test(raw)) { reasons.push('IPTC/XMP marker: made by trained algorithmic media (AI)'); strong = true }
  for (const [re, why] of NAME_RULES) if (re.test(raw) && !reasons.includes(why)) { reasons.push(why); strong = true }
  if (!strong && /c2pa|jumbf/i.test(raw)) notes.push('This file has Content Credentials (C2PA) but they do not mention an AI tool.')

  // Layanan deteksi eksternal (opsional)
  let score = null
  if (API_URL) {
    try {
      const form = new FormData()
      form.append('image', new Blob([buf]), 'work')
      const res = await fetch(API_URL, { method: 'POST', body: form, headers: API_KEY ? { Authorization: 'Bearer ' + API_KEY } : {}, signal: AbortSignal.timeout(10000) })
      const j = await res.json(), p = Number(j.ai_probability ?? j.score)
      if (res.ok && !Number.isNaN(p)) score = Math.min(1, Math.max(0, p))
      else notes.push('The external AI detection service did not return a usable answer; only metadata was checked.')
    } catch { notes.push('The external AI detection service could not be reached; only metadata was checked.') }
  }
  let status = 'clean'
  if (strong || (score !== null && score >= 0.7)) status = 'ai'
  else if (score !== null && score >= 0.4) status = 'maybe'
  if (score !== null) reasons.push(`Detection service score: ${Math.round(score * 100)}% likely AI`)
  if (status === 'clean') notes.push('No AI marker was found in the file. This is not a guarantee: metadata is removed by screenshots, re-exports and social media compression.')
  return { status, reasons, notes, score }
}

/* ---------------------------------------------------------------- routes/gate */
export function registerAiScan(app, { getDb, uploads, need, bad, save, uploadUrl }) {
  const scans = () => (getDb().aiScans ||= {})
  const keyOf = (url) => (typeof url === 'string' && uploadUrl.test(url) && !url.endsWith('.pdf') ? path.basename(url) : null)
  const view = (s) => ({ status: s.status, reasons: s.reasons, notes: s.notes, declared: !!s.declared, policy: POLICY })
  const inflight = new Map()

  /** Ambil hasil pemeriksaan untuk satu file upload; periksa dulu kalau belum pernah. */
  async function ensureScan(url, userId) {
    const key = keyOf(url); if (!key) return null
    if (scans()[key]) return scans()[key]
    if (!inflight.has(key)) inflight.set(key, (async () => {
      let buf; try { buf = await fs.promises.readFile(path.join(uploads, key)) } catch { return null }
      const r = await analyzeImage(buf)
      scans()[key] = { ...r, declared: false, by: userId, at: new Date().toISOString() }
      save(); return scans()[key]
    })().finally(() => inflight.delete(key)))
    return inflight.get(key)
  }

  app.get('/api/ai-scan', need('creator'), async (req, res, next) => {
    try {
      const s = await ensureScan(req.query.url, req.user.id)
      if (!s) return bad(res, 'File not found.', 404)
      res.json(view(s))
    } catch (e) { next(e) }
  })
  app.post('/api/ai-scan/declare', need('creator'), async (req, res, next) => {
    try {
      const s = await ensureScan(req.body.url, req.user.id)
      if (!s) return bad(res, 'File not found.', 404)
      if (s.by !== req.user.id) return bad(res, 'File not found.', 404)
      s.declared = req.body.declared === true; save()
      res.json(view(s))
    } catch (e) { next(e) }
  })

  // Penjaga sebelum POST /api/works dan PUT /api/works/:id: karya yang akan
  // DIPUBLIKASIKAN harus lolos kebijakan AI. Draft selalu boleh.
  app.use('/api/works', async (req, res, next) => {
    try {
      if (!['POST', 'PUT'].includes(req.method) || req.user?.role !== 'creator' || !/^\/?[^/]*$/.test(req.path)) return next()
      const old = req.method === 'PUT' ? getDb().works.find((w) => w.id === req.path.slice(1)) : null
      if (req.method === 'PUT' && (!old || old.creator !== req.user.id)) return next()
      const b = req.body || {}
      const url = keyOf(b.url) ? b.url : old?.url
      if (!url || b.status === 'Draft') return next()
      const s = await ensureScan(url, req.user.id); if (!s) return next()
      if (POLICY === 'block' && (s.status === 'ai' || s.declared)) return bad(res, 'AI-generated works are not accepted on this platform. Save it as a draft or upload a different file.', 422)
      if (s.status === 'ai' && !s.declared) return bad(res, 'Signs of AI generation were found in this file. Tick “This work was made with AI assistance” to publish it with an AI label, or save it as a draft.', 422)
      next()
    } catch (e) { next(e) }
  })

  /** Dipakai workFields(): data AI yang ikut tersimpan di karya. */
  const aiFor = (url) => {
    const s = scans()[keyOf(url)]
    return s ? { ai: { status: s.status, declared: !!s.declared, reasons: s.reasons } } : {}
  }
  return { aiFor }
}
