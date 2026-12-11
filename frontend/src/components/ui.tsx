import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, CheckCircle2, CircleHelp, Info, Loader2, X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SearchStatus, Verdict } from '../lib/types'

export function Logo({ size = 30, withText = true }: { size?: number; withText?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5ee7ff" /><stop offset="1" stopColor="#9b7bff" /></linearGradient>
        </defs>
        <rect x="1" y="1" width="62" height="62" rx="17" fill="#080c15" stroke="rgba(148,163,184,.18)" />
        <path d="M18 27 L32 19 L46 27 L46 44 L32 52 L18 44 Z" fill="none" stroke="url(#lg)" strokeWidth="3" strokeLinejoin="round" />
        <path d="M13 13 h8 M13 13 v8 M51 13 h-8 M51 13 v8 M13 51 h8 M13 51 v-8 M51 51 h-8 M51 51 v-8" stroke="#5ee7ff" strokeWidth="2.6" strokeLinecap="round" opacity=".75" />
        <circle cx="32" cy="35.5" r="4.6" fill="#5ee7ff"><animate attributeName="opacity" values="1;.45;1" dur="3s" repeatCount="indefinite" /></circle>
      </svg>
      {withText && <span className="font-display text-[19px] font-semibold tracking-tight">Trace<span className="text-cyan">Back</span></span>}
    </span>
  )
}

const STATUS: Record<SearchStatus, { label: string; color: string; dot: string }> = {
  seen_latest: { label: 'In latest capture', color: 'text-mint', dot: 'bg-mint' },
  not_in_latest: { label: 'Not in latest capture', color: 'text-amber', dot: 'bg-amber' },
  uncertain: { label: 'Recognition uncertain', color: 'text-amber', dot: 'bg-amber' },
  not_found: { label: 'No sighting', color: 'text-rose', dot: 'bg-rose' },
  not_understood: { label: 'Not understood', color: 'text-mist', dot: 'bg-mist' },
}
export function StatusBadge({ status, className = '' }: { status: SearchStatus; className?: string }) {
  const s = STATUS[status]
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.03] px-2.5 py-1 text-[11.5px] font-medium ${s.color} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot} shadow-[0_0_8px_currentColor]`} />{s.label}
    </span>
  )
}

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const m = {
    match: { t: 'Recognised', c: 'text-cyan border-cyan/30 bg-cyan/10', i: <CheckCircle2 size={12} /> },
    possible: { t: 'Uncertain', c: 'text-amber border-amber/30 bg-amber/10', i: <CircleHelp size={12} /> },
    category: { t: 'Category match', c: 'text-fog border-white/15 bg-white/5', i: <Info size={12} /> },
  }[verdict]
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${m.c}`}>{m.i}{m.t}</span>
}

export function Meter({ value, label, tone = 'cyan' }: { value: number | null | undefined; label: string; tone?: 'cyan' | 'amber' | 'violet' }) {
  const v = Math.max(0, Math.min(1, value ?? 0))
  const grad = { cyan: 'from-cyan-deep to-cyan', amber: 'from-amber/60 to-amber', violet: 'from-violet/60 to-violet' }[tone]
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-[12px]">
        <span className="text-mist">{label}</span>
        <span className="font-mono text-snow">{value == null ? '—' : `${Math.round(v * 100)}%`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/[.06]">
        <motion.div className={`h-full rounded-full bg-gradient-to-r ${grad}`} initial={{ width: 0 }} animate={{ width: `${v * 100}%` }} transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1], delay: .3 }} />
      </div>
    </div>
  )
}

export function Spinner({ size = 16, className = '' }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={`animate-spin ${className}`} />
}

export function DemoTag({ className = '' }: { className?: string }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-md border border-amber/40 bg-amber/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.14em] text-amber ${className}`}>DEMO DATA</span>
}

export function ErrorNote({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-rose/25 bg-rose/[.06] p-4 text-sm text-rose/90">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
      <div className="flex-1">{children}</div>
      {onRetry && <button className="btn-ghost btn-sm" onClick={onRetry}>Retry</button>}
    </div>
  )
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="relative flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl glass text-cyan">{icon}</div>}
      <h3 className="font-display text-lg font-medium">{title}</h3>
      {children && <p className="mt-2 max-w-md text-sm leading-relaxed text-mist">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Drawer({ open, onClose, title, children, width = 'max-w-xl', footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: string; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[70]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-ink-950/70 backdrop-blur-sm" onClick={onClose} />
          <motion.aside role="dialog" aria-modal="true"
            className={`absolute inset-y-0 right-0 flex w-full ${width} flex-col glass-strong !rounded-none sm:!rounded-l-[28px] sm:border-l sm:border-white/10`}
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 30, stiffness: 260 }}>
            <header className="flex items-center justify-between gap-4 px-6 pb-4 pt-6">
              <div className="min-w-0 font-display text-xl font-medium">{title}</div>
              <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-mist hover:bg-white/10 hover:text-snow"><X size={18} /></button>
            </header>
            <div className="flex-1 overflow-y-auto px-6 pb-6">{children}</div>
            {footer && <footer className="border-t border-white/5 px-6 py-4">{footer}</footer>}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>, document.body)
}

export function Modal({ open, onClose, children, className = 'max-w-md' }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[75] grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-ink-950/75 backdrop-blur-md" onClick={onClose} />
          <motion.div role="dialog" aria-modal="true" className={`relative w-full ${className} rounded-[26px] glass-strong p-6`}
            initial={{ y: 20, scale: .97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 10, opacity: 0 }} transition={{ type: 'spring', damping: 26, stiffness: 260 }}>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>, document.body)
}

export function Confirm({ open, title, body, confirmLabel = 'Delete', onConfirm, onClose, danger = true }: { open: boolean; title: string; body: ReactNode; confirmLabel?: string; onConfirm: () => Promise<void> | void; onClose: () => void; danger?: boolean }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal open={open} onClose={onClose}>
      <h3 className="font-display text-lg font-medium">{title}</h3>
      <div className="mt-2 text-sm leading-relaxed text-mist">{body}</div>
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        <button className={`${danger ? 'btn-danger' : 'btn-primary'} btn-sm`} disabled={busy}
          onClick={async () => { setBusy(true); try { await onConfirm(); onClose() } finally { setBusy(false) } }}>
          {busy && <Spinner size={14} />}{confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

// ---------------- toasts ----------------
type Toast = { id: number; text: string; tone: 'ok' | 'error' | 'info' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random()
    setItems(i => [...i, { id, text, tone }])
    setTimeout(() => setItems(i => i.filter(t => t.id !== id)), 4200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[90] flex flex-col items-center gap-2 px-4 sm:bottom-6">
        <AnimatePresence>
          {items.map(t => (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 16, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}
              className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-full glass-strong px-4 py-2.5 text-sm">
              <span className={`h-2 w-2 shrink-0 rounded-full ${t.tone === 'error' ? 'bg-rose' : t.tone === 'info' ? 'bg-azure' : 'bg-mint'}`} />
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <div className="eyebrow mb-3">{eyebrow}</div>}
        <h1 className="font-display text-[34px] font-medium leading-[1.05] tracking-tight sm:text-[44px]">{title}</h1>
        {children && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-mist">{children}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
