import { AnimatePresence, motion } from 'motion/react'
import { Crosshair, Eye, EyeOff, ImageOff, Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Box } from '../lib/types'

export interface Highlight {
  box: Box
  label: string
  sub?: string
  tone?: 'primary' | 'uncertain' | 'muted'
}

interface Props {
  src: string
  width: number
  height: number
  highlights?: Highlight[]
  secondary?: Highlight[]
  spotlight?: boolean
  autoFocus?: boolean
  className?: string
  hud?: ReactNode
  rounded?: string
  controls?: boolean
  revealKey?: string | number
}

const TONE: Record<string, string> = { primary: '#5ee7ff', uncertain: '#f5b94a', muted: '#9aa6c0' }

export default function MemoryViewer(props: Props) {
  const [inspect, setInspect] = useState(false)
  return (
    <>
      <ViewerCore {...props} onInspect={props.controls === false ? undefined : () => setInspect(true)} />
      {createPortal(
        <AnimatePresence>
          {inspect && (
            <motion.div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink-950/90 p-3 backdrop-blur-xl sm:p-8"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setInspect(false)}>
              <motion.div className="relative w-full max-w-[min(1600px,calc((100dvh-6rem)*var(--ar)))]"
                style={{ ['--ar' as string]: props.width / props.height }}
                initial={{ scale: .96, y: 12 }} animate={{ scale: 1, y: 0 }} exit={{ scale: .97, opacity: 0 }}
                transition={{ type: 'spring', damping: 26, stiffness: 240 }} onClick={e => e.stopPropagation()}>
                <ViewerCore {...props} autoFocus={false} className="" />
                <button onClick={() => setInspect(false)} aria-label="Close inspector"
                  className="absolute -top-3 -right-3 grid h-10 w-10 place-items-center rounded-full glass-strong text-fog hover:text-snow sm:-top-4 sm:-right-4">
                  <X size={18} />
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>, document.body)}
    </>
  )
}

function ViewerCore({ src, width, height, highlights = [], secondary = [], spotlight = true, autoFocus = false, className = '',
  hud, rounded = 'rounded-[22px]', controls = true, onInspect, revealKey }: Props & { onInspect?: () => void }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [t, setT] = useState({ s: 1, x: 0, y: 0 })
  const [drag, setDrag] = useState<null | { sx: number; sy: number; ox: number; oy: number }>(null)
  const [overlays, setOverlays] = useState(true)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const loaded = loadedSrc === src
  const failed = failedSrc === src
  const imgRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    setT({ s: 1, x: 0, y: 0 })
    const im = imgRef.current
    if (im && im.complete && im.naturalWidth > 0) setLoadedSrc(src)
  }, [src])

  const clamp = useCallback((s: number, x: number, y: number) => {
    const el = wrap.current
    if (!el) return { s, x, y }
    const W = el.clientWidth, H = el.clientHeight
    s = Math.min(6, Math.max(1, s))
    x = Math.min(0, Math.max(W - W * s, x))
    y = Math.min(0, Math.max(H - H * s, y))
    return { s, x, y }
  }, [])

  const focusBox = useCallback((b?: Box) => {
    const el = wrap.current
    if (!el || !b) return
    const W = el.clientWidth, H = el.clientHeight
    const bw = b[2] - b[0], bh = b[3] - b[1]
    const s = Math.min(4, Math.max(1.6, 0.42 / Math.max(bw, bh * (H / W) * (W / H))))
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2
    setT(clamp(s, W / 2 - cx * W * s, H / 2 - cy * H * s))
  }, [clamp])

  useEffect(() => {
    if (!autoFocus || !loaded || !highlights[0]) return
    const id = setTimeout(() => focusBox(highlights[0].box), 1400)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus, loaded, revealKey])

  const zoomAt = (factor: number, px?: number, py?: number) => {
    const el = wrap.current
    if (!el) return
    const W = el.clientWidth, H = el.clientHeight
    const cx = px ?? W / 2, cy = py ?? H / 2
    setT(p => {
      const s = Math.min(6, Math.max(1, p.s * factor))
      const k = s / p.s
      return clamp(s, cx - (cx - p.x) * k, cy - (cy - p.y) * k)
    })
  }

  useEffect(() => {
    const el = wrap.current
    if (!el || !controls) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && t.s === 1 && e.deltaY > 0) return // let page scroll when not zoomed
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  const ar = width / height
  return (
    <div className={`group relative ${className}`}>
      <div ref={wrap}
        className={`relative w-full overflow-hidden ${rounded} bg-ink-900 hairline select-none ${t.s > 1 ? (drag ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
        style={{ aspectRatio: String(ar), touchAction: t.s > 1 ? 'none' : 'pan-y' }}
        onPointerDown={e => { if (t.s > 1) { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); setDrag({ sx: e.clientX, sy: e.clientY, ox: t.x, oy: t.y }) } }}
        onPointerMove={e => { if (drag) setT(clamp(t.s, drag.ox + e.clientX - drag.sx, drag.oy + e.clientY - drag.sy)) }}
        onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}
        onDoubleClick={() => (t.s > 1 ? setT({ s: 1, x: 0, y: 0 }) : focusBox(highlights[0]?.box))}>
        <div className="absolute inset-0 origin-top-left will-change-transform"
          style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})`, transition: drag ? 'none' : 'transform .7s cubic-bezier(.16,1,.3,1)' }}>
          {!failed && (
            <img ref={imgRef} src={src} alt="Captured room photograph" draggable={false} onLoad={() => setLoadedSrc(src)} onError={() => setFailedSrc(src)}
              className={`absolute inset-0 h-full w-full transition-[opacity,filter] duration-700 ${loaded ? 'opacity-100 blur-0' : 'opacity-0 blur-md'}`} />
          )}
          <AnimatePresence>
            {overlays && loaded && (
              <motion.div key={`ov-${revealKey ?? src}`} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {secondary.map((h, i) => <SecondaryBox key={`s${i}`} h={h} scale={t.s} />)}
                {spotlight && highlights[0] && <Spotlight box={highlights[0].box} delay={0.55} />}
                {highlights.map((h, i) => <PrimaryBox key={`p${i}`} h={h} scale={t.s} delay={0.35 + i * 0.12} />)}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {!loaded && !failed && (
          <div className="absolute inset-0 grid place-items-center">
            <div className="absolute inset-0 skeleton !rounded-none opacity-60" />
            <div className="relative font-mono text-[11px] tracking-[0.2em] text-mist">LOADING MEMORY…</div>
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 grid place-items-center text-center text-sm text-mist">
            <div><ImageOff className="mx-auto mb-2 opacity-60" />Image unavailable<br /><span className="text-xs">It may have been deleted by your retention settings.</span></div>
          </div>
        )}
        {hud}
      </div>

      {controls && loaded && (
        <div className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <div className="pointer-events-auto flex items-center gap-0.5 rounded-full glass-strong p-1">
            <IconBtn label="Zoom out" onClick={() => zoomAt(1 / 1.4)}><Minus size={15} /></IconBtn>
            <span className="w-11 text-center font-mono text-[11px] text-fog">{Math.round(t.s * 100)}%</span>
            <IconBtn label="Zoom in" onClick={() => zoomAt(1.4)}><Plus size={15} /></IconBtn>
            {highlights[0] && <IconBtn label="Focus on object" onClick={() => focusBox(highlights[0].box)}><Crosshair size={15} /></IconBtn>}
            <IconBtn label="Reset view" onClick={() => setT({ s: 1, x: 0, y: 0 })}><RotateCcw size={14} /></IconBtn>
            <IconBtn label={overlays ? 'Show original photo' : 'Show detections'} onClick={() => setOverlays(o => !o)} active={!overlays}>
              {overlays ? <EyeOff size={15} /> : <Eye size={15} />}
            </IconBtn>
            {onInspect && <IconBtn label="Inspect full screen" onClick={onInspect}><Maximize2 size={14} /></IconBtn>}
          </div>
        </div>
      )}
    </div>
  )
}

function IconBtn({ children, label, onClick, active }: { children: ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={`grid h-8 w-8 place-items-center rounded-full transition ${active ? 'bg-cyan text-ink-950' : 'text-fog hover:bg-white/10 hover:text-snow'}`}>
      {children}
    </button>
  )
}

function PrimaryBox({ h, scale, delay }: { h: Highlight; scale: number; delay: number }) {
  const [x1, y1, x2, y2] = h.box
  const color = TONE[h.tone ?? 'primary']
  const labelBelow = y1 < 0.12
  return (
    <div className="absolute" style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }}>
      <motion.div className="absolute -inset-[6%] min-h-3 min-w-3"
        initial={{ opacity: 0, scale: 1.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay, duration: .9, ease: [0.16, 1, 0.3, 1] }}>
        <div className="brackets absolute inset-0" style={{ ['--c' as string]: color, ['--l' as string]: `${Math.max(8, 18 / scale)}px`, ['--t' as string]: `${Math.max(1, 2 / scale)}px` }} />
        <div className="absolute inset-[3px] rounded-[4px]" style={{ border: `${1 / scale}px solid ${color}55`, background: `linear-gradient(180deg, ${color}14, transparent 60%)` }} />
        <motion.div className="absolute inset-x-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)`, boxShadow: `0 0 12px ${color}` }}
          initial={{ top: '0%', opacity: 0 }} animate={{ top: ['0%', '100%', '0%'], opacity: [0, 1, 0] }} transition={{ delay: delay + .1, duration: 1.6, ease: 'easeInOut' }} />
      </motion.div>
      <motion.div className={`absolute left-1/2 ${labelBelow ? 'top-full mt-[8%]' : 'bottom-full mb-[8%]'} whitespace-nowrap`}
        style={{ transform: `translateX(-50%) scale(${1 / scale})`, transformOrigin: labelBelow ? 'top center' : 'bottom center' }}
        initial={{ opacity: 0, y: labelBelow ? -6 : 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: delay + .5, duration: .6 }}>
        <div className="flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3 text-[12px] font-medium text-snow shadow-2xl"
          style={{ background: 'rgba(6,9,16,.78)', border: `1px solid ${color}66`, backdropFilter: 'blur(10px)' }}>
          <span className="relative grid h-4 w-4 place-items-center">
            <span className="absolute h-full w-full rounded-full animate-pulse-ring" style={{ background: color }} />
            <span className="relative h-2 w-2 rounded-full" style={{ background: color }} />
          </span>
          {h.label}
          {h.sub && <span className="font-mono text-[11px]" style={{ color }}>{h.sub}</span>}
        </div>
      </motion.div>
    </div>
  )
}

