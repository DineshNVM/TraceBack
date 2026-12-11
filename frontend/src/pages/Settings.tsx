import { Cpu, HardDrive, RefreshCw, Lock, ShieldCheck, SlidersHorizontal, Trash2, User as UserIcon, Video } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Confirm, ErrorNote, PageHeader, useToast } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { fmtDateTime } from '../lib/format'
import { useMonitor } from '../lib/monitor'
import type { Meta, Settings as S } from '../lib/types'
import { useAsync } from '../lib/useAsync'

export default function Settings() {
  const { user, logout, refresh } = useAuth()
  const ro = !!user?.is_demo
  const st = useAsync(() => api<S>('/api/settings'), [])
  const meta = useAsync(() => api<Meta>('/api/meta'), [])
  const toast = useToast()
  const nav = useNavigate()
  const mon = useMonitor()
  const [name, setName] = useState(user?.name ?? '')
  const [perm, setPerm] = useState<string>('unknown')
  const [confirm, setConfirm] = useState<null | 'history' | 'searches' | 'account'>(null)
  useEffect(() => {
    navigator.permissions?.query({ name: 'camera' as PermissionName }).then(p => { setPerm(p.state); p.onchange = () => setPerm(p.state) }).catch(() => setPerm('unknown'))
  }, [])

  const patch = async (body: Partial<S>) => {
    try { st.setData(await api<S>('/api/settings', { method: 'PATCH', body })); toast('Settings saved') } catch (e) { toast((e as Error).message, 'error') }
  }
  const s = st.data
  const [reanalysing, setReanalysing] = useState(false)
  const reanalyse = async () => {
    setReanalysing(true)
    try {
      const r = await api<{ reanalysed: number; outdated: number }>('/api/captures/reanalyse', { method: 'POST' })
      toast(r.outdated === 0 ? 'All photos already use the latest detector' : `${r.reanalysed} photo${r.reanalysed === 1 ? '' : 's'} re-analysed`)
    } catch (e) { toast(e instanceof Error ? e.message : 'Re-analysis failed') }
    finally { setReanalysing(false) }
  }
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Control" title="Settings & privacy">You decide what is captured, how long it’s kept and when it’s deleted.</PageHeader>
      {ro && <div className="mb-6 rounded-2xl border border-amber/25 bg-amber/[.06] p-4 text-sm text-amber/90">Settings are read-only in the demo environment.</div>}
      {st.error && <ErrorNote onRetry={st.reload}>{st.error}</ErrorNote>}

      <Section icon={<UserIcon size={17} />} title="Account">
        <Row label="Name"><div className="flex gap-2"><input className="field" value={name} onChange={e => setName(e.target.value)} disabled={ro} maxLength={120} />
          <button className="btn-ghost shrink-0" disabled={ro || name === user?.name} onClick={async () => { await api('/api/auth/me', { method: 'PATCH', body: { name } }); await refresh(); toast('Name updated') }}>Save</button></div></Row>
        <Row label="Email"><span className="text-fog">{user?.email}</span></Row>
        <Row label="Session"><button className="btn-ghost btn-sm" onClick={async () => { await mon.release(); logout(); nav('/') }}>Sign out</button></Row>
      </Section>

      <Section icon={<Video size={17} />} title="Camera">
        <Row label="Browser permission" hint="Managed by your browser. TraceBack never turns the camera on by itself.">
          <span className={`font-medium ${perm === 'granted' ? 'text-mint' : perm === 'denied' ? 'text-rose' : 'text-fog'}`}>{perm === 'prompt' ? 'Will ask when you connect' : perm}</span>
        </Row>
        <Row label="TraceBack camera consent" hint="Shown before the first camera connection.">
          {s?.camera_consent_at ? <div className="flex items-center gap-3"><span className="text-fog">Given {fmtDateTime(s.camera_consent_at)}</span>
            <button className="btn-ghost btn-sm" disabled={ro} onClick={async () => { await mon.release(); st.setData(await api<S>('/api/settings/camera-consent?revoke=true', { method: 'POST' })); toast('Consent revoked; camera released') }}>Revoke</button></div>
            : <span className="text-mist">Not given</span>}
        </Row>
      </Section>

      <Section icon={<SlidersHorizontal size={17} />} title="Monitoring">
        <Row label="Default capture interval">
          <select className="field !w-auto" disabled={ro || !s} value={s?.capture_interval_s ?? 15} onChange={e => patch({ capture_interval_s: Number(e.target.value) })}>
            {[5, 15, 30, 60].map(v => <option key={v} value={v}>Every {v} seconds</option>)}
          </select>
        </Row>
        <Toggle label="Skip unchanged frames" hint="If the scene hasn’t changed, don’t store a new photo or re-run the model; the previous photo is marked as confirmed instead." value={s?.skip_unchanged_frames} disabled={ro} onChange={v => patch({ skip_unchanged_frames: v })} />
        <Row label="Detection threshold" hint="Higher = fewer, more confident detections.">
          <div className="flex items-center gap-3"><input type="range" min={0.15} max={0.6} step={0.05} disabled={ro || !s} value={s?.min_confidence ?? .25}
            onChange={e => st.setData(s ? { ...s, min_confidence: Number(e.target.value) } : s)} onPointerUp={e => patch({ min_confidence: Number((e.target as HTMLInputElement).value) })} className="accent-cyan" />
            <span className="w-10 font-mono text-sm">{Math.round((s?.min_confidence ?? 0) * 100)}%</span></div>
        </Row>
      </Section>

      <Section icon={<HardDrive size={17} />} title="Image storage & retention">
        <Row label="Keep photographs for" hint="Older captures are deleted automatically every hour.">
          <select className="field !w-auto" disabled={ro || !s} value={s?.retention_days ?? 14} onChange={e => patch({ retention_days: Number(e.target.value) })}>
            {[1, 3, 7, 14, 30, 90].map(v => <option key={v} value={v}>{v} day{v > 1 && 's'}</option>)}<option value={0}>Forever</option>
          </select>
        </Row>
        <Toggle label="Store full resolution" hint="Off: captures are downscaled to 1600px (smaller, faster)." value={s?.store_full_resolution} disabled={ro} onChange={v => patch({ store_full_resolution: v })} />
        <Toggle label="Keep frames with no detections" hint="Needed to know an object was NOT seen in a later capture." value={s?.keep_frames_without_detections} disabled={ro} onChange={v => patch({ keep_frames_without_detections: v })} />
        <Row label="JPEG quality"><select className="field !w-auto" disabled={ro || !s} value={s?.jpeg_quality ?? 82} onChange={e => patch({ jpeg_quality: Number(e.target.value) })}>{[60, 72, 82, 90].map(q => <option key={q} value={q}>{q}</option>)}</select></Row>
      </Section>

      <Section icon={<ShieldCheck size={17} />} title="Privacy & data">
        <div className="rounded-2xl border border-white/5 bg-white/[.02] p-4 text-[13.5px] leading-relaxed text-fog">
          <div className="mb-2 flex items-center gap-2 font-medium text-snow"><Lock size={14} className="text-cyan" /> Where your images go</div>
          Browser camera → your TraceBack server (this computer) → local detection & recognition → local database and image folder. No image leaves this machine; no third-party AI service is called. EXIF/GPS metadata is stripped when images are re-encoded.
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-danger btn-sm" disabled={ro} onClick={() => setConfirm('history')}><Trash2 size={14} /> Delete all monitoring history</button>
          <button className="btn-ghost btn-sm" onClick={() => setConfirm('searches')}>Clear search history</button>
          <button className="btn-danger btn-sm" disabled={ro} onClick={() => setConfirm('account')}>Delete account & all data</button>
        </div>
        <p className="mt-3 text-[12px] text-mist">Individual photos can be deleted from each room’s capture gallery.</p>
      </Section>

      <Section icon={<Cpu size={17} />} title="System">
        <Row label="Object detector"><span className={meta.data?.detector.available ? 'text-mint' : 'text-rose'}>{meta.data ? (meta.data.detector.available ? `${meta.data.detector.model} · ${meta.data.detector.classes.length} classes` : meta.data.detector.error) : '…'}</span></Row>
        <Row label="Recognition embedder"><span className={meta.data?.embedder.available ? 'text-mint' : 'text-amber'}>{meta.data ? (meta.data.embedder.available ? 'MobileNetV3 + colour + ORB' : 'Unavailable (colour + ORB only)') : '…'}</span></Row>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button className="btn-ghost btn-sm" disabled={ro || reanalysing} onClick={reanalyse}><RefreshCw size={14} className={reanalysing ? 'animate-spin' : ''} /> {reanalysing ? 'Re-analysing photos…' : 'Re-analyse older photos'}</button>
          <span className="text-[12px] text-mist">Runs the current detector again on photos taken with an earlier version, so their labels are corrected.</span>
        </div>
      </Section>

      <Confirm open={confirm === 'history'} onClose={() => setConfirm(null)} title="Delete all monitoring history?" confirmLabel="Delete everything"
        body="Every captured photograph, detection and sighting in all rooms is permanently deleted. Rooms and registered objects are kept."
        onConfirm={async () => { const r = await api<{ deleted: number }>('/api/captures', { method: 'DELETE' }); toast(`${r.deleted} captures deleted`) }} />
      <Confirm open={confirm === 'searches'} onClose={() => setConfirm(null)} title="Clear search history?" confirmLabel="Clear" body="Your list of recent searches is removed."
        onConfirm={async () => { await api('/api/search/history', { method: 'DELETE' }); toast('Search history cleared') }} />
      <Confirm open={confirm === 'account'} onClose={() => setConfirm(null)} title="Delete your account?" confirmLabel="Delete account"
        body="Your account, rooms, cameras, photographs, registered objects and history are permanently deleted. This cannot be undone."
        onConfirm={async () => { await mon.release(); await api('/api/auth/me', { method: 'DELETE' }); logout(); nav('/') }} />
    </div>
  )
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="mb-6 rounded-[26px] glass p-6">
      <h2 className="mb-4 flex items-center gap-2.5 font-display text-lg font-medium"><span className="grid h-8 w-8 place-items-center rounded-xl bg-cyan/10 text-cyan">{icon}</span>{title}</h2>
      <div className="divide-y divide-white/5">{children}</div>
    </section>
  )
}
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div><div className="text-[14px]">{label}</div>{hint && <div className="mt-0.5 max-w-md text-[12.5px] text-mist">{hint}</div>}</div>
      <div className="shrink-0 text-sm">{children}</div>
    </div>
  )
}
function Toggle({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value?: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row label={label} hint={hint}>
      <button role="switch" aria-checked={!!value} aria-label={label} disabled={disabled || value === undefined} onClick={() => onChange(!value)}
        className={`relative h-7 w-12 rounded-full transition disabled:opacity-40 ${value ? 'bg-cyan' : 'bg-white/10'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? 'left-6' : 'left-1'}`} />
      </button>
    </Row>
  )
}
