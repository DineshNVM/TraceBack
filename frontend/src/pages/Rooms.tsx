import { motion } from 'motion/react'
import { BedDouble, Briefcase, ChefHat, DoorOpen, Library, MoreHorizontal, Pencil, Plus, Sofa, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Confirm, DemoTag, Empty, ErrorNote, Modal, PageHeader, Spinner, useToast } from '../components/ui'
import { api, imageUrl } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ago } from '../lib/format'
import { useMonitor } from '../lib/monitor'
import type { Room } from '../lib/types'
import { useAsync } from '../lib/useAsync'

export const KINDS = [
  { id: 'bedroom', label: 'Bedroom', icon: BedDouble },
  { id: 'living', label: 'Living Room', icon: Sofa },
  { id: 'study', label: 'Study Room', icon: Library },
  { id: 'kitchen', label: 'Kitchen', icon: ChefHat },
  { id: 'office', label: 'Office', icon: Briefcase },
  { id: 'custom', label: 'Custom', icon: DoorOpen },
]
export const kindIcon = (k: string) => KINDS.find(x => x.id === k)?.icon ?? DoorOpen

export default function Rooms() {
  const { user } = useAuth()
  const rooms = useAsync(() => api<Room[]>('/api/rooms'), [], { poll: 10000 })
  const [open, setOpen] = useState(false)
  const [renaming, setRenaming] = useState<Room | null>(null)
  const [deleting, setDeleting] = useState<Room | null>(null)
  const mon = useMonitor()
  const toast = useToast()
  const demo = !!user?.is_demo
  return (
    <div>
      <PageHeader eyebrow="Spaces" title="Rooms" actions={!user?.is_demo && <button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> New room</button>}>
        Each room has its own camera, monitoring settings and visual history.
      </PageHeader>
      {rooms.error && <ErrorNote onRetry={rooms.reload}>{rooms.error}</ErrorNote>}
      {rooms.data?.length === 0 && (
        <div className="rounded-[28px] glass"><Empty icon={<DoorOpen />} title="No rooms yet" action={<button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> Create your first room</button>}>Start with the room where things go missing most often.</Empty></div>
      )}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {!rooms.data && !rooms.error && [1, 2, 3].map(i => <div key={i} className="skeleton aspect-[16/11] !rounded-[26px]" />)}
        {rooms.data?.map((r, i) => {
          const Icon = kindIcon(r.kind)
          const live = r.session?.status === 'active' && !r.session.stale
          return (
            <motion.div key={r.id} className="relative" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * .06 }}>
              <Link to={`/app/rooms/${r.id}`} className="group relative block aspect-[16/11] overflow-hidden rounded-[26px] hairline bg-ink-850">
                {r.latest_capture ? (
                  <img src={imageUrl(r.latest_capture.id, 'thumb')} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80 transition duration-700 group-hover:scale-[1.04] group-hover:opacity-100" />
                ) : (
                  <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_50%_40%,rgba(94,231,255,.10),transparent_60%)]"><Icon size={46} className="text-white/10" /></div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/30 to-transparent" />
                <div className="absolute left-4 top-4 flex items-center gap-2">
                  {live ? <span className="flex items-center gap-1.5 rounded-full bg-rose/90 px-2.5 py-1 text-[11px] font-semibold text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> LIVE</span>
                    : r.session?.status === 'paused' ? <span className="rounded-full bg-amber/90 px-2.5 py-1 text-[11px] font-semibold text-ink-950">PAUSED</span> : null}
                  {r.latest_capture?.source === 'demo' && <DemoTag className="!bg-ink-950/70" />}
                </div>
                <div className="absolute inset-x-0 bottom-0 p-5">
                  <div className="flex items-center gap-2 text-[12px] text-mist"><Icon size={14} /> {KINDS.find(k => k.id === r.kind)?.label}</div>
                  <div className="mt-1 font-display text-[24px] font-medium tracking-tight">{r.name}</div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-fog">
                    <span>{r.capture_count} captures</span>
                    <span>{r.cameras.length} camera{r.cameras.length !== 1 && 's'}</span>
                    <span>{r.latest_capture ? `updated ${ago(r.latest_capture.captured_at)}` : 'no captures yet'}</span>
                  </div>
                </div>
              </Link>
              {!demo && <RoomMenu room={r} onRename={() => setRenaming(r)} onDelete={() => setDeleting(r)} />}
            </motion.div>
          )
        })}
      </div>
      <CreateRoom open={open} onClose={() => setOpen(false)} />
      <RenameRoom room={renaming} onClose={() => setRenaming(null)} onSaved={() => rooms.reload(true)} />
      <Confirm open={!!deleting} onClose={() => setDeleting(null)} title={`Delete ${deleting?.name ?? 'room'}?`} confirmLabel="Delete room"
        body={<>This permanently deletes the room, its cameras and all {deleting?.capture_count ?? 0} photos and detections from it. This cannot be undone.</>}
        onConfirm={async () => {
          const r = deleting!
          if (mon.room?.id === r.id) await mon.release()   // switch the camera off first if it is on in this room
          await api(`/api/rooms/${r.id}`, { method: 'DELETE' })
          setDeleting(null); rooms.reload(true); toast(`${r.name} deleted`)
        }} />
    </div>
  )
}