/** Dims everything except the highlighted region (four panels, so it's always clipped to the photo). */
function Spotlight({ box, delay }: { box: Box; delay: number }) {
  const pad = 0.025
  const x1 = Math.max(0, box[0] - pad) * 100, y1 = Math.max(0, box[1] - pad * 1.6) * 100
  const x2 = Math.min(1, box[2] + pad) * 100, y2 = Math.min(1, box[3] + pad * 1.6) * 100
  const bg = 'rgba(4,6,11,.52)'
  const panels: CSSProperties[] = [
    { left: 0, top: 0, width: '100%', height: `${y1}%` },
    { left: 0, top: `${y2}%`, width: '100%', bottom: 0 },
    { left: 0, top: `${y1}%`, width: `${x1}%`, height: `${y2 - y1}%` },
    { left: `${x2}%`, top: `${y1}%`, right: 0, height: `${y2 - y1}%` },
  ]
  return (
    <motion.div className="pointer-events-none absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay, duration: 1 }}>
      {panels.map((st, i) => <div key={i} className="absolute" style={{ ...st, background: bg }} />)}
    </motion.div>
  )
}

function SecondaryBox({ h, scale }: { h: Highlight; scale: number }) {
  const [x1, y1, x2, y2] = h.box
  return (
    <div className="group/box absolute" style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }}>
      <div className="absolute inset-0 rounded-[3px] transition group-hover/box:bg-white/5" style={{ border: `${1 / scale}px dashed rgba(185,194,214,.45)` }} />
      <div className="absolute left-0 top-0 -translate-y-full whitespace-nowrap rounded-[4px] bg-ink-950/75 px-1.5 py-0.5 font-mono text-[10px] text-fog opacity-80 group-hover/box:opacity-100"
        style={{ transform: `translateY(-100%) scale(${1 / scale})`, transformOrigin: 'bottom left' }}>
        {h.label}{h.sub ? ` · ${h.sub}` : ''}
      </div>
    </div>
  )
}
