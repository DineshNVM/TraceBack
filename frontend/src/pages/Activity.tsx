import { motion } from 'motion/react'
import { ArrowDownUp, Boxes, Camera, DoorOpen, Eye, Radio, ScanSearch, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorNote, PageHeader } from '../components/ui'
import { api } from '../lib/api'
import { dayKey, dayLabel, fmtTime } from '../lib/format'
import type { ActivityItem, Room } from '../lib/types'
import { useAsync } from '../lib/useAsync'

const KINDS = [
  { id: '', label: 'Everything' },
  { id: 'detection', label: 'Sightings', icon: Eye, color: 'text-cyan bg-cyan/10' },
  { id: 'capture', label: 'Captures', icon: Camera, color: 'text-azure bg-azure/10' },
  { id: 'monitoring', label: 'Monitoring', icon: Radio, color: 'text-rose bg-rose/10' },
  { id: 'search', label: 'Searches', icon: ScanSearch, color: 'text-violet bg-violet/10' },
  { id: 'object', label: 'Objects', icon: Boxes, color: 'text-mint bg-mint/10' },
  { id: 'room', label: 'Rooms', icon: DoorOpen, color: 'text-fog bg-white/5' },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck, color: 'text-amber bg-amber/10' },
]

export default function Activity() {
  const [kind, setKind] = useState('')
  const [room, setRoom] = useState('')
  const [order, setOrder] = useState<'desc' | 'asc'>('desc')
  const rooms = useAsync(() => api<Room[]>('/api/rooms'), [])
  const items = useAsync(() => api<ActivityItem[]>(`/api/activity?limit=300&order=${order}${kind ? `&kind=${kind}` : ''}${room ? `&room_id=${room}` : ''}`), [kind, room, order], { poll: 15000 })
  const visible = (items.data ?? []).filter(i => i.kind !== 'demo_seed')
  const groups: [string, ActivityItem[]][] = []
  for (const it of visible) {
    const k = dayKey(it.created_at)
    const last = groups[groups.length - 1]
    if (last && last[0] === k) last[1].push(it); else groups.push([k, [it]])
  }
  return (
    <div>
      <PageHeader eyebrow="History" title="Activity">Everything TraceBack did: captures, sightings, monitoring sessions, searches and privacy actions.</PageHeader>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        {KINDS.map(k => <button key={k.id} className={`chip ${kind === k.id ? 'chip-active' : ''}`} onClick={() => setKind(k.id)}>{k.label}</button>)}
        <div className="ml-auto flex gap-2">
          <select className="field !h-9 !w-auto !rounded-full !text-[13px]" value={room} onChange={e => setRoom(e.target.value)} aria-label="Filter by room">
            <option value="">All rooms</option>{rooms.data?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button className="chip" onClick={() => setOrder(o => (o === 'desc' ? 'asc' : 'desc'))}><ArrowDownUp size={13} /> {order === 'desc' ? 'Newest first' : 'Oldest first'}</button>
        </div>
      </div>
      {items.error && <ErrorNote onRetry={items.reload}>{items.error}</ErrorNote>}
      {items.loading && !items.data && <div className="space-y-3">{[1, 2, 3, 4, 5].map(i => <div key={i} className="skeleton h-14" />)}</div>}
      {items.data && visible.length === 0 && <p className="py-10 text-center text-mist">No activity matches these filters.</p>}
      <div className="space-y-10">
        {groups.map(([k, list]) => (
          <section key={k}>
            <h2 className="sticky top-[72px] z-10 -mx-2 mb-3 bg-ink-950/70 px-2 py-2 font-display text-lg font-medium backdrop-blur-md">{dayLabel(list[0].created_at)}</h2>
            <ol className="relative ml-[19px] border-l border-white/10">
              {list.map((it, i) => {
                const meta = KINDS.find(x => x.id === it.kind) ?? KINDS[6]
                const Icon = meta.icon ?? DoorOpen
                const q = it.kind === 'search' ? it.message.match(/“(.+)”|"(.+)"/) : null
                return (
                  <motion.li key={it.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 12) * .02 }} className="relative pb-2 pl-8">
                    <span className={`absolute -left-[16px] top-2 grid h-8 w-8 place-items-center rounded-full ring-4 ring-ink-950 ${meta.color}`}><Icon size={14} /></span>
                    <div className="flex flex-wrap items-baseline gap-x-3 rounded-2xl px-3 py-2.5 transition hover:bg-white/[.03]">
                      <span className="w-[72px] shrink-0 font-mono text-[11.5px] text-mist">{fmtTime(it.created_at)}</span>
                      <span className="flex-1 text-[14px] text-fog">{it.message}</span>
                      {it.room_name && <span className="text-[12px] text-mist">{it.room_name}</span>}
                      {q && <Link to={`/app/find?q=${encodeURIComponent(q[1] ?? q[2])}`} className="text-[12px] text-cyan hover:underline">search again</Link>}
                    </div>
                  </motion.li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}
