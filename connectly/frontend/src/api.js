export const API_BASE = ''

export async function api(path, opts = {}) {
  const url = API_BASE + path
  const config = {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  }
  if (opts.body && typeof opts.body === 'object') {
    config.body = JSON.stringify(opts.body)
  }
  const resp = await fetch(url, config)
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`)
  return data
}
