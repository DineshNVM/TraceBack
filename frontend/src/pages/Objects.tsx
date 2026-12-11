import { motion } from 'motion/react'
import { Boxes, ImagePlus, Plus, Route, ScanSearch, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Crop from '../components/Crop'
import JourneyMap from '../components/JourneyMap'
import { Confirm, Drawer, Empty, ErrorNote, Modal, PageHeader, Spinner, StatusBadge, VerdictBadge, useToast } from '../components/ui'
import { api, imageUrl, refImageUrl } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ago, fmtDateTime, pct } from '../lib/format'
import type { Meta, MyObject, SearchResult } from '../lib/types'
import { useAsync } from '../lib/useAsync'

const RECOG = { ready: 'text-mint', weak: 'text-amber', category_only: 'text-mist' }

export default function Objects() {
  const { user } = useAuth()
  const objs = useAsync(() => api<MyObject[]>('/api/objects'), [])
  const meta = useAsync(() => api<Meta>('/api/meta'), [])
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const open = objs.data?.find(o => o.id === openId) ?? null

  return (
    <div>
      <PageHeader eyebrow="Personal library" title="My Objects"
        actions={!user?.is_demo && <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> Register object</button>}>
        Generic detection finds <em>a</em> pair of headphones. Register yours with reference photos and TraceBack compares every candidate against them before calling it a sighting.
      </PageHeader>
      {objs.error && <ErrorNote onRetry={objs.reload}>{objs.error}</ErrorNote>}
      {objs.data?.length === 0 && (
        <div className="rounded-[28px] glass"><Empty icon={<Boxes />} title="Your library is empty" action={<button className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> Register your first object</button>}>
          Try “My Black Headphones” with a close-up photo on a plain background.</Empty></div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {!objs.data && !objs.error && [1, 2, 3, 4].map(i => <div key={i} className="skeleton h-[320px] !rounded-[26px]" />)}
        {objs.data?.map((o, i) => (
          <motion.button key={o.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * .04 }}
            onClick={() => setOpenId(o.id)} className="group overflow-hidden rounded-[26px] glass text-left transition hover:-translate-y-1 hover:border-cyan/30">
            <div className="relative aspect-[4/3] overflow-hidden bg-ink-800">
              {o.references[0] ? <img src={refImageUrl(o.references[0].id)} alt="" className="h-full w-full object-cover transition duration-700 group-hover:scale-105" />
                : <div className="grid h-full place-items-center text-mist"><ImagePlus size={30} className="opacity-40" /></div>}
              <div className="absolute inset-0 bg-gradient-to-t from-ink-900 via-transparent" />
              {o.last_seen?.capture_id && o.last_seen.box && (
                <div className="absolute bottom-3 right-3 overflow-hidden rounded-xl ring-2 ring-ink-900">
                  <Crop src={imageUrl(o.last_seen.capture_id)} box={o.last_seen.box} w={o.last_seen.w ?? 16} h={o.last_seen.h ?? 9} className="h-16 w-16" pad={2.2} />
                </div>
              )}
              <span className="absolute left-3 top-3 rounded-full bg-ink-950/70 px-2.5 py-1 text-[11px] capitalize text-fog backdrop-blur-md">{o.category}</span>
            </div>
            <div className="p-4">
              <div className="font-display text-[17px] font-medium">{o.name}</div>
              <div className={`mt-1 text-[12px] ${RECOG[o.recognition.state]}`}>{o.recognition.text}</div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <StatusBadge status={o.last_seen?.status ?? 'not_found'} className="!text-[10.5px]" />
                <span className="text-[12px] text-mist">{o.last_seen?.room_name ? `${o.last_seen.room_name} · ${ago(o.last_seen.seen_at)}` : ''}</span>
              </div>
            </div>
          </motion.button>
        ))}
      </div>
      <Register open={creating} meta={meta.data} onClose={() => setCreating(false)} onCreated={o => { objs.reload(true); setCreating(false); setOpenId(o.id) }} />
      <Detail obj={open} meta={meta.data} readOnly={!!user?.is_demo} onClose={() => setOpenId(null)} onChanged={() => objs.reload(true)} />
    </div>
  )
}

function Dropzone({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const [over, setOver] = useState(false)
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => { const u = files.map(f => URL.createObjectURL(f)); setUrls(u); return () => u.forEach(URL.revokeObjectURL) }, [files])
  const add = (list: FileList | null) => list && setFiles([...files, ...Array.from(list).filter(f => f.type.startsWith('image/'))].slice(0, 8))
  return (
    <div>
      <label onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center transition ${over ? 'border-cyan bg-cyan/5' : 'border-white/15 hover:border-white/30'}`}>
        <Upload size={20} className="mb-2 text-cyan" />
        <span className="text-sm">Drop reference photos or <span className="text-cyan">browse</span></span>
        <span className="mt-1 text-[12px] text-mist">1–8 photos · close-ups from different angles work best</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => add(e.target.files)} />
      </label>
      {files.length > 0 && (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {urls.map((u, i) => (
            <div key={u} className="relative aspect-square overflow-hidden rounded-xl hairline">
              <img src={u} alt="" className="h-full w-full object-cover" />
              <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label="Remove photo" className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-ink-950/80 text-fog"><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Register({ open, onClose, onCreated, meta }: { open: boolean; onClose: () => void; onCreated: (o: MyObject) => void; meta?: Meta }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState('headphones')
  const [description, setDescription] = useState('')
  const [aliases, setAliases] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const toast = useToast()
  useEffect(() => { if (open) { setName(''); setDescription(''); setAliases(''); setFiles([]); setErr(null) } }, [open])
  return (
    <Drawer open={open} onClose={onClose} title="Register a belonging">
      <form className="space-y-5" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setErr(null)
        const fd = new FormData()
        fd.append('name', name); fd.append('category', category); fd.append('description', description); fd.append('aliases', aliases)
        files.forEach(f => fd.append('files', f))
        try {
          const o = await api<MyObject>('/api/objects', { form: fd })
          toast(`${o.name} registered${o.backfilled ? ` · ${o.backfilled} earlier sighting(s) found` : ''}`)
          o.warnings?.forEach(w => toast(w, 'info'))
          onCreated(o)
        } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
      }}>
        <Dropzone files={files} setFiles={setFiles} />
        {files.length === 0 && <p className="-mt-2 text-[12px] text-amber/90">Without a reference photo, TraceBack can only find it by category (any {category}).</p>}
        <label className="block"><span className="mb-1.5 block text-[13px] text-mist">Name</span>
          <input className="field" value={name} onChange={e => setName(e.target.value)} placeholder="My Black Headphones" required maxLength={120} /></label>
        <label className="block"><span className="mb-1.5 block text-[13px] text-mist">Category</span>
          <select className="field" value={category} onChange={e => setCategory(e.target.value)}>
            {(meta?.belongings ?? [{ id: 'headphones', label: 'Headphones' }]).map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select></label>
        <label className="block"><span className="mb-1.5 block text-[13px] text-mist">Description <span className="text-mist/60">(optional)</span></span>
          <textarea className="field" rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="Black over-ear, grey band" maxLength={1000} /></label>
        <label className="block"><span className="mb-1.5 block text-[13px] text-mist">Other names <span className="text-mist/60">(comma separated, optional)</span></span>
          <input className="field" value={aliases} onChange={e => setAliases(e.target.value)} placeholder="headset, cans" /></label>
        {err && <ErrorNote>{err}</ErrorNote>}
        <button className="btn-primary w-full" disabled={busy || !name.trim()}>{busy ? <><Spinner size={15} /> Analysing reference photos…</> : 'Register object'}</button>
        <p className="text-[12px] leading-relaxed text-mist">Reference photos are processed on your TraceBack server: the detector isolates the object, then an appearance embedding, colour profile and keypoints are stored for matching. Past captures are re-checked immediately.</p>
      </form>
    </Drawer>
  )
}

function Detail({ obj, onClose, onChanged, readOnly, meta }: { obj: MyObject | null; onClose: () => void; onChanged: () => void; readOnly: boolean; meta?: Meta }) {
  const nav = useNavigate()
  const toast = useToast()
  const hist = useAsync(() => (obj ? api<SearchResult>(`/api/objects/${obj.id}/history`) : Promise.resolve(undefined)), [obj?.id, obj?.references.length])
  const [confirm, setConfirm] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState({ name: '', description: '', category: '' })
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (obj) setEdit({ name: obj.name, description: obj.description, category: obj.category }); setFiles([]); setErr(null) }, [obj])
  if (!obj) return <Drawer open={false} onClose={onClose} title="">{null}</Drawer>
  const dirty = edit.name !== obj.name || edit.description !== obj.description || edit.category !== obj.category
  return (
    <Drawer open={!!obj} onClose={onClose} width="max-w-2xl" title={obj.name}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={obj.last_seen?.status ?? 'not_found'} />
        <span className={`text-[12.5px] ${RECOG[obj.recognition.state]}`}>{obj.recognition.text}</span>
        <div className="ml-auto flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => setMapOpen(true)}><Route size={14} /> Movement map</button>
          <button className="btn-primary btn-sm" onClick={() => nav(`/app/find?q=${encodeURIComponent(obj.name)}`)}><ScanSearch size={14} /> Find it</button>
        </div>
      </div>
      <Modal open={mapOpen} onClose={() => setMapOpen(false)} className="max-w-[1300px]">
        <div className="mb-2 flex justify-end"><button onClick={() => setMapOpen(false)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-mist hover:bg-white/10"><X size={18} /></button></div>
        {mapOpen && <JourneyMap objectId={obj.id} label={obj.name} />}
      </Modal>

      <h4 className="eyebrow mb-3 mt-7">Reference photos</h4>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {obj.references.map(r => (
          <div key={r.id} className="group relative aspect-square overflow-hidden rounded-2xl hairline">
            <img src={refImageUrl(r.id)} alt="" className="h-full w-full object-cover" />
            {r.crop_source === 'detector' && <div className="brackets absolute" style={{ left: `${r.crop[0] * 100}%`, top: `${r.crop[1] * 100}%`, width: `${(r.crop[2] - r.crop[0]) * 100}%`, height: `${(r.crop[3] - r.crop[1]) * 100}%`, ['--l' as string]: '8px' }} />}
            {r.quality === 'weak' && <span className="absolute bottom-1 left-1 rounded bg-amber/90 px-1 text-[10px] font-medium text-ink-950">weak</span>}
            {!readOnly && <button aria-label="Delete reference" onClick={async () => { await api(`/api/references/${r.id}`, { method: 'DELETE' }); onChanged(); toast('Reference removed; history re-checked') }}
              className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-ink-950/80 text-fog opacity-0 transition group-hover:opacity-100 hover:text-rose"><Trash2 size={13} /></button>}
          </div>
        ))}
      </div>
      {!readOnly && (
        <div className="mt-3">
          <Dropzone files={files} setFiles={setFiles} />
          {files.length > 0 && <button className="btn-primary btn-sm mt-3" disabled={busy} onClick={async () => {
            setBusy(true)
            try { const fd = new FormData(); files.forEach(f => fd.append('files', f)); const o = await api<MyObject>(`/api/objects/${obj.id}/references`, { form: fd }); o.warnings?.forEach(w => toast(w, 'info')); toast(`References updated · ${o.backfilled ?? 0} sighting(s) after re-check`); setFiles([]); onChanged() }
            catch (e) { toast((e as Error).message, 'error') } finally { setBusy(false) }
          }}>{busy && <Spinner size={14} />}Add {files.length} photo(s)</button>}
        </div>
      )}

      <h4 className="eyebrow mb-3 mt-8">Sightings timeline</h4>
      {hist.data?.history.length === 0 && <p className="text-sm text-mist">No sightings yet.</p>}
      <ol className="relative space-y-3 border-l border-white/10 pl-5">
        {hist.data?.history.map(h => (
          <li key={h.detection_id} className="relative">
            <span className={`absolute -left-[25px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-ink-850 ${h.verdict === 'possible' ? 'bg-amber' : 'bg-cyan'}`} />
            <button onClick={() => nav(`/app/find?q=${encodeURIComponent(obj.name)}`)} className="flex w-full items-center gap-3 rounded-2xl p-2 text-left hover:bg-white/[.04]">
              <Crop src={imageUrl(h.capture_id)} box={h.box} w={h.image.width} h={h.image.height} className="h-14 shrink-0 rounded-xl" aspect={20 / 14} pad={2.4} />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px]">{fmtDateTime(h.seen_at)} · {h.room_name}</div>
                <div className="truncate text-[12px] text-mist">{h.position}</div>
              </div>
              <div className="flex flex-col items-end gap-1"><VerdictBadge verdict={h.verdict} /><span className="font-mono text-[11px] text-mist">{pct(h.recognition_score ?? h.detection_confidence)}</span></div>
            </button>
          </li>
        ))}
      </ol>

      {!readOnly && (
        <>
          <h4 className="eyebrow mb-3 mt-8">Details</h4>
          <div className="space-y-3">
            <input className="field" value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} maxLength={120} aria-label="Name" />
            <select className="field" value={edit.category} onChange={e => setEdit({ ...edit, category: e.target.value })} aria-label="Category">
              {(meta?.belongings ?? []).map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
            <textarea className="field" rows={2} value={edit.description} onChange={e => setEdit({ ...edit, description: e.target.value })} placeholder="Description" aria-label="Description" />
            {err && <ErrorNote>{err}</ErrorNote>}
            <div className="flex justify-between gap-2">
              <button className="btn-danger btn-sm" onClick={() => setConfirm(true)}><Trash2 size={14} /> Delete object</button>
              <button className="btn-primary btn-sm" disabled={!dirty} onClick={async () => {
                try { await api(`/api/objects/${obj.id}`, { method: 'PATCH', body: edit }); onChanged(); toast('Saved') } catch (e) { setErr((e as Error).message) }
              }}>Save</button>
            </div>
          </div>
        </>
      )}
      {obj.description && readOnly && <p className="mt-6 text-sm text-mist">{obj.description}</p>}
      <Confirm open={confirm} onClose={() => setConfirm(false)} title={`Delete ${obj.name}?`} body="Its reference photos and sighting links are removed. Room captures are kept."
        onConfirm={async () => { await api(`/api/objects/${obj.id}`, { method: 'DELETE' }); onClose(); onChanged(); toast('Object deleted') }} />
    </Drawer>
  )
}
