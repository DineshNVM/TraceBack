import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight, Clock, Columns2, DoorOpen, History, MapPin, ScanSearch, ShieldCheck, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import AskBar from '../components/AskBar'
import Crop from '../components/Crop'
import JourneyMap from '../components/JourneyMap'
import MemoryViewer, { type Highlight } from '../components/MemoryViewer'
import { DemoTag, ErrorNote, Meter, Modal, StatusBadge, VerdictBadge } from '../components/ui'
import { api, imageUrl } from '../lib/api'
import { ago, dayKey, dayLabel, fmtDateTime, fmtTime, pct } from '../lib/format'
import type { SearchResult, Sighting } from '../lib/types'
import { useAsync } from '../lib/useAsync'

export function highlightFor(s: Sighting, name: string): Highlight {
  const conf = s.recognition_score ?? s.detection_confidence
  return { box: s.box, label: name, sub: pct(conf), tone: s.verdict === 'possible' ? 'uncertain' : 'primary' }
}

export default function Find() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [phase, setPhase] = useState<'idle' | 'searching' | 'done'>(q ? 'searching' : 'idle')
  const [res, setRes] = useState<SearchResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [sel, setSel] = useState<Sighting | null>(null)
  const seq = useRef(0)
  const sugg = useAsync(() => api<string[]>('/api/search/suggestions'), [])
  const recent = useAsync(() => api<{ id: number; query: string; label: string | null; status: string; created_at: string }[]>('/api/search/history?limit=8'), [res?.took_ms])

  const run = async (query: string, objectId?: number) => {
    const my = ++seq.current
    setPhase('searching'); setErr(null)
    const started = performance.now()
    try {
      const r = await api<SearchResult>('/api/search', { body: { query, object_id: objectId } })
      // keep the "searching" state on screen long enough to read (UI transition only, never fakes progress)
      const wait = Math.max(0, 650 - (performance.now() - started))
      await new Promise(rs => setTimeout(rs, wait))
      if (my !== seq.current) return
      setRes(r); setSel(r.result); setPhase('done')
    } catch (e) {
      if (my !== seq.current) return
      setErr((e as Error).message); setPhase('idle')
    }
  }

  useEffect(() => { if (q) run(q) }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  const submit = (query: string) => {
    if (query === q) run(query); else setParams({ q: query })
  }

  return (
    <div>
      <motion.div layout className={`mx-auto transition-all duration-700 ${phase === 'idle' && !res ? 'max-w-3xl pt-[8vh]' : 'max-w-[1480px]'}`}>
        {phase === 'idle' && !res && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-8 text-center">
            <div className="eyebrow mb-4 flex items-center justify-center gap-2"><ScanSearch size={13} className="text-cyan" /> Room memory search</div>
            <h1 className="font-display text-[40px] font-medium leading-[1.02] tracking-tight sm:text-[58px]">
              What are you <span className="text-gradient">looking for?</span>
            </h1>
            <p className="mx-auto mt-4 max-w-lg text-[15px] text-mist">Ask in plain words. TraceBack finds the most recent photograph where it was reliably seen and shows you exactly where.</p>
          </motion.div>
        )}
        <div className={phase === 'idle' && !res ? '' : 'mx-auto max-w-3xl'}>
          <AskBar onSubmit={submit} initial={q} autoFocus={params.get('focus') === '1' || (!q && phase === 'idle')} busy={phase === 'searching'}
            suggestions={phase === 'idle' && !res ? sugg.data ?? [] : []} />
        </div>
      </motion.div>

      {err && <div className="mx-auto mt-6 max-w-3xl"><ErrorNote onRetry={() => q && run(q)}>{err}</ErrorNote></div>}

      <AnimatePresence mode="wait">
        {phase === 'searching' && <Searching key="s" query={q} />}
        {phase === 'done' && res && <ResultView key={`r-${res.took_ms}-${q}`} res={res} sel={sel} setSel={setSel} onAlt={(id, name) => run(name, id)} onSuggest={submit} />}
      </AnimatePresence>

      {phase === 'idle' && !res && (recent.data?.length ?? 0) > 0 && (
        <div className="mx-auto mt-14 max-w-3xl">
          <div className="eyebrow mb-3 flex items-center gap-2"><History size={13} /> Recent searches</div>
          <div className="divide-y divide-white/5 overflow-hidden rounded-2xl glass">
            {recent.data!.map(r => (
              <button key={r.id} onClick={() => submit(r.query)} className="flex w-full items-center gap-4 px-5 py-3.5 text-left transition hover:bg-white/[.03]">
                <span className="flex-1 truncate text-[14.5px]">{r.query}</span>
                <span className="hidden text-xs text-mist sm:inline">{r.label}</span>
                <StatusBadge status={r.status as SearchResult['status']} />
                <span className="w-20 text-right font-mono text-[11px] text-mist">{ago(r.created_at)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Searching({ query }: { query: string }) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: .99 }} className="mx-auto mt-10 max-w-[1480px]">
      <div className="relative overflow-hidden rounded-[28px] glass" style={{ aspectRatio: '16/7' }}>
        <div className="absolute inset-0 opacity-50" style={{ backgroundImage: 'linear-gradient(rgba(94,231,255,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(94,231,255,.07) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
        <div className="absolute inset-x-0 top-0 h-24 animate-scan bg-gradient-to-b from-transparent via-cyan/15 to-transparent" />
        <div className="absolute inset-0 grid place-items-center">
          <div className="text-center">
            <div className="relative mx-auto mb-6 grid h-20 w-20 place-items-center">
              <span className="absolute inset-0 rounded-full border border-cyan/30 animate-pulse-ring" />
              <span className="absolute inset-2 rounded-full border border-cyan/40 animate-pulse-ring [animation-delay:.6s]" />
              <Sparkles className="text-cyan" />
            </div>
            <div className="font-display text-2xl tracking-tight">Searching room memory…</div>
            <div className="mt-2 font-mono text-xs text-mist">“{query}”</div>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

function ResultView({ res, sel, setSel, onAlt, onSuggest }: { res: SearchResult; sel: Sighting | null; setSel: (s: Sighting) => void; onAlt: (id: number, name: string) => void; onSuggest: (q: string) => void }) {
  const name = res.object?.name ?? res.label ?? 'Object'
  const [roomFilter, setRoomFilter] = useState<number | 'all'>('all')
  const [dayFilter, setDayFilter] = useState<string>('all')
  const [compare, setCompare] = useState<Sighting[]>([])
  const [compareMode, setCompareMode] = useState(false)

  const rooms = useMemo(() => [...new Map(res.history.map(h => [h.room_id, h.room_name])).entries()], [res])
  const days = useMemo(() => [...new Map(res.history.map(h => [dayKey(h.seen_at), dayLabel(h.seen_at)])).entries()], [res])
  const filtered = res.history.filter(h => (roomFilter === 'all' || h.room_id === roomFilter) && (dayFilter === 'all' || dayKey(h.seen_at) === dayFilter))
  const changes = useMemo(() => positionChanges(res.history), [res])

  if (res.status === 'not_understood' || res.status === 'not_found') {
    return (
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mx-auto mt-10 max-w-3xl">
        <div className="relative overflow-hidden rounded-[28px] glass p-8 sm:p-10">
          <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-rose/10 blur-3xl" />
          <StatusBadge status={res.status} />
          <h2 className="mt-4 font-display text-[28px] font-medium leading-tight tracking-tight">
            {res.status === 'not_found' ? <>No reliable sighting of <span className="text-fog">{name}</span></> : 'I didn’t catch which object you mean'}
          </h2>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-mist">{res.message}</p>
          {res.status === 'not_found' && (
            <ul className="mt-6 space-y-2 text-sm text-fog">
              <li className="flex gap-2"><span className="text-cyan">→</span> Check the room where you usually keep it and run a capture there.</li>
              <li className="flex gap-2"><span className="text-cyan">→</span> Make sure monitoring is running and the object is within the camera’s view.</li>
              {res.object && !res.object.has_references && <li className="flex gap-2"><span className="text-cyan">→</span> Add a reference photo in <Link to="/app/objects" className="text-cyan underline-offset-4 hover:underline">My Objects</Link> so it can be recognised.</li>}
            </ul>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            {['Where are my headphones?', 'Find my wallet', 'Where did I leave my keys?'].map(s => <button key={s} className="chip" onClick={() => onSuggest(s)}>{s}</button>)}
          </div>
          <div className="mt-6 font-mono text-[11px] text-mist">searched {res.rooms_searched} room(s) · {res.stats.captures_in_scope ?? 0} captures in scope · {res.took_ms} ms</div>
        </div>
      </motion.div>
    )
  }

  const s = sel ?? res.result!
  const isBest = s.detection_id === res.result?.detection_id
  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: .6, ease: [0.16, 1, 0.3, 1] }} className="mt-8">
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[11px] text-mist">
        <span className="flex items-center gap-1.5 text-cyan"><ShieldCheck size={13} /> matched {res.understood.target === 'object' ? 'registered object' : 'object category'}: {name}</span>
        <span>· {res.stats.candidate_detections ?? 0} candidate detections in {res.rooms_searched} room(s)</span>
        <span>· {res.stats.reliable_sightings ?? 0} reliable sighting(s)</span>
        <span>· {res.took_ms} ms</span>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <MemoryViewer key={s.detection_id} revealKey={s.detection_id} src={imageUrl(s.capture_id)} width={s.image.width} height={s.image.height}
            highlights={[highlightFor(s, res.fallback ? s.label : name)]} autoFocus={false}
            hud={<ViewerHud s={s} />} />
          <p className="mt-2.5 flex items-center gap-2 px-1 text-[12px] text-mist">
            <Sparkles size={12} className="text-cyan" /> Actual {s.image.source === 'demo' ? 'demo illustration' : s.image.source === 'upload' ? 'uploaded photo' : 'camera capture'} from your history. Double-click or scroll to zoom; toggle the eye to see the original.
          </p>
        </div>

        <motion.aside initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: .25, duration: .7, ease: [0.16, 1, 0.3, 1] }}
          className="relative overflow-hidden rounded-[26px] glass p-6 lg:col-span-4">
          <div className="absolute -right-20 -top-20 h-56 w-56 rounded-full bg-cyan/10 blur-3xl" />
          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <span className="eyebrow">{isBest ? 'Last seen' : 'Earlier sighting'}</span>
              {s.image.source === 'demo' && <DemoTag />}
            </div>
            <h2 className="mt-3 font-display text-[28px] font-medium leading-[1.1] tracking-tight">{name}</h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {isBest ? <StatusBadge status={res.status} /> : <span className="chip !h-7 !text-[11.5px]">Viewing {ago(s.seen_at)}</span>}
              <VerdictBadge verdict={s.verdict} />
            </div>
            {isBest && <p className="mt-4 text-[14px] leading-relaxed text-fog">{res.message}</p>}

            <dl className="mt-6 space-y-4 text-[14px]">
              <Fact icon={<DoorOpen size={15} />} k="Last seen in" v={s.room_name} />
              <Fact icon={<Clock size={15} />} k="Last detected" v={<>{fmtDateTime(s.seen_at)} <span className="text-mist">· {ago(s.seen_at)}</span></>} />
              <Fact icon={<MapPin size={15} />} k="Approximate position" v={s.position ?? 'Position not described'} />
              {s.confirmed_until && <Fact icon={<ShieldCheck size={15} />} k="Scene unchanged until" v={<>{fmtTime(s.confirmed_until)} <span className="text-mist">(identical frames, not re-stored)</span></>} />}
              {!s.in_latest_capture && s.room_latest_capture_at && <Fact icon={<History size={15} />} k={`${s.room_name} latest capture`} v={<>{fmtDateTime(s.room_latest_capture_at)} <span className="text-amber">· not detected there</span></>} />}
            </dl>

            <div className="mt-6 space-y-3.5 rounded-2xl border border-white/5 bg-white/[.02] p-4">
              {s.recognition_score != null && <Meter label="Recognition confidence (is it yours?)" value={s.recognition_score} tone={s.verdict === 'possible' ? 'amber' : 'cyan'} />}
              <Meter label={`Detection confidence (${s.label.toLowerCase()})`} value={s.detection_confidence} tone="violet" />
              {s.verdict === 'category' && res.object && <p className="text-[12px] leading-relaxed text-mist">{res.fallback
                ? <>Matched by category only: TraceBack saw a {s.label.toLowerCase()} here but couldn’t confirm from the photo that it’s your {res.object.name}.</>
                : <>Matched by category only: this object has no usable reference photo, so TraceBack can’t confirm it’s yours.</>}</p>}
            </div>

            {res.newer_uncertain && isBest && (
              <button onClick={() => setSel(res.newer_uncertain!)} className="mt-4 w-full rounded-2xl border border-amber/25 bg-amber/[.06] p-3.5 text-left text-[13px] text-amber/90 transition hover:bg-amber/10">
                A newer but uncertain candidate was seen in {res.newer_uncertain.room_name} {ago(res.newer_uncertain.seen_at)} ({pct(res.newer_uncertain.recognition_score ?? res.newer_uncertain.detection_confidence)}). <span className="underline underline-offset-4">Inspect</span>
              </button>
            )}
            {res.ambiguity_note && isBest && <p className="mt-4 text-[13px] leading-relaxed text-mist">{res.ambiguity_note}</p>}
            {res.alternatives.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 text-[12px] text-mist">{res.object ? 'Several of your objects match. Did you mean:' : 'Show only one of yours:'}</div>
                <div className="flex flex-wrap gap-2">{res.alternatives.map(a => <button key={a.id} className="chip" onClick={() => onAlt(a.id, a.name)}>{a.name}</button>)}</div>
              </div>
            )}
            <div className="mt-6 flex flex-wrap gap-2">
              <Link to={`/app/rooms/${s.room_id}`} className="btn-ghost btn-sm">Open {s.room_name} <ArrowRight size={14} /></Link>
              {!isBest && res.result && <button className="btn-ghost btn-sm" onClick={() => setSel(res.result!)}>Back to latest</button>}
            </div>
          </div>
        </motion.aside>
      </div>

      <section className="mt-10">
        <JourneyMap objectId={res.fallback ? undefined : res.object?.id} category={res.object && !res.fallback ? undefined : res.category} label={name} />
      </section>

      {/* Timeline */}
      <section className="mt-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="eyebrow mb-2">Visual memory</div>
            <h3 className="font-display text-2xl font-medium tracking-tight">Sightings of {name}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className={`chip ${roomFilter === 'all' ? 'chip-active' : ''}`} onClick={() => setRoomFilter('all')}>All rooms</button>
            {rooms.map(([id, n]) => <button key={id} className={`chip ${roomFilter === id ? 'chip-active' : ''}`} onClick={() => setRoomFilter(id)}>{n}</button>)}
            {days.length > 1 && <select className="field !h-8 !w-auto !rounded-full !text-[12.5px]" value={dayFilter} onChange={e => setDayFilter(e.target.value)} aria-label="Filter by date">
              <option value="all">Any date</option>{days.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>}
            <button className={`chip ${compareMode ? 'chip-active' : ''}`} onClick={() => { setCompareMode(c => !c); setCompare([]) }}><Columns2 size={13} /> Compare</button>
          </div>
        </div>

        {changes.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2 text-[12.5px]">
            {changes.slice(0, 3).map((c, i) => (
              <span key={i} className="rounded-full border border-violet/25 bg-violet/[.07] px-3 py-1 text-violet">
                Observed on {c.from} at {fmtTime(c.fromAt)} → {c.to} at {fmtTime(c.toAt)}
              </span>
            ))}
          </div>
        )}
        {compareMode && <p className="mb-3 text-[13px] text-mist">Select two sightings to compare side by side ({compare.length}/2).</p>}

        <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 sm:-mx-0 sm:px-0">
          {filtered.map((h, i) => {
            const active = h.detection_id === s.detection_id
            const picked = compare.some(c => c.detection_id === h.detection_id)
            return (
              <motion.button key={h.detection_id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .05 * Math.min(i, 10) }}
                onClick={() => {
                  if (compareMode) {
                    const next = picked ? compare.filter(c => c.detection_id !== h.detection_id) : [...compare, h].slice(-2)
                    setCompare(next)
                  } else { setSel(h); window.scrollTo({ top: 0, behavior: 'smooth' }) }
                }}
                className={`group relative w-[190px] shrink-0 snap-start overflow-hidden rounded-2xl text-left transition ${active && !compareMode ? 'ring-2 ring-cyan' : picked ? 'ring-2 ring-violet' : 'ring-1 ring-white/10 hover:ring-white/25'}`}>
                <Crop src={imageUrl(h.capture_id, h.image.source === 'demo' ? 'full' : 'thumb')} box={h.box} w={h.image.width} h={h.image.height} className="w-full" aspect={4 / 3} />
                <div className="bg-ink-850/95 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[12px] text-snow">{fmtTime(h.seen_at)}</span>
                    <span className={`h-1.5 w-1.5 rounded-full ${h.verdict === 'possible' ? 'bg-amber' : 'bg-cyan'}`} />
                  </div>
                  <div className="mt-1 truncate text-[12.5px] text-fog">{h.room_name}</div>
                  <div className="truncate text-[11.5px] text-mist">{h.position ?? '—'}</div>
                </div>
                {i === 0 && roomFilter === 'all' && dayFilter === 'all' && <span className="absolute left-2 top-2 rounded-full bg-ink-950/80 px-2 py-0.5 font-mono text-[10px] text-cyan">LATEST</span>}
              </motion.button>
            )
          })}
          {filtered.length === 0 && <div className="py-8 text-sm text-mist">No sightings match these filters.</div>}
        </div>
      </section>

      <Modal open={compareMode && compare.length === 2} onClose={() => setCompare([])} className="max-w-[1300px]">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-xl">Compare sightings</h3>
          <button onClick={() => setCompare([])} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-mist hover:bg-white/10"><X size={18} /></button>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {[...compare].sort((a, b) => a.seen_at.localeCompare(b.seen_at)).map(c => (
            <div key={c.detection_id}>
              <MemoryViewer src={imageUrl(c.capture_id)} width={c.image.width} height={c.image.height} highlights={[highlightFor(c, name)]} controls={false} rounded="rounded-2xl" />
              <div className="mt-2 text-sm"><span className="font-mono">{fmtDateTime(c.seen_at)}</span> · {c.room_name}</div>
              <div className="text-[13px] text-mist">{c.position}</div>
            </div>
          ))}
        </div>
      </Modal>
    </motion.div>
  )
}

