export const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'

export const fmtDateTime = (iso?: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso)
  const today = new Date()
  const y = new Date(); y.setDate(today.getDate() - 1)
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === today.toDateString()) return `Today, ${t}`
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${t}`
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${t}`
}

export function ago(iso?: string | null, now = Date.now()): string {
  if (!iso) return 'never'
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} h ${m % 60 ? `${m % 60} min ` : ''}ago`
  const d = Math.floor(h / 24)
  return `${d} day${d > 1 ? 's' : ''} ago`
}

export const pct = (v?: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`)

export const dayKey = (iso: string) => new Date(iso).toDateString()
export const dayLabel = (iso: string) => {
  const d = new Date(iso); const t = new Date()
  if (d.toDateString() === t.toDateString()) return 'Today'
  const y = new Date(); y.setDate(t.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
}
