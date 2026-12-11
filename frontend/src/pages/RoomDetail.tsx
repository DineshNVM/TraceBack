import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, ArrowLeft, Camera, CameraOff, Info, Pause, Pencil, Play, Power, RefreshCw, ScanLine, Settings2, ShieldCheck, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import MemoryViewer from '../components/MemoryViewer'
import { Confirm, DemoTag, Drawer, Empty, ErrorNote, Modal, Spinner, VerdictBadge, useToast } from '../components/ui'
import { api, imageUrl } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ago, fmtDateTime, fmtTime, pct } from '../lib/format'
import { useMonitor } from '../lib/monitor'
import type { Capture, CaptureResult, Meta, Room, Settings } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { KINDS, RenameRoom, kindIcon } from './Rooms'

const INTERVALS = [5, 15, 30, 60]

export default function RoomDetail() {
  const id = Number(useParams().id)
  const { user } = useAuth()
  const demo = !!user?.is_demo
  const mon = useMonitor()
  const toast = useToast()
  const nav = useNavigate()
  const room = useAsync(() => api<Room>(`/api/rooms/${id}`), [id], { poll: 6000 })
  const caps = useAsync(() => api<Capture[]>(`/api/rooms/${id}/captures?limit=48`), [id], { poll: 8000 })
  const settings = useAsync(() => api<Settings>('/api/settings'), [])
  const meta = useAsync(() => api<Meta>('/api/meta'), [])
  const [consentOpen, setConsentOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [viewCap, setViewCap] = useState<number | null>(null)
  const [interval, setIntervalSel] = useState<number>(15)
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState<string | null>(null)
  const [actionErr, setActionErr] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const here = mon.room?.id === id
  const r = room.data
  useEffect(() => { if (r) setIntervalSel(r.capture_interval_s ?? settings.data?.capture_interval_s ?? 15) }, [r?.id, settings.data?.capture_interval_s]) // eslint-disable-line react-hooks/exhaustive-deps
  // refresh captures as monitoring stores new ones
  useEffect(() => { if (here && mon.lastCapture && !mon.lastCapture.skipped) { caps.reload(true); room.reload(true) } }, [mon.lastCapture?.capture_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn: () => Promise<unknown>) => { setActionErr(null); try { await fn() } catch (e) { setActionErr((e as Error).message) } finally { room.reload(true) } }

  const connect = (deviceId?: string) => {
    if (!settings.data?.camera_consent_at) { setConsentOpen(true); return }
    act(() => mon.connect({ id, name: r!.name }, deviceId))
  }

  const onUpload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true); setUploadResult(null); setActionErr(null)
    try {
      let stored = 0, dets = 0
      for (const f of Array.from(files)) {
        const fd = new FormData(); fd.append('file', f); fd.append('source', 'upload')
        const res = await api<CaptureResult>(`/api/rooms/${id}/captures`, { form: fd })
        if (!res.skipped) { stored++; dets += res.detections?.length ?? 0 }
      }
      setUploadResult(`${stored} photo(s) analysed · ${dets} object(s) detected`)
      caps.reload(true); room.reload(true)
    } catch (e) { setActionErr((e as Error).message) } finally { setUploading(false); if (fileRef.current) fileRef.current.value = '' }
  }

  if (room.error) return <ErrorNote onRetry={room.reload}>{room.error}</ErrorNote>
  if (!r) return <div className="skeleton aspect-video !rounded-[28px]" />
  const Icon = kindIcon(r.kind)
  const latest = r.latest_capture
  const stale = r.session?.status === 'active' && r.session.stale && !(here && mon.status === 'monitoring')
  const detectorDown = meta.data && !meta.data.detector.available

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link to="/app/rooms" aria-label="Back to rooms" className="grid h-10 w-10 place-items-center rounded-full glass text-fog hover:text-snow"><ArrowLeft size={18} /></Link>
          <div>
            <div className="flex items-center gap-2 text-[12px] text-mist"><Icon size={13} /> {KINDS.find(k => k.id === r.kind)?.label} {demo && <DemoTag />}</div>
            <h1 className="font-display text-[32px] font-medium leading-tight tracking-tight sm:text-[40px]">{r.name}</h1>
          </div>
        </div>
        {!demo && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost btn-sm" onClick={() => setRenameOpen(true)}><Pencil size={14} /> Rename</button>
            <button className="btn-ghost btn-sm" onClick={() => setSettingsOpen(true)}><Settings2 size={15} /> Room settings</button>
            <button className="btn-danger btn-sm" onClick={() => setDeleteOpen(true)}><Trash2 size={14} /> Delete room</button>
          </div>
        )}
      </div>

      {!demo && mon.room && !here && (mon.stream || mon.status === 'requesting') && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-cyan/25 bg-cyan/[.06] p-4 text-sm text-fog">
          <Camera size={17} className="shrink-0 text-cyan" /> <span>Your camera is currently on in <b className="text-snow">{mon.room.name}</b>. One room can use the camera at a time.</span>
          <div className="ml-auto flex gap-2">
            <Link to={`/app/rooms/${mon.room.id}`} className="btn-ghost btn-sm">Go to {mon.room.name}</Link>
            <button className="btn-danger btn-sm" onClick={() => act(mon.release)}><Power size={14} /> Turn camera off</button>
          </div>
        </div>
      )}
      {detectorDown && <div className="mb-4"><ErrorNote>Object detector not available: {meta.data!.detector.error}</ErrorNote></div>}
      {stale && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber/25 bg-amber/[.06] p-4 text-sm text-amber/90">
          <AlertTriangle size={17} /> A monitoring session is still marked active but no captures have arrived. The page that was capturing was probably closed.
          <button className="btn-ghost btn-sm ml-auto" onClick={() => act(() => api(`/api/monitoring/${r.session!.id}/stop`, { body: { reason: 'interrupted' } }))}>Mark as stopped</button>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-12">
        <section className="xl:col-span-8">
          <div className="relative">
            {here && mon.stream ? <LiveStage /> : latest ? (
              <MemoryViewer key={latest.id} src={imageUrl(latest.id)} width={latest.width} height={latest.height} spotlight={false} rounded="rounded-[28px]"
                highlights={r.latest_detections.filter(d => d.is_belonging).slice(0, 8).map(d => ({ box: d.box, label: d.sightings.find(s => s.verdict === 'match')?.object_name ?? d.label, sub: pct(d.confidence), tone: d.confidence < .4 ? 'uncertain' as const : 'primary' as const }))}
                secondary={r.latest_detections.filter(d => !d.is_belonging).map(d => ({ box: d.box, label: d.label, sub: pct(d.confidence) }))}
                hud={<div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-full bg-ink-950/70 px-3 py-1.5 font-mono text-[11px] text-fog backdrop-blur-md">
                  <span className="h-1.5 w-1.5 rounded-full bg-mist" />CAMERA OFF · LATEST MEMORY {fmtDateTime(latest.captured_at).toUpperCase()}</div>} />
            ) : (
              <div className="grid aspect-video place-items-center rounded-[28px] glass">
                <Empty icon={<Camera />} title="No camera connected">{demo ? 'Demo rooms contain recorded sample illustrations only.' : 'Connect your webcam to preview the room, then start monitoring.'}</Empty>
              </div>
            )}
          </div>

          {/* controls */}
          {demo ? (
            <div className="mt-4 flex items-start gap-3 rounded-2xl glass p-4 text-sm text-mist">
              <Info size={17} className="mt-0.5 shrink-0 text-amber" />
              The demo environment is read-only and never uses your camera. Create an account to connect a webcam and monitor your own rooms.
            </div>
          ) : (
            <div className="mt-4 rounded-[24px] glass p-3 sm:p-4">
              <div className="flex flex-wrap items-center gap-2">
                {here && mon.status === 'requesting' ? (
                  <>
                    <button className="btn-primary" disabled><Spinner /> Starting camera…</button>
                    <button className="btn-danger" onClick={() => act(mon.release)}><Power size={15} /> Cancel</button>
                  </>
                ) : !here || !mon.stream ? (
                  <button className="btn-primary" disabled={!!detectorDown || (!!mon.room && !here)} onClick={() => connect()}>
                    <Camera size={16} /> Connect camera
                  </button>
                ) : (
                  <>
                    {mon.status === 'ready' && <button className="btn-primary" onClick={() => act(() => mon.start(interval))}><Play size={16} /> Start monitoring</button>}
                    {mon.status === 'monitoring' && <button className="btn-ghost" onClick={() => act(mon.pause)}><Pause size={15} /> Pause</button>}
                    {mon.status === 'paused' && <button className="btn-primary" onClick={() => act(mon.resume)}><Play size={16} /> Resume</button>}
                    <button className="btn-ghost" disabled={mon.busy} onClick={() => act(mon.captureNow)}><ScanLine size={15} /> Capture now</button>
                    <button className="btn-danger" onClick={() => act(mon.release)} title="Stops monitoring and switches the camera off">
                      <Power size={15} /> {mon.status === 'ready' ? 'Turn camera off' : 'Stop & turn camera off'}
                    </button>
                  </>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {here && mon.devices.length > 1 && (
                    <select className="field !h-10 !w-auto max-w-[220px] !rounded-full" value={mon.deviceId ?? ''} onChange={e => act(() => mon.switchDevice(e.target.value))} aria-label="Camera">
                      {mon.devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
                    </select>
                  )}
                  <select className="field !h-10 !w-auto !rounded-full" value={interval} aria-label="Capture interval"
                    onChange={e => { const v = Number(e.target.value); setIntervalSel(v); if (here) mon.setIntervalS(v) }}>
                    {INTERVALS.map(s => <option key={s} value={s}>Every {s < 60 ? `${s}s` : `${s / 60} min`}</option>)}
                  </select>
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => onUpload(e.target.files)} />
                  <button className="btn-ghost" disabled={uploading || !!detectorDown} onClick={() => fileRef.current?.click()} title="Analyse a photo of this room">
                    {uploading ? <Spinner size={15} /> : <Upload size={15} />} Upload photo
                  </button>
                </div>
              </div>
              {here && mon.error && (
                <div className="mt-3 flex items-start gap-3 rounded-2xl border border-rose/25 bg-rose/[.06] p-3.5 text-sm">
                  <CameraOff size={17} className="mt-0.5 shrink-0 text-rose" />
                  <div><div className="font-medium text-rose">{mon.error.message}</div>{mon.error.recover && <div className="mt-1 text-mist">{mon.error.recover}</div>}</div>
                  <button className="btn-ghost btn-sm ml-auto" onClick={() => connect(mon.deviceId ?? undefined)}>Retry</button>
                </div>
              )}
              {actionErr && <div className="mt-3"><ErrorNote>{actionErr}</ErrorNote></div>}
              {uploadResult && <div className="mt-3 text-sm text-mint">{uploadResult}</div>}
              <p className="mt-3 flex items-start gap-2 px-1 text-[12px] leading-relaxed text-mist">
                <ShieldCheck size={13} className="mt-0.5 shrink-0 text-cyan" />
                Frames are captured only while this browser tab is open, sent to your local TraceBack server and analysed there. Unchanged frames are skipped and not stored. Closing the tab or revoking permission ends monitoring.
              </p>
            </div>
          )}
        </section>

        <aside className="xl:col-span-4">
          <div className="rounded-[28px] glass p-5">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="font-display text-lg font-medium">Latest analysis</h2>
              {latest && <span className="font-mono text-[11px] text-mist">{ago(latest.captured_at)}</span>}
            </div>
            <p className="mb-4 text-[12px] text-mist">{latest ? `${latest.source === 'demo' ? 'Sample annotations' : `Model ${latest.model} · ${latest.inference_ms ?? '—'} ms`}` : 'No captures yet'}</p>
            <ul className="space-y-1">
              {r.latest_detections.filter(d => d.is_belonging).map(d => (
                <li key={d.id} className="rounded-xl px-2.5 py-2 hover:bg-white/[.03]">
                  <div className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-cyan" />
                    <span className="flex-1 text-[13.5px]">{d.label}</span>
                    <span className="font-mono text-[11.5px] text-fog">{pct(d.confidence)}</span>
                  </div>
                  {d.position && <div className="ml-3.5 text-[12px] text-mist">{d.position}</div>}
                  {d.sightings.map(s => <div key={s.object_id} className="ml-3.5 mt-1 flex items-center gap-2 text-[12px]"><VerdictBadge verdict={s.verdict} /> {s.object_name} <span className="font-mono text-mist">{pct(s.score)}</span></div>)}
                </li>
              ))}
              {latest && r.latest_detections.filter(d => d.is_belonging).length === 0 && <li className="text-sm text-mist">No belongings detected in the latest capture.</li>}
            </ul>
            {r.latest_detections.some(d => !d.is_belonging) && (
              <div className="mt-4 border-t border-white/5 pt-3 text-[12px] text-mist">Landmarks: {[...new Set(r.latest_detections.filter(d => !d.is_belonging).map(d => d.label.toLowerCase()))].join(', ')}</div>
            )}
          </div>
          <div className="mt-5 rounded-[28px] glass p-5 text-sm">
            <h2 className="mb-3 font-display text-lg font-medium">Cameras</h2>
            {r.cameras.length === 0 && <p className="text-mist">None yet.</p>}
            {r.cameras.map(c => (
              <div key={c.id} className="flex items-center gap-2 py-1.5">
                <Camera size={14} className={here && mon.camera?.id === c.id && mon.stream ? 'text-mint' : 'text-mist'} />
                <span className="flex-1 truncate">{c.label}</span>
                <span className="font-mono text-[11px] text-mist">{c.last_seen_at ? ago(c.last_seen_at) : '—'}</span>
                {!demo && <button aria-label="Remove camera" onClick={() => act(() => api(`/api/cameras/${c.id}`, { method: 'DELETE' }))} className="grid h-7 w-7 place-items-center rounded-full text-mist hover:bg-white/10 hover:text-rose"><X size={13} /></button>}
              </div>
            ))}
          </div>
        </aside>
      </div>

      <section className="mt-10">
        <div className="mb-4 flex items-end justify-between">
          <div><div className="eyebrow mb-2">Visual memory</div><h2 className="font-display text-2xl font-medium tracking-tight">Recent captures</h2></div>
          <span className="font-mono text-[11px] text-mist">{r.capture_count} stored</span>
        </div>
        {caps.data?.length === 0 && <p className="text-sm text-mist">Captures will appear here once monitoring runs or you upload a photo.</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {caps.data?.map(c => (
            <button key={c.id} onClick={() => setViewCap(c.id)} className="group relative aspect-video overflow-hidden rounded-2xl hairline bg-ink-850 text-left">
              <img src={imageUrl(c.id, 'thumb')} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
              <div className="absolute inset-0 bg-gradient-to-t from-ink-950/90 via-transparent" />
              <div className="absolute inset-x-2.5 bottom-2 flex items-center justify-between font-mono text-[10.5px] text-fog">
                <span>{fmtTime(c.captured_at)}</span><span>{c.detections?.filter(d => d.is_belonging).length ?? 0} obj</span>
              </div>
              {c.source !== 'camera' && <span className="absolute left-2 top-2 rounded bg-ink-950/75 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-amber">{c.source}</span>}
            </button>
          ))}
        </div>
      </section>

      <CaptureModal id={viewCap} onClose={() => setViewCap(null)} canDelete={!demo} onDeleted={() => { setViewCap(null); caps.reload(true); room.reload(true); toast('Capture deleted') }} onChanged={() => caps.reload(true)} />
      <ConsentModal open={consentOpen} onClose={() => setConsentOpen(false)} onAccept={async () => {
        await api('/api/settings/camera-consent', { method: 'POST' }); await settings.reload(true); setConsentOpen(false)
        act(() => mon.connect({ id, name: r.name }))
      }} />
      <RenameRoom room={renameOpen ? r : null} onClose={() => setRenameOpen(false)} onSaved={() => room.reload(true)} />
      <Confirm open={deleteOpen} onClose={() => setDeleteOpen(false)} title={`Delete ${r.name}?`} confirmLabel="Delete room"
        body={<>This permanently deletes the room, its cameras and all {r.capture_count} photos and detections from it. This cannot be undone.</>}
        onConfirm={async () => {
          if (here) await mon.release()
          await api(`/api/rooms/${id}`, { method: 'DELETE' })
          setDeleteOpen(false); nav('/app/rooms'); toast(`${r.name} deleted`)
        }} />
      <RoomSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} room={r} onSaved={() => room.reload(true)} onDeleted={async () => { if (here) await mon.release(); nav('/app/rooms'); toast(`${r.name} deleted`) }} />
    </div>
  )
}

function LiveStage() {
  const m = useMonitor()
  const v = useRef<HTMLVideoElement>(null)
  const [, tick] = useState(0)
  const [dims, setDims] = useState({ w: 16, h: 9 })
  useEffect(() => { if (v.current && m.stream) { v.current.srcObject = m.stream; v.current.play().catch(() => {}) } }, [m.stream])
  useEffect(() => { const id = setInterval(() => tick(x => x + 1), 500); return () => clearInterval(id) }, [])
  const lc = m.lastCapture
  const secs = m.nextAt ? Math.max(0, Math.ceil((m.nextAt - Date.now()) / 1000)) : null
  const live = m.status === 'monitoring'
  return (
    <div className="relative overflow-hidden rounded-[28px] bg-black hairline" style={{ aspectRatio: `${dims.w}/${dims.h}` }}>
      <video ref={v} muted playsInline className="absolute inset-0 h-full w-full object-contain" onLoadedMetadata={e => setDims({ w: e.currentTarget.videoWidth || 16, h: e.currentTarget.videoHeight || 9 })} />
      {/* last analysed frame's detections, clearly labelled with their capture time */}
      {lc?.detections && !lc.error && (
        <div className="pointer-events-none absolute inset-0">
          {lc.detections.filter(d => d.confidence >= .3).map(d => (
            <div key={d.id} className="absolute" style={{ left: `${d.box[0] * 100}%`, top: `${d.box[1] * 100}%`, width: `${(d.box[2] - d.box[0]) * 100}%`, height: `${(d.box[3] - d.box[1]) * 100}%` }}>
              <div className="brackets absolute inset-0" style={{ ['--l' as string]: '12px' }} />
              <span className="absolute -top-6 left-0 whitespace-nowrap rounded bg-ink-950/75 px-1.5 py-0.5 font-mono text-[10.5px] text-cyan">{d.category} {pct(d.confidence)}</span>
            </div>
          ))}
        </div>
      )}
      <button onClick={() => m.release()} aria-label="Turn camera off" title="Turn camera off"
        className="absolute right-4 top-4 z-10 flex items-center gap-2 rounded-full bg-ink-950/75 px-3.5 py-2 text-[12.5px] font-medium text-snow ring-1 ring-white/15 backdrop-blur-md transition hover:bg-rose hover:ring-rose">
        <Power size={14} /> Camera off
      </button>
      {live && <div className="pointer-events-none absolute inset-x-0 top-0 h-20 animate-scan bg-gradient-to-b from-transparent via-cyan/10 to-transparent" />}
      <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap items-center gap-2 font-mono text-[11px]">
        <span className={`flex items-center gap-2 rounded-full px-3 py-1.5 backdrop-blur-md ${live ? 'bg-rose/85 text-white' : m.status === 'paused' ? 'bg-amber/90 text-ink-950' : 'bg-ink-950/70 text-fog'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${live ? 'animate-pulse bg-white' : m.status === 'paused' ? 'bg-ink-950' : 'bg-mint'}`} />
          {live ? 'MONITORING' : m.status === 'paused' ? 'PAUSED — NOT CAPTURING' : 'CAMERA ON — NOT CAPTURING'}
        </span>
        {live && <span className="rounded-full bg-ink-950/70 px-3 py-1.5 text-fog backdrop-blur-md">{m.busy ? 'ANALYSING…' : `NEXT IN ${secs ?? '—'}s`}</span>}
      </div>
      <div className="pointer-events-none absolute bottom-4 left-4 right-4 flex flex-wrap items-end justify-between gap-2 font-mono text-[11px] text-fog">
        <span className="rounded-full bg-ink-950/70 px-3 py-1.5 backdrop-blur-md">{m.stored} stored · {m.unchanged} unchanged skipped</span>
        <AnimatePresence mode="wait">
          {lc && (
            <motion.span key={lc.at} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={`rounded-full px-3 py-1.5 backdrop-blur-md ${lc.error ? 'bg-rose/80 text-white' : 'bg-ink-950/70'}`}>
              {lc.error ? lc.error : lc.skipped && lc.reason === 'unchanged' ? `${fmtTime(lc.at)} · scene unchanged` : `boxes from ${new Date(lc.at).toLocaleTimeString()} · ${lc.detections?.length ?? 0} objects · ${lc.inference_ms} ms`}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

function CaptureModal({ id, onClose, canDelete, onDeleted, onChanged }: { id: number | null; onClose: () => void; canDelete: boolean; onDeleted: () => void; onChanged?: () => void }) {
  const cap = useAsync(() => (id ? api<Capture>(`/api/captures/${id}`) : Promise.resolve(undefined)), [id])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const c = cap.data
  const reanalyse = async () => {
    setBusy(true)
    try { cap.setData(await api<Capture>(`/api/captures/${id}/reanalyse`, { method: 'POST' })); onChanged?.(); toast('Photo re-analysed with the latest detector') }
    catch (e) { toast(e instanceof Error ? e.message : 'Re-analysis failed') }
    finally { setBusy(false) }
  }
  return (
    <Modal open={id != null} onClose={onClose} className="max-w-[1200px]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl">{c ? `${c.room_name} · ${fmtDateTime(c.captured_at)}` : 'Capture'}</h3>
          {c && <p className="text-[12.5px] text-mist">{c.source === 'demo' ? 'Demo illustration with sample annotations' : `${c.source === 'upload' ? 'Uploaded photo' : 'Camera capture'} · ${c.model} · ${c.inference_ms} ms`}{c.confirmed_until && ` · scene unchanged until ${fmtTime(c.confirmed_until)}`}</p>}
        </div>
        <div className="flex gap-2">
          {canDelete && c && c.source !== 'demo' && <button className="btn-ghost btn-sm" disabled={busy} onClick={reanalyse} title="Run the current detector on this photo again"><RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> {busy ? 'Re-analysing…' : 'Re-analyse'}</button>}
          {canDelete && c && <button className="btn-danger btn-sm" onClick={() => setConfirm(true)}><Trash2 size={14} /> Delete</button>}
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-mist hover:bg-white/10"><X size={18} /></button>
        </div>
      </div>
      {c ? (
        <>
          <MemoryViewer src={imageUrl(c.id)} width={c.width} height={c.height} spotlight={false} rounded="rounded-2xl"
            highlights={(c.detections ?? []).filter(d => d.is_belonging).map(d => ({ box: d.box, label: d.sightings.find(s => s.verdict === 'match')?.object_name ?? d.label, sub: pct(d.confidence), tone: d.confidence < .4 ? 'uncertain' as const : 'primary' as const }))}
            secondary={(c.detections ?? []).filter(d => !d.is_belonging).map(d => ({ box: d.box, label: d.label, sub: pct(d.confidence) }))} />
          <div className="mt-3 flex flex-wrap gap-2">{(c.detections ?? []).filter(d => d.is_belonging).map(d => <span key={d.id} className="chip !h-7">{d.label} <span className="font-mono text-mist">{pct(d.confidence)}</span></span>)}</div>
          {(c.detections ?? []).length === 0 && <p className="mt-3 text-sm text-mist">No objects were detected in this photograph.</p>}
        </>
      ) : <div className="skeleton aspect-video" />}
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Delete this capture?" body="The photograph and all detections in it are permanently removed. Sightings that relied on it disappear from search."
        onConfirm={async () => { await api(`/api/captures/${id}`, { method: 'DELETE' }); onDeleted() }} />
    </Modal>
  )
}

function ConsentModal({ open, onClose, onAccept }: { open: boolean; onClose: () => void; onAccept: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal open={open} onClose={onClose} className="max-w-lg">
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-cyan/10 text-cyan"><Camera /></div>
      <h3 className="font-display text-2xl font-medium">Before TraceBack uses your camera</h3>
      <ul className="mt-4 space-y-2.5 text-[14px] leading-relaxed text-fog">
        <li>• The camera turns on only when you press <b>Connect camera</b>, and a red indicator is shown whenever frames are being captured.</li>
        <li>• Frames are photos taken at your chosen interval, not video. They are sent to <b>your own TraceBack server</b> (this machine), analysed locally and never uploaded to third-party services.</li>
        <li>• You can pause, stop or turn the camera off at any time; images can be deleted individually or all at once, and old images are removed by your retention setting.</li>
        <li>• Only monitor spaces where everyone present is aware of and agrees to it.</li>
      </ul>
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Not now</button>
        <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); try { await onAccept() } finally { setBusy(false) } }}>{busy && <Spinner size={14} />}I understand, continue</button>
      </div>
    </Modal>
  )
}

function RoomSettings({ open, onClose, room, onSaved, onDeleted }: { open: boolean; onClose: () => void; room: Room; onSaved: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(room.name)
  const [kind, setKind] = useState(room.kind)
  const [interval, setInterval_] = useState<string>(room.capture_interval_s ? String(room.capture_interval_s) : '')
  const [err, setErr] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const toast = useToast()
  useEffect(() => { setName(room.name); setKind(room.kind); setInterval_(room.capture_interval_s ? String(room.capture_interval_s) : '') }, [room, open])
  return (
    <Drawer open={open} onClose={onClose} title="Room settings">
      <form className="space-y-5" onSubmit={async e => {
        e.preventDefault(); setErr(null)
        try { await api(`/api/rooms/${room.id}`, { method: 'PATCH', body: { name, kind, capture_interval_s: interval ? Number(interval) : null } }); onSaved(); toast('Room updated'); onClose() }
        catch (e) { setErr((e as Error).message) }
      }}>
        <label className="block"><span className="mb-1.5 block text-[13px] text-mist">Name</span><input className="field" value={name} onChange={e => setName(e.target.value)} maxLength={80} required /></label>
        <label className="block"><span className="mb-1.5 block text-[13px] text-mist">Type</span>
          <select className="field" value={kind} onChange={e => setKind(e.target.value)}>{KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="block"><span className="mb-1.5 block text-[13px] text-mist">Default capture interval</span>
          <select className="field" value={interval} onChange={e => setInterval_(e.target.value)}>
            <option value="">Use account default</option>{[5, 15, 30, 60].map(s => <option key={s} value={s}>Every {s} seconds</option>)}
          </select></label>
        {err && <ErrorNote>{err}</ErrorNote>}
        <button className="btn-primary">Save changes</button>
      </form>
      <div className="mt-10 rounded-2xl border border-rose/20 p-4">
        <div className="font-medium text-rose">Delete room</div>
        <p className="mt-1 text-sm text-mist">Removes the room, its cameras and all {room.capture_count} captures permanently.</p>
        <button className="btn-danger btn-sm mt-3" onClick={() => setConfirm(true)}><Trash2 size={14} /> Delete {room.name}</button>
      </div>
      <Confirm open={confirm} onClose={() => setConfirm(false)} title={`Delete ${room.name}?`} body="This cannot be undone. All photographs and detection history of this room are permanently deleted."
        onConfirm={async () => { await api(`/api/rooms/${room.id}`, { method: 'DELETE' }); onClose(); onDeleted() }} />
    </Drawer>
  )
}