function ViewerHud({ s }: { s: Sighting }) {
  return (
    <>
      <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-full bg-ink-950/70 px-3 py-1.5 font-mono text-[11px] tracking-wide text-fog backdrop-blur-md sm:left-4 sm:top-4">
        <span className="h-1.5 w-1.5 rounded-full bg-cyan" />
        {s.room_name.toUpperCase()} · {new Date(s.seen_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · #{s.capture_id}
      </div>
      {s.image.source === 'demo' && <div className="pointer-events-none absolute right-3 top-3 sm:right-4 sm:top-4"><DemoTag className="!bg-ink-950/70" /></div>}
    </>
  )
}

function Fact({ icon, k, v }: { icon: React.ReactNode; k: string; v: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/[.04] text-cyan">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[12px] text-mist">{k}</dt>
        <dd className="mt-0.5 text-snow">{v}</dd>
      </div>
    </div>
  )
}

/** Only report position changes between two actual reliable observations. */
function positionChanges(history: Sighting[]) {
  const rel = history.filter(h => h.verdict !== 'possible').slice().reverse()
  const out: { from: string; to: string; fromAt: string; toAt: string }[] = []
  for (let i = 1; i < rel.length; i++) {
    const a = rel[i - 1], b = rel[i]
    const pa = place(a), pb = place(b)
    if (pa !== pb) out.push({ from: pa, to: pb, fromAt: a.seen_at, toAt: b.seen_at })
  }
  return out.reverse()
}
const place = (s: Sighting) => (s.anchor && s.anchor !== 'floor' ? `the ${s.anchor}` : s.anchor === 'floor' ? 'the floor' : 'another spot') + (s.room_name ? ` (${s.room_name})` : '')
