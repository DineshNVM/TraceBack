import { AnimatePresence, motion } from 'motion/react'
import { Activity, Boxes, DoorOpen, LayoutGrid, LogOut, Pause, Power, ScanSearch, Settings as SettingsIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useMonitor } from '../lib/monitor'
import { Logo } from './ui'

const NAV = [
  { to: '/app', label: 'Overview', icon: LayoutGrid, end: true },
  { to: '/app/find', label: 'Find', icon: ScanSearch },
  { to: '/app/rooms', label: 'Rooms', icon: DoorOpen },
  { to: '/app/objects', label: 'My Objects', icon: Boxes },
  { to: '/app/activity', label: 'Activity', icon: Activity },
]

export default function AppShell() {
  const { user, logout } = useAuth()
  const loc = useLocation()
  const nav = useNavigate()
  const mon = useMonitor()
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); nav('/app/find?focus=1') }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [nav])
  useEffect(() => {
    const c = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false) }
    document.addEventListener('mousedown', c)
    return () => document.removeEventListener('mousedown', c)
  }, [])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [loc.pathname])

  const isActive = (to: string, end?: boolean) => (end ? loc.pathname === to : loc.pathname.startsWith(to))

  return (
    <div className="min-h-dvh">
      <div className="ambient" />
      <header className="sticky top-0 z-50">
        <div className="mx-auto flex h-[72px] max-w-[1480px] items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/app" className="shrink-0" aria-label="TraceBack overview"><Logo /></Link>

          <nav className="mx-auto hidden items-center rounded-full glass p-1 md:flex" aria-label="Main">
            {NAV.map(n => {
              const active = isActive(n.to, n.end)
              return (
                <NavLink key={n.to} to={n.to} end={n.end} title={n.label} aria-label={n.label}
                  className={`relative flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-2 text-[13.5px] transition-colors lg:px-4 ${active ? 'text-ink-950' : 'text-fog hover:text-snow'}`}>
                  {active && <motion.span layoutId="navpill" className="absolute inset-0 rounded-full bg-gradient-to-b from-[#9af2ff] to-cyan shadow-[0_8px_24px_-8px_rgba(94,231,255,.7)]" transition={{ type: 'spring', damping: 30, stiffness: 380 }} />}
                  <n.icon size={15} className="relative" />
                  <span className="relative hidden font-medium lg:inline">{n.label}</span>
                </NavLink>
              )
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <LiveChip />
            <button onClick={() => nav('/app/find?focus=1')} className="hidden items-center gap-2 rounded-full glass px-3 py-2 text-[13px] text-mist transition hover:text-snow xl:flex">
              <ScanSearch size={15} /> Ask <span className="kbd">Ctrl K</span>
            </button>
            <div className="relative" ref={menuRef}>
              <button onClick={() => setMenu(m => !m)} aria-label="Account menu"
                className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-azure/40 to-violet/40 font-display text-sm font-semibold ring-1 ring-white/15 transition hover:ring-cyan/50">
                {(user?.name || user?.email || '?').slice(0, 1).toUpperCase()}
              </button>
              <AnimatePresence>
                {menu && (
                  <motion.div initial={{ opacity: 0, y: -6, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }}
                    className="absolute right-0 top-12 w-64 rounded-2xl glass-strong p-2 text-sm">
                    <div className="px-3 pb-2 pt-1.5">
                      <div className="font-medium">{user?.name}</div>
                      <div className="truncate text-xs text-mist">{user?.is_demo ? 'Demo environment' : user?.email}</div>
                    </div>
                    <div className="my-1 h-px bg-white/5" />
                    <Link to="/app/settings" onClick={() => setMenu(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-fog hover:bg-white/5 hover:text-snow"><SettingsIcon size={15} /> Settings & privacy</Link>
                    <button onClick={async () => { await mon.release(); logout(); nav('/') }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-fog hover:bg-white/5 hover:text-snow"><LogOut size={15} /> {user?.is_demo ? 'Exit demo' : 'Sign out'}</button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
        {user?.is_demo && (
          <div className="border-y border-amber/20 bg-amber/[.07] backdrop-blur-md">
            <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[12.5px] text-amber/90 sm:px-6 lg:px-8">
              <span className="font-mono text-[10.5px] font-semibold tracking-[0.16em]">DEMO DATA</span>
              <span className="text-amber/75">Illustrated sample rooms with sample annotations, not real camera captures. Search and timelines run on the real engine.</span>
              <button onClick={() => { logout(); nav('/start?mode=register') }} className="ml-auto font-medium text-amber underline-offset-4 hover:underline">Create a real account →</button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1480px] px-4 pb-32 pt-6 sm:px-6 md:pb-20 lg:px-8">
        <AnimatePresence mode="wait">
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }} transition={{ duration: .45, ease: [0.16, 1, 0.3, 1] }}>
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>

      {/* mobile dock */}
      <nav className="fixed inset-x-3 bottom-3 z-50 md:hidden" aria-label="Main">
        <div className="mx-auto flex max-w-md items-center justify-between rounded-[26px] glass-strong px-2 py-2" style={{ paddingBottom: 'max(.5rem, env(safe-area-inset-bottom))' }}>
          {NAV.filter(n => n.to !== '/app/find').slice(0, 2).map(n => <DockItem key={n.to} {...n} active={isActive(n.to, n.end)} />)}
          <Link to="/app/find" aria-label="Find an object" className="relative -mt-8 grid h-16 w-16 place-items-center rounded-[22px] bg-gradient-to-b from-[#9af2ff] to-cyan text-ink-950 shadow-[0_16px_40px_-10px_rgba(94,231,255,.8)]">
            <ScanSearch size={26} />
          </Link>
          {NAV.filter(n => n.to !== '/app/find').slice(2).map(n => <DockItem key={n.to} {...n} active={isActive(n.to, n.end)} />)}
        </div>
      </nav>
    </div>
  )
}

function DockItem({ to, label, icon: Icon, active }: { to: string; label: string; icon: typeof Activity; active: boolean }) {
  return (
    <Link to={to} className={`flex w-16 flex-col items-center gap-1 rounded-2xl py-1.5 text-[10.5px] ${active ? 'text-cyan' : 'text-mist'}`}>
      <Icon size={20} />{label.replace('My ', '')}
    </Link>
  )
}

function LiveChip() {
  const m = useMonitor()
  const nav = useNavigate()
  const [, force] = useState(0)
  useEffect(() => { const id = setInterval(() => force(x => x + 1), 1000); return () => clearInterval(id) }, [])
  const on = !!m.stream || m.status === 'requesting'
  if (!m.room || !on) return null
  const live = m.status === 'monitoring'
  const secs = m.nextAt ? Math.max(0, Math.ceil((m.nextAt - Date.now()) / 1000)) : null
  const label = m.status === 'requesting' ? 'Starting camera…' : live ? 'Camera live' : m.status === 'paused' ? 'Paused' : 'Camera on'
  return (
    <div className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full glass py-1 pl-3 pr-1 text-[12.5px]">
      <button onClick={() => nav(`/app/rooms/${m.room!.id}`)} className="flex items-center gap-2" title="Open monitoring">
        <span className="relative grid h-2.5 w-2.5 place-items-center">
          {live && <span className="absolute h-full w-full rounded-full bg-rose animate-pulse-ring" />}
          <span className={`relative h-2 w-2 rounded-full ${live ? 'bg-rose' : m.status === 'paused' ? 'bg-amber' : 'bg-mint'}`} />
        </span>
        <span className="font-medium">{label}</span>
        <span className="hidden text-mist xl:inline">· {m.room.name}{live && secs != null ? ` · ${m.busy ? 'analysing…' : `next ${secs}s`}` : ''}</span>
      </button>
      {live && <button onClick={() => m.pause()} title="Pause monitoring" aria-label="Pause monitoring" className="ml-1 grid h-7 w-7 place-items-center rounded-full text-fog hover:bg-white/10"><Pause size={13} /></button>}
      <button onClick={() => m.release()} title="Turn camera off" aria-label="Turn camera off"
        className="flex h-7 items-center gap-1.5 rounded-full bg-rose/15 px-2.5 text-[12px] font-medium text-rose transition hover:bg-rose/25">
        <Power size={12} /> Off
      </button>
    </div>
  )
}