function CreateRoom({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState('bedroom')
  const [name, setName] = useState('Bedroom')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const nav = useNavigate()
  const toast = useToast()
  return (
    <Modal open={open} onClose={onClose} className="max-w-lg">
      <h3 className="font-display text-2xl font-medium">New room</h3>
      <p className="mt-1 text-sm text-mist">Pick a type, give it a name. You’ll connect a camera next.</p>
      <div className="mt-5 grid grid-cols-3 gap-2">
        {KINDS.map(k => (
          <button key={k.id} onClick={() => { setKind(k.id); if (!touched) setName(k.id === 'custom' ? '' : k.label) }}
            className={`flex flex-col items-center gap-2 rounded-2xl border p-3 text-[12.5px] transition ${kind === k.id ? 'border-cyan/60 bg-cyan/10 text-snow' : 'border-white/10 text-fog hover:border-white/25'}`}>
            <k.icon size={20} className={kind === k.id ? 'text-cyan' : ''} />{k.label}
          </button>
        ))}
      </div>
      <form className="mt-5 space-y-3" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setErr(null)
        try {
          const r = await api<Room>('/api/rooms', { body: { name, kind } })
          toast(`${r.name} created`); onClose(); nav(`/app/rooms/${r.id}`)
        } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
      }}>
        <input className="field" value={name} onChange={e => { setName(e.target.value); setTouched(true) }} placeholder="Room name" required maxLength={80} autoFocus />
        {err && <ErrorNote>{err}</ErrorNote>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || !name.trim()}>{busy && <Spinner size={14} />}Create room</button>
        </div>
      </form>
    </Modal>
  )
}

function RoomMenu({ room, onRename, onDelete }: { room: Room; onRename: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={ref} className="absolute right-3 top-3 z-10">
      <button onClick={() => setOpen(o => !o)} aria-label={`Options for ${room.name}`} aria-expanded={open}
        className="grid h-9 w-9 place-items-center rounded-full bg-ink-950/70 text-fog ring-1 ring-white/15 backdrop-blur-md transition hover:bg-ink-950 hover:text-snow">
        <MoreHorizontal size={17} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 w-44 rounded-2xl glass-strong p-1.5 text-[13.5px] shadow-xl">
          <button role="menuitem" onClick={() => { setOpen(false); onRename() }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-fog hover:bg-white/5 hover:text-snow"><Pencil size={14} /> Rename</button>
          <button role="menuitem" onClick={() => { setOpen(false); onDelete() }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-rose hover:bg-rose/10"><Trash2 size={14} /> Delete room</button>
        </div>
      )}
    </div>
  )
}

export function RenameRoom({ room, onClose, onSaved }: { room: Room | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState('custom')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const toast = useToast()
  useEffect(() => { if (room) { setName(room.name); setKind(room.kind); setErr(null) } }, [room])
  return (
    <Modal open={!!room} onClose={onClose} className="max-w-md">
      <h3 className="font-display text-xl font-medium">Rename room</h3>
      <form className="mt-4 space-y-3" onSubmit={async e => {
        e.preventDefault(); if (!room) return
        setBusy(true); setErr(null)
        try {
          await api(`/api/rooms/${room.id}`, { method: 'PATCH', body: { name: name.trim(), kind } })
          toast(`Renamed to ${name.trim()}`); onSaved(); onClose()
        } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
      }}>
        <input className="field" value={name} onChange={e => setName(e.target.value)} placeholder="Room name" required maxLength={80} autoFocus />
        <select className="field" value={kind} onChange={e => setKind(e.target.value)} aria-label="Room type">
          {KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        {err && <ErrorNote>{err}</ErrorNote>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || !name.trim() || (name.trim() === room?.name && kind === room?.kind)}>{busy && <Spinner size={14} />}Save</button>
        </div>
      </form>
    </Modal>
  )
}
