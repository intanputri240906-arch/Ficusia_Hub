const NET = 'Cannot reach the server. Check your connection and try again.'
async function parse(res) {
  let data = null
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) { const e = new Error(data?.error || 'Something went wrong. Please try again.'); e.status = res.status; throw e }
  return data
}
const guard = (p) => p.catch((e) => { throw e.status ? e : Object.assign(new Error(NET), { status: 0 }) })

export const api = (method, path, body) => guard(fetch('/api' + path, {
  method, credentials: 'same-origin',
  headers: { 'X-Requested-With': 'ficusia', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
  ...(body !== undefined && { body: JSON.stringify(body) }),
}).then(parse))

/** Upload a file to the server. kind: 'avatar' | 'work' | 'cv'. Resolves to the stored URL. */
export const upload = (kind, file) => guard(fetch('/api/upload?kind=' + kind, {
  method: 'POST', credentials: 'same-origin',
  headers: { 'X-Requested-With': 'ficusia', 'Content-Type': file.type || 'application/octet-stream' }, body: file,
}).then(parse)).then((r) => r.url)
