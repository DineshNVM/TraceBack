import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, DoorOpen, Expand, Footprints, MapPin, Pause, Play, Route, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { api, imageUrl } from '../lib/api'
import { fmtDateTime, fmtTime } from '../lib/format'
import type { Journey, JourneyStop } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import Crop from './Crop'
import MemoryViewer from './MemoryViewer'
import { DemoTag, Empty, ErrorNote, Modal } from './ui'

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString()
function span(s: JourneyStop) {
  if (s.first_seen === s.last_seen) return fmtTime(s.first_seen)
  return sameDay(s.first_seen, s.last_seen) ? `${fmtTime(s.first_seen)} – ${fmtTime(s.last_seen)}` : `${fmtDateTime(s.first_seen)} – ${fmtDateTime(s.last_seen)}`
}
function sessionLabel(s: Journey['sessions'][number]) {
  const end = s.ended_at ? fmtTime(s.ended_at) : 'now'
  return `${s.room_name} · ${fmtDateTime(s.started_at)} – ${end} · ${s.capture_count} photos`
}

/**
 * Movement map: every place an object was observed, in order, drawn on the room's real photo.
 * Stops are groups of consecutive sightings at the same spot; lines are the moves between them.
 */
export default function JourneyMap({ objectId, category, label }: { objectId?: number; category?: string | null; label: string }) {
  const [sessionId, setSessionId] = useState<number | 'all'>('all')
  const [uncertain, setUncertain] = useState(false)
  const qs = new URLSearchParams()
  if (objectId) qs.set('object_id', String(objectId)); else if (category) qs.set('category', category)
  if (sessionId !== 'all') qs.set('session_id', String(sessionId))
  if (uncertain) qs.set('include_possible', 'true')
  const j = useAsync(() => api<Journey>(`/api/journey?${qs}`), [objectId, category, sessionId, uncertain])
  const data = j.data
  const [sel, setSel] = useState<number>(1)
  const [roomTab, setRoomTab] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [open, setOpen] = useState<JourneyStop | null>(null)

  // default selection: the latest stop, and its room
  useEffect(() => {
    if (!data?.stops.length) return
    const last = data.stops[data.stops.length - 1]
    setSel(last.index); setRoomTab(last.room_id); setPlaying(false)
  }, [data])

  const stop = data?.stops.find(s => s.index === sel) ?? null
  useEffect(() => { if (stop) setRoomTab(stop.room_id) }, [stop?.index]) // eslint-disable-line react-hooks/exhaustive-deps

  // "play route": step through the stops
  useEffect(() => {
    if (!playing || !data) return
    const id = window.setInterval(() => {
      setSel(i => {
        if (i >= data.stops.length) { setPlaying(false); return i }
        return i + 1
      })
    }, 1500)
    return () => clearInterval(id)
  }, [playing, data])

  if (j.error) return <ErrorNote onRetry={j.reload}>{j.error}</ErrorNote>
  if (!data) return <div className="skeleton h-[420px] !rounded-[28px]" />

  const n = data.stops.length
  const room = data.rooms.find(r => r.room_id === roomTab) ?? data.rooms[0]
  const isDemo = data.stops.some(s => s.image.source === 'demo')

  return (
    <div className="rounded-[28px] glass p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow mb-2 flex items-center gap-2"><Route size={12} /> Movement map {isDemo && <DemoTag />}</div>
          <h3 className="font-display text-2xl font-medium tracking-tight">Where {label} has been</h3>
          {n > 0 && (
            <p className="mt-1 text-[13px] text-mist">
              {n} place{n === 1 ? '' : 's'} · {data.summary.moves} move{data.summary.moves === 1 ? '' : 's'}
              {data.summary.room_changes > 0 && <> · {data.summary.room_changes} room change{data.summary.room_changes === 1 ? '' : 's'}</>}
              {' '}· {data.summary.observations} observation{data.summary.observations === 1 ? '' : 's'} from {fmtDateTime(data.summary.first_seen!)} to {fmtDateTime(data.summary.last_seen!)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="field !h-9 !w-auto max-w-[340px] !rounded-full !text-[12.5px]" value={sessionId} aria-label="Recording session"
            onChange={e => setSessionId(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
            <option value="all">All history</option>
            {data.sessions.map(s => <option key={s.id} value={s.id}>Recording: {sessionLabel(s)}</option>)}
          </select>
          <label className="chip cursor-pointer select-none">
            <input type="checkbox" className="accent-cyan" checked={uncertain} onChange={e => setUncertain(e.target.checked)} /> Include uncertain
          </label>
          {n > 1 && (
            <button className={`chip ${playing ? 'chip-active' : ''}`} onClick={() => { if (!playing && sel >= n) setSel(1); setPlaying(p => !p) }}>
              {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play route'}
            </button>
          )}
        </div>
      </div>

      {n === 0 ? (
        <Empty icon={<Footprints />} title="No movements recorded">
          {sessionId !== 'all' ? `${label} was not observed reliably during this recording.` : `TraceBack has no reliable sightings of ${label} yet.`}
          {!uncertain && ' Try including uncertain sightings.'}
        </Empty>
      ) : (
        <>
          {/* route strip */}
          <div className="no-scrollbar -mx-1 mb-5 flex items-stretch gap-0 overflow-x-auto px-1 pb-2">
            {data.stops.map((s, i) => {
              const mv = i > 0 ? data.moves[i - 1] : null
              const active = s.index === sel
              const last = i === n - 1
              return (
                <Fragment key={s.index}>
                  {mv && (
                    <div className="flex shrink-0 flex-col items-center justify-center px-1.5 text-[10.5px]">
                      <div className={`flex items-center ${mv.cross_room ? 'text-violet' : 'text-cyan/80'}`}>
                        <span className={`h-px w-7 ${mv.cross_room ? 'bg-violet/60' : 'bg-cyan/50'}`} />
                        <ChevronRight size={13} className="-ml-1" />
                      </div>
                      <span className={`mt-1 whitespace-nowrap font-mono ${mv.cross_room ? 'text-violet' : 'text-mist'}`}>
                        {mv.cross_room ? <span className="inline-flex items-center gap-1"><DoorOpen size={10} />room</span> : 'moved'}
                      </span>
                    </div>
                  )}
                  <button onClick={() => { setSel(s.index); setPlaying(false) }}
                    className={`relative w-[178px] shrink-0 rounded-2xl p-3 text-left transition ${active ? 'bg-cyan/[.08] ring-1 ring-cyan/60' : 'bg-white/[.03] ring-1 ring-white/10 hover:ring-white/25'}`}>
                    <div className="flex items-center gap-2">
                      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full font-mono text-[11px] font-semibold ${last ? 'bg-cyan text-ink-950' : 'bg-violet/80 text-white'}`}>{s.index}</span>
                      <span className="truncate text-[13px] font-medium">{s.room_name}</span>
                    </div>
                    <div className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-fog">{s.position ?? 'Position not described'}</div>
                    <div className="mt-1.5 font-mono text-[10.5px] text-mist">{span(s)} · {s.captures} photo{s.captures === 1 ? '' : 's'}</div>
                    {last && <span className="absolute right-2.5 top-2.5 font-mono text-[9.5px] tracking-wider text-cyan">LAST SEEN</span>}
                  </button>
                </Fragment>
              )
            })}
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* room plan drawn on the room's real photo */}
            <div className="lg:col-span-8">
              {data.rooms.length > 1 && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {data.rooms.map(r => (
                    <button key={r.room_id} className={`chip ${room?.room_id === r.room_id ? 'chip-active' : ''}`} onClick={() => setRoomTab(r.room_id)}>
                      {r.room_name} <span className="font-mono text-[11px] opacity-70">{r.stops.length}</span>
                    </button>
                  ))}
                </div>
              )}
              {room?.background && <RoomPlan data={data} roomId={room.room_id} bg={room.background} sel={sel} onSel={i => { setSel(i); setPlaying(false) }} />}
              {room?.background && (
                <p className="mt-2 text-[12px] leading-relaxed text-mist">
                  Background: latest {room.background.source === 'demo' ? 'demo illustration' : 'photo'} of {room.room_name} ({fmtDateTime(room.background.captured_at)}).
                  Numbered pins mark where {label} was observed in the photos at each stop; solid lines are direct moves, dashed lines mean it went to another room in between.
                </p>
              )}
            </div>

            {/* selected stop */}
            <div className="lg:col-span-4">
              <AnimatePresence mode="wait">
                {stop && (
                  <motion.div key={stop.index} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="rounded-2xl bg-white/[.03] p-4 ring-1 ring-white/10">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="font-mono text-[11px] tracking-wider text-mist">STOP {stop.index} OF {n}</span>
                      <div className="flex gap-1">
                        <button aria-label="Previous stop" disabled={stop.index <= 1} onClick={() => { setSel(stop.index - 1); setPlaying(false) }} className="grid h-8 w-8 place-items-center rounded-full text-fog hover:bg-white/10 disabled:opacity-30"><ChevronLeft size={16} /></button>
                        <button aria-label="Next stop" disabled={stop.index >= n} onClick={() => { setSel(stop.index + 1); setPlaying(false) }} className="grid h-8 w-8 place-items-center rounded-full text-fog hover:bg-white/10 disabled:opacity-30"><ChevronRight size={16} /></button>
                      </div>
                    </div>
                    <button onClick={() => setOpen(stop)} className="group relative block w-full overflow-hidden rounded-xl" title="Open the photograph">
                      <Crop src={imageUrl(stop.capture_id)} box={stop.box} w={stop.image.width} h={stop.image.height} aspect={4 / 3} className="w-full" />
                      <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-ink-950/80 px-2 py-1 text-[11px] text-fog opacity-0 transition group-hover:opacity-100"><Expand size={11} /> Open photo</span>
                    </button>
                    <div className="mt-3 flex items-start gap-2 text-[14px]"><MapPin size={15} className="mt-0.5 shrink-0 text-cyan" /><div><div className="font-medium">{stop.room_name}</div><div className="text-fog">{stop.position ?? 'Position not described'}</div></div></div>
                    <dl className="mt-3 space-y-1.5 text-[12.5px]">
                      <div className="flex justify-between gap-3"><dt className="text-mist">Observed</dt><dd className="text-right font-mono">{span(stop)}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-mist">Photos at this spot</dt><dd className="font-mono">{stop.captures}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-mist">Best confidence</dt><dd className="font-mono">{Math.round((stop.score ?? stop.confidence) * 100)}%{stop.verdict === 'possible' && ' · uncertain'}</dd></div>
                      {stop.index > 1 && (() => {
                        const mv = data.moves[stop.index - 2]
                        return <div className="flex justify-between gap-3"><dt className="text-mist">Arrived</dt><dd className="text-right">{mv.cross_room ? `from ${data.stops[stop.index - 2].room_name}` : 'moved within the room'}, between {fmtTime(mv.left_after)} and {fmtTime(mv.arrived_by)}</dd></div>
                      })()}
                    </dl>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} className="max-w-[1200px]">
        {open && (
          <>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl">Stop {open.index} · {open.room_name}</h3>
                <p className="text-[12.5px] text-mist">{open.position} · last photo at this spot {fmtDateTime(open.last_seen)}</p>
              </div>
              <button onClick={() => setOpen(null)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-mist hover:bg-white/10"><X size={18} /></button>
            </div>
            <MemoryViewer src={imageUrl(open.capture_id)} width={open.image.width} height={open.image.height} rounded="rounded-2xl"
              highlights={[{ box: open.box, label, sub: `stop ${open.index}`, tone: open.verdict === 'possible' ? 'uncertain' : 'primary' }]} />
          </>
        )}
      </Modal>
    </div>
  )
}

function RoomPlan({ data, roomId, bg, sel, onSel }: { data: Journey; roomId: number; bg: NonNullable<Journey['rooms'][number]['background']>; sel: number; onSel: (i: number) => void }) {
  const stops = data.stops.filter(s => s.room_id === roomId)
  const W = 1000, H = Math.round(1000 * bg.height / bg.width)
  const lastIndex = data.stops[data.stops.length - 1].index
  const segs = useMemo(() => stops.slice(1).map((b, k) => {
    const a = stops[k]
    return { a, b, direct: b.index === a.index + 1 }
  }), [stops])
  const selStop = stops.find(s => s.index === sel)
  return (
    <div className="relative overflow-hidden rounded-2xl bg-ink-900 ring-1 ring-white/10" style={{ aspectRatio: `${bg.width}/${bg.height}` }}>
      <img src={imageUrl(bg.id)} alt="" className="absolute inset-0 h-full w-full object-fill" style={{ filter: 'brightness(.5) saturate(.65)' }} />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(5,8,20,.55))]" />
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <defs>
          <marker id="jm-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#5ee7ff" />
          </marker>
          <filter id="jm-glow"><feGaussianBlur stdDeviation="4" /></filter>
        </defs>
        {segs.map(({ a, b, direct }, k) => {
          const x1 = a.center[0] * W, y1 = a.center[1] * H, x2 = b.center[0] * W, y2 = b.center[1] * H
          // gentle curve so back-and-forth moves don't overlap
          const mx = (x1 + x2) / 2 - (y2 - y1) * 0.18, my = (y1 + y2) / 2 + (x2 - x1) * 0.18
          const d = `M${x1},${y1} Q${mx},${my} ${x2},${y2}`
          const hot = b.index === sel || a.index === sel
          return (
            <g key={`${a.index}-${b.index}`}>
              {direct && <path d={d} fill="none" stroke="#5ee7ff" strokeOpacity={hot ? .5 : .2} strokeWidth={10} filter="url(#jm-glow)" />}
              <motion.path d={d} fill="none" stroke={direct ? '#5ee7ff' : '#a78bfa'} strokeWidth={hot ? 3.5 : 2.5} strokeLinecap="round"
                strokeDasharray={direct ? undefined : '10 10'} markerEnd={direct ? 'url(#jm-arrow)' : undefined} vectorEffect="non-scaling-stroke"
                initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: hot ? 1 : .75 }} transition={{ duration: .9, delay: .15 * k, ease: 'easeInOut' }} />
            </g>
          )
        })}
      </svg>
      {selStop && (
        <motion.div key={`box-${selStop.index}`} initial={{ opacity: 0, scale: 1.08 }} animate={{ opacity: 1, scale: 1 }} className="brackets pointer-events-none absolute"
          style={{ left: `${selStop.box[0] * 100}%`, top: `${selStop.box[1] * 100}%`, width: `${(selStop.box[2] - selStop.box[0]) * 100}%`, height: `${(selStop.box[3] - selStop.box[1]) * 100}%`, ['--l' as string]: '12px' }} />
      )}
      {stops.map(s => {
        const active = s.index === sel
        const isLast = s.index === lastIndex
        return (
          <button key={s.index} onClick={() => onSel(s.index)} aria-label={`Stop ${s.index}`}
            className="group absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${s.center[0] * 100}%`, top: `${s.center[1] * 100}%` }}>
            {isLast && <span className="absolute inset-0 rounded-full bg-cyan/60 animate-pulse-ring" />}
            <motion.span initial={{ scale: 0 }} animate={{ scale: active ? 1.18 : 1 }} transition={{ type: 'spring', stiffness: 320, damping: 18 }}
              className={`relative grid h-8 w-8 place-items-center rounded-full font-mono text-[12px] font-bold shadow-[0_0_0_3px_rgba(5,8,20,.75)] ${isLast ? 'bg-cyan text-ink-950' : 'bg-violet text-white'} ${active ? 'ring-2 ring-white' : ''}`}>
              {s.index}
            </motion.span>
            <span className={`absolute whitespace-nowrap rounded-md bg-ink-950/85 px-1.5 py-0.5 font-mono text-[10.5px] ${s.center[1] > .9 ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${s.center[0] > .88 ? 'right-0' : s.center[0] < .12 ? 'left-0' : 'left-1/2 -translate-x-1/2'} ${active ? 'text-snow' : 'text-fog opacity-80 group-hover:opacity-100'}`}>
              {fmtTime(s.first_seen)}
            </span>
          </button>
        )
      })}
    </div>
  )
}
