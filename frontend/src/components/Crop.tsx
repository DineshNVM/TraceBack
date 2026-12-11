import type { Box } from '../lib/types'

/** Square close-up of a bounding box region from a stored photograph (pure CSS; no extra image requests). */
export default function Crop({ src, box, w, h, className = '', pad = 1.9, ring = true, aspect = 1 }: { src: string; box: Box; w: number; h: number; className?: string; pad?: number; ring?: boolean; aspect?: number }) {
  const [x1, y1, x2, y2] = box
  // region (in px) with the same aspect as the tile, so the photo is never distorted
  let pw = Math.max((x2 - x1) * w * pad, (y2 - y1) * h * pad * aspect)
  let ph = pw / aspect
  if (pw > w) { pw = w; ph = w / aspect }
  if (ph > h) { ph = h; pw = h * aspect }
  const rw = pw / w, rh = ph / h
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2
  const rx = Math.min(1 - rw, Math.max(0, cx - rw / 2)), ry = Math.min(1 - rh, Math.max(0, cy - rh / 2))
  const bx = ((x1 - rx) / rw) * 100, by = ((y1 - ry) / rh) * 100
  const bw = ((x2 - x1) / rw) * 100, bh = ((y2 - y1) / rh) * 100
  // keep the corner brackets inside the tile even when the object touches the photo's edge
  const L = Math.max(1.5, bx - 4), T = Math.max(1.5, by - 4), R = Math.min(98.5, bx + bw + 4), B = Math.min(98.5, by + bh + 4)
  return (
    <div className={`relative overflow-hidden bg-ink-800 ${className}`} style={{ aspectRatio: String(aspect) }}>
      <img src={src} alt="" loading="lazy" draggable={false} className="absolute max-w-none"
        style={{ width: `${100 / rw}%`, height: `${100 / rh}%`, left: `${(-rx / rw) * 100}%`, top: `${(-ry / rh) * 100}%` }} />
      {ring && <div className="brackets absolute" style={{ left: `${L}%`, top: `${T}%`, width: `${R - L}%`, height: `${B - T}%`, ['--l' as string]: '8px', ['--t' as string]: '1.5px' }} />}
    </div>
  )
}
