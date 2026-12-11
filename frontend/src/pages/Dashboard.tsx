import { motion } from 'motion/react'
import { ArrowUpRight, Boxes, Camera, DoorOpen, History, Plus, Radio } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AskBar from '../components/AskBar'
import Crop from '../components/Crop'
import MemoryViewer from '../components/MemoryViewer'
import { DemoTag, Empty, ErrorNote, StatusBadge } from '../components/ui'
import { api, imageUrl } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ago, fmtTime, pct } from '../lib/format'
import { useMonitor } from '../lib/monitor'
import type { Dashboard as D, MyObject, Room } from '../lib/types'
import { useAsync } from '../lib/useAsync'

const greet = () => { const h = new Date().getHours(); return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

export default function Dashboard() {
  const { user } = useAuth()
  const nav = useNavigate()
  const mon = useMonitor()
  const rooms = useAsync(() => api<Room[]>('/api/rooms'), [], { poll: 8000 })
  const dash = useAsync(() => api<D>('/api/dashboard'), [], { poll: 10000 })
  const objs = useAsync(() => api<MyObject[]>('/api/objects'), [])
  const sugg = useAsync(() => api<string[]>('/api/search/suggestions'), [])
  const searches = useAsync(() => api<{ id: number; query: string; status: string; created_at: string }[]>('/api/search/history?limit=5'), [])
  const [roomId, setRoomId] = useState<number | null>(null)
  useEffect(() => {
    if (rooms.data?.length && !rooms.data.some(r => r.id === roomId)) {
      const withCap = rooms.data.find(r => r.session?.status === 'active') ?? rooms.data.find(r => r.latest_capture) ?? rooms.data[0]
      setRoomId(withCap.id)
    }
  }, [rooms.data, roomId])
  const room = rooms.data?.find(r => r.id === roomId)
  const activeSessions = rooms.data?.filter(r => r.session && r.session.status !== 'stopped') ?? []

  return (
    <div>
      <section className="mb-8 grid items-end gap-6 xl:grid-cols-[1fr_minmax(0,720px)]">
        <div>
          <div className="eyebrow mb-3 flex items-center gap-2">{user?.is_demo && <DemoTag />} Overview</div>
          <h1 className="font-display text-[36px] font-medium leading-[1.04] tracking-tight sm:text-[48px]">
            {greet()}, <span className="text-gradient">{user?.name?.split(' ')[0]}</span>.
          </h1>
          <p className="mt-3 text-[15px] text-mist">
            {dash.data ? <>Your rooms remember <span className="text-snow">{dash.data.counts.captures}</span> photographs, <span className="text-snow">{dash.data.counts.belonging_detections}</span> sightings of belongings and <span className="text-snow">{dash.data.counts.objects}</span> registered objects.</> : 'Loading your visual memory…'}
          </p>
        </div>
        <AskBar onSubmit={q => nav(`/app/find?q=${encodeURIComponent(q)}`)} suggestions={sugg.data?.slice(0, 5) ?? []} />
      </section>

      {(rooms.error || dash.error) && <div className="mb-6"><ErrorNote onRetry={() => { rooms.reload(); dash.reload() }}>{rooms.error || dash.error}</ErrorNote></div>}

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Room viewport */}
        <section className="xl:col-span-8">
          {rooms.data && rooms.data.length === 0 ? (
            <div className="rounded-[28px] glass">
              <Empty icon={<DoorOpen />} title="Give your first room a memory" action={<Link to="/app/rooms" className="btn-primary"><Plus size={16} /> Create a room</Link>}>
                Create a room such as “Bedroom”, connect your webcam and start monitoring. TraceBack will begin remembering where things are.
              </Empty>
            </div>
          ) : (
            <div className="relative">
              <div className="no-scrollbar mb-3 flex items-center gap-2 overflow-x-auto">
                {rooms.data?.map(r => (
                  <button key={r.id} onClick={() => setRoomId(r.id)} className={`chip shrink-0 ${r.id === roomId ? 'chip-active' : ''}`}>
                    {r.session?.status === 'active' && <span className="h-1.5 w-1.5 rounded-full bg-rose" />}
                    {r.name}<span className={`font-mono text-[10.5px] ${r.id === roomId ? 'text-ink-950/60' : 'text-mist'}`}>{r.capture_count}</span>
                  </button>
                ))}
                {!rooms.data && [1, 2, 3].map(i => <div key={i} className="skeleton h-8 w-24 shrink-0 !rounded-full" />)}
              </div>
              {room?.latest_capture ? (
                <MemoryViewer key={room.latest_capture.id} src={imageUrl(room.latest_capture.id)} width={room.latest_capture.width} height={room.latest_capture.height}
                  spotlight={false} rounded="rounded-[28px]"
                  highlights={room.latest_detections.filter(d => d.is_belonging && d.confidence >= .35).slice(0, 6).map(d => ({
                    box: d.box, label: d.sightings.find(s => s.verdict === 'match')?.object_name ?? d.label, sub: pct(d.confidence),
                    tone: d.sightings.some(s => s.verdict === 'match') ? 'primary' as const : 'muted' as const,
                  }))}
                  hud={<>
                    <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap items-center gap-2">
                      <span className="flex items-center gap-2 rounded-full bg-ink-950/70 px-3 py-1.5 font-mono text-[11px] text-fog backdrop-blur-md">
                        {room.session?.status === 'active' && !room.session.stale ? <><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose" /> LIVE MEMORY</> : <><History size={12} /> LATEST MEMORY</>}
                        · {room.name.toUpperCase()} · {fmtTime(room.latest_capture.captured_at)}
                      </span>
                      {room.latest_capture.source === 'demo' && <DemoTag className="!bg-ink-950/70" />}
                    </div>
                  </>} />
              ) : room ? (
                <div className="grid aspect-video place-items-center rounded-[28px] glass">
                  <Empty icon={<Camera />} title={`${room.name} has no memories yet`} action={<Link to={`/app/rooms/${room.id}`} className="btn-primary">Connect camera</Link>}>
                    Connect a camera and start monitoring, or upload a photo of the room.
                  </Empty>
                </div>
              ) : <div className="skeleton aspect-video !rounded-[28px]" />}

              {room && (
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-[12.5px] text-mist">
                  <span className="flex items-center gap-1.5"><Radio size={13} className={room.session?.status === 'active' ? 'text-rose' : ''} />
                    {room.session ? (room.session.stale ? 'Session interrupted (camera page closed?)' : `Monitoring ${room.session.status} · every ${room.session.interval_s}s`) : 'Not monitoring'}
                  </span>
                  <span>{room.cameras.length} camera{room.cameras.length !== 1 && 's'}</span>
                  <span>{room.latest_detections.filter(d => d.is_belonging).length} belongings in latest capture</span>
                  <Link to={`/app/rooms/${room.id}`} className="ml-auto inline-flex items-center gap-1 text-cyan hover:underline">Open room <ArrowUpRight size={13} /></Link>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Memory stream */}
        <aside className="xl:col-span-4">
          <div className="rounded-[28px] glass p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-medium">Memory stream</h2>
              <Link to="/app/activity" className="text-[12.5px] text-mist hover:text-snow">All activity →</Link>
            </div>
            {dash.data && dash.data.recent_sightings.length === 0 && <p className="py-6 text-sm text-mist">Sightings of your registered objects will appear here as captures are analysed.</p>}
            <ol className="relative space-y-1">
              {dash.data && dash.data.recent_sightings.length > 0 && <span className="absolute bottom-3 left-[27px] top-3 w-px bg-gradient-to-b from-cyan/50 via-white/10 to-transparent" />}
              {dash.data?.recent_sightings.slice(0, 7).map((s, i) => (
                <motion.li key={`${s.capture_id}-${s.object_id}`} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * .05 }}>
                  <button onClick={() => nav(`/app/find?q=${encodeURIComponent(s.object_name)}`)} className="group flex w-full items-center gap-3 rounded-2xl p-1.5 text-left transition hover:bg-white/[.04]">
                    <Crop src={imageUrl(s.capture_id)} box={s.box} w={s.w} h={s.h} className="relative h-[42px] w-[42px] shrink-0 rounded-xl ring-1 ring-white/10" ring={false} pad={2.4} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium">{s.object_name}</div>
                      <div className="truncate text-[12px] text-mist">{s.room_name} · {s.position?.replace(/\.$/, '')}</div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-mist">{ago(s.seen_at)}</span>
                  </button>
                </motion.li>
              ))}
              {!dash.data && [1, 2, 3, 4].map(i => <div key={i} className="skeleton my-2 h-12" />)}
            </ol>
          </div>

          <div className="mt-5 rounded-[28px] glass p-5">
            <h2 className="mb-3 font-display text-lg font-medium">Monitoring</h2>
            {activeSessions.length === 0 && mon.status !== 'monitoring' ? (
              <p className="text-sm text-mist">No room is being monitored right now. {user?.is_demo ? 'Demo sessions are recorded samples.' : <Link to="/app/rooms" className="text-cyan hover:underline">Start monitoring →</Link>}</p>
            ) : activeSessions.map(r => (
              <Link key={r.id} to={`/app/rooms/${r.id}`} className="flex items-center gap-3 rounded-xl p-2 hover:bg-white/[.04]">
                <span className={`h-2 w-2 rounded-full ${r.session!.stale ? 'bg-mist' : r.session!.status === 'active' ? 'bg-rose' : 'bg-amber'}`} />
                <span className="flex-1 text-sm">{r.name}</span>
                <span className="font-mono text-[11px] text-mist">{r.session!.stale ? 'interrupted' : `${r.session!.capture_count} stored · ${r.session!.skipped_count} unchanged`}</span>
              </Link>
            ))}
          </div>
        </aside>
      </div>

      {/* belongings */}
      <section className="mt-10">
        <div className="mb-4 flex items-end justify-between">
          <div><div className="eyebrow mb-2">Registered belongings</div><h2 className="font-display text-2xl font-medium tracking-tight">Where your things were last seen</h2></div>
          <Link to="/app/objects" className="btn-ghost btn-sm"><Boxes size={14} /> My Objects</Link>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3 2xl:grid-cols-6">
          {objs.data?.map(o => (
            <button key={o.id} onClick={() => nav(`/app/find?q=${encodeURIComponent(o.name)}`)}
              className="group relative w-[240px] shrink-0 overflow-hidden rounded-[22px] glass p-4 text-left transition hover:-translate-y-0.5 hover:border-cyan/30 sm:w-auto">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-medium">{o.name}</div>
                  <div className="text-[12px] capitalize text-mist">{o.category}</div>
                </div>
                {o.last_seen?.capture_id && o.last_seen.box && (
                  <Crop src={imageUrl(o.last_seen.capture_id)} box={o.last_seen.box} w={o.last_seen.w ?? 16} h={o.last_seen.h ?? 9} className="h-11 w-11 shrink-0 rounded-xl ring-1 ring-white/10" ring={false} pad={2.2} />
                )}
              </div>
              <div className="mt-4 text-[12.5px] text-fog">{o.last_seen?.room_name ? <>{o.last_seen.room_name} · {ago(o.last_seen.seen_at)}</> : 'No sighting yet'}</div>
              <div className="mt-2"><StatusBadge status={o.last_seen?.status ?? 'not_found'} className="!text-[10.5px]" /></div>
            </button>
          ))}
          {objs.data?.length === 0 && <div className="col-span-full rounded-[22px] border border-dashed border-white/10 p-6 text-sm text-mist">Register personal belongings (e.g. “My Black Headphones”) with a reference photo so TraceBack can recognise <em>your</em> object, not just any headphones. <Link to="/app/objects" className="text-cyan hover:underline">Register one →</Link></div>}
        </div>
      </section>

      <section className="mt-10 grid gap-5 lg:grid-cols-2">
        <div className="rounded-[28px] glass p-5">
          <h2 className="mb-3 font-display text-lg font-medium">Recently detected</h2>
          <div className="flex flex-wrap gap-2">
            {dash.data?.recent_detected.map(d => (
              <button key={d.category} onClick={() => nav(`/app/find?q=${encodeURIComponent(d.label)}`)} className="chip !h-auto !py-1.5">
                <span className="text-snow">{d.label}</span><span className="text-mist">· {d.room_name} · {ago(d.seen_at)}</span>
              </button>
            ))}
            {dash.data?.recent_detected.length === 0 && <p className="text-sm text-mist">Nothing detected yet.</p>}
          </div>
        </div>
        <div className="rounded-[28px] glass p-5">
          <h2 className="mb-3 font-display text-lg font-medium">Recent searches</h2>
          <div className="space-y-1">
            {searches.data?.map(s => (
              <button key={s.id} onClick={() => nav(`/app/find?q=${encodeURIComponent(s.query)}`)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/[.04]">
                <span className="flex-1 truncate text-sm">{s.query}</span>
                <StatusBadge status={s.status as never} className="!text-[10.5px]" />
                <span className="w-16 text-right font-mono text-[11px] text-mist">{ago(s.created_at)}</span>
              </button>
            ))}
            {searches.data?.length === 0 && <p className="text-sm text-mist">Your searches will appear here.</p>}
          </div>
        </div>
      </section>
    </div>
  )
}
