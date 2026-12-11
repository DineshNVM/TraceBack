const TOKEN_KEY = 'rr.token'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

let onUnauthorized: (() => void) | null = null
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn }

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; form?: FormData; keepalive?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const t = tokenStore.get()
  if (t) headers.Authorization = `Bearer ${t}`
  let body: BodyInit | undefined
  if (opts.form) body = opts.form
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body) }
  let res: Response
  try {
    res = await fetch(path, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, keepalive: opts.keepalive, signal: opts.signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, 'Cannot reach the TraceBack server. Make sure the backend is running (see README).')
  }
  if (res.status === 401 && t) { onUnauthorized?.() }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`
    try {
      const j = await res.json()
      if (typeof j.detail === 'string') msg = j.detail
      else if (Array.isArray(j.detail)) msg = j.detail.map((d: { msg: string; loc?: string[] }) => `${d.loc?.slice(-1)[0] ?? ''}: ${d.msg}`).join('; ')
    } catch { /* not json */ }
    if (res.status === 502 || res.status === 504) msg = 'The TraceBack server is not responding. Is the backend running?'
    throw new ApiError(res.status, msg)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

// `c=2` retires image URLs cached by older versions (they were cached for a day; ids could be reused)
export const imageUrl = (captureId: number, variant: 'full' | 'thumb' = 'full') =>
  `/api/images/${captureId}?variant=${variant}&c=2&t=${encodeURIComponent(tokenStore.get() ?? '')}`
export const refImageUrl = (refId: number) => `/api/references/${refId}/image?c=2&t=${encodeURIComponent(tokenStore.get() ?? '')}`
