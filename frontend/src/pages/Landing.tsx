import { AnimatePresence, motion, useScroll, useTransform } from 'motion/react'
import { ArrowRight, Camera, Cpu, Database, Eye, FlaskConical, Fingerprint, HardDrive, History, Lock, ScanSearch, ShieldCheck, Sparkles, Timer, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../components/ui'
import type { Box } from '../lib/types'

type HeroBox = { category: string; confidence: number; box: Box; position: string | null }
type HeroMeta = { desk: HeroBox[]; bed: HeroBox[] }
const BELONG = new Set(['headphones', 'keys', 'bottle', 'phone', 'glasses', 'wallet'])
const LABEL: Record<string, string> = { headphones: 'Headphones', keys: 'Keys', bottle: 'Water bottle', phone: 'Phone', glasses: 'Glasses', backpack: 'Backpack' }

function useHeroMeta() {
  const [m, setM] = useState<HeroMeta | null>(null)
  useEffect(() => { fetch('/scenes/hero.json').then(r => r.json()).then(setM).catch(() => {}) }, [])
  return m
}

/** The story in one loop: the room is captured → objects are remembered → time passes → you ask → the photo answers. */
function HeroStage({ meta }: { meta: HeroMeta | null }) {
  const [phase, setPhase] = useState(0) // 0 scan desk, 1 remembered, 2 ask, 3 bed scene, 4 found
  const [typed, setTyped] = useState('')
  const Q = 'Where are my headphones?'
  useEffect(() => {
    const seq = [0, 1600, 3600, 6000, 7400]
    const ids = seq.map((t, i) => setTimeout(() => setPhase(i), t))
    const loop = setTimeout(() => { setPhase(-1); setTimeout(() => setPhase(0), 50) }, 13500)
    return () => { ids.forEach(clearTimeout); clearTimeout(loop) }
  }, [phase === -1]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (phase < 2) { setTyped(''); return }
    if (typed.length >= Q.length) return
    const id = setTimeout(() => setTyped(Q.slice(0, typed.length + 1)), 45)
    return () => clearTimeout(id)
  }, [phase, typed])

  const bed = phase >= 3
  const boxes = (bed ? meta?.bed : meta?.desk)?.filter(b => BELONG.has(b.category)) ?? []
  const hp = meta?.bed.find(b => b.category === 'headphones')
  return (
    <div className="relative">
      <div className="absolute -inset-10 rounded-[60px] bg-[radial-gradient(closest-side,rgba(94,231,255,.20),transparent)] blur-2xl" />
      <div className="relative overflow-hidden rounded-[30px] hairline shadow-[0_60px_120px_-40px_rgba(0,0,0,.9)]" style={{ aspectRatio: '16/9' }}>
        <AnimatePresence initial={false}>
          <motion.img key={bed ? 'bed' : 'desk'} src={bed ? '/scenes/hero-bed.svg' : '/scenes/hero-desk.svg'} alt="Illustrated bedroom with TraceBack's detection layer"
            className="absolute inset-0 h-full w-full" initial={{ opacity: 0, scale: 1.03 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 1.1 }} />
        </AnimatePresence>
        {phase === 0 && <div className="absolute inset-x-0 top-0 h-28 animate-scan bg-gradient-to-b from-transparent via-cyan/20 to-transparent" />}
        <div className="absolute inset-0">
          {phase >= 1 && phase !== 4 && boxes.map((b, i) => (
            <motion.div key={`${bed}-${b.category}`} className="absolute" initial={{ opacity: 0, scale: 1.4 }} animate={{ opacity: phase === 3 && b.category !== 'headphones' ? .35 : 1, scale: 1 }} transition={{ delay: i * .12, duration: .7 }}
              style={{ left: `${b.box[0] * 100}%`, top: `${b.box[1] * 100}%`, width: `${(b.box[2] - b.box[0]) * 100}%`, height: `${(b.box[3] - b.box[1]) * 100}%` }}>
              <div className="brackets absolute -inset-1.5" style={{ ['--l' as string]: '9px', ['--c' as string]: b.category === 'headphones' ? '#5ee7ff' : '#9aa6c0' }} />
              <span className="absolute -top-6 left-0 whitespace-nowrap rounded bg-ink-950/75 px-1.5 py-0.5 font-mono text-[9.5px] text-fog sm:text-[10.5px]">{LABEL[b.category] ?? b.category} {Math.round(b.confidence * 100)}%</span>
            </motion.div>
          ))}
          {phase === 4 && hp && (
            <motion.div className="absolute" style={{ left: `${hp.box[0] * 100}%`, top: `${hp.box[1] * 100}%`, width: `${(hp.box[2] - hp.box[0]) * 100}%`, height: `${(hp.box[3] - hp.box[1]) * 100}%` }}>
              <motion.div className="absolute inset-0 rounded" initial={{ boxShadow: '0 0 0 200vmax rgba(4,6,11,0)' }} animate={{ boxShadow: '0 0 0 200vmax rgba(4,6,11,.55)' }} transition={{ duration: .9 }} />
              <motion.div className="brackets absolute -inset-2" initial={{ opacity: 0, scale: 1.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .8, ease: [0.16, 1, 0.3, 1] }} style={{ ['--l' as string]: '14px' }} />
              <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan/80 animate-pulse-ring" />
            </motion.div>
          )}
        </div>
        {/* camera HUD */}
        <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-ink-950/70 px-3 py-1.5 font-mono text-[10px] text-fog backdrop-blur-md sm:left-4 sm:top-4 sm:text-[11px]">
          <span className={`h-1.5 w-1.5 rounded-full ${phase === 0 ? 'animate-pulse bg-rose' : 'bg-cyan'}`} />
          BEDROOM · {bed ? '14:42' : '10:15'} · {phase === 0 ? 'CAPTURING' : bed ? 'MEMORY RECALLED' : 'REMEMBERED'}
        </div>
        <div className="absolute right-3 top-3 hidden rounded-full bg-ink-950/70 px-3 py-1.5 font-mono text-[10px] text-amber backdrop-blur-md sm:block">ILLUSTRATION</div>
        {/* time passes */}
        <AnimatePresence>
          {phase === 3 && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-x-0 bottom-0 flex justify-center pb-4">
              <span className="rounded-full bg-ink-950/75 px-3 py-1.5 font-mono text-[11px] text-fog backdrop-blur-md">↻ searching photos from 10:15 to 14:42…</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* query bubble */}
      <AnimatePresence>
        {phase >= 2 && (
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="absolute -bottom-6 left-4 flex items-center gap-3 rounded-2xl glass-strong px-4 py-3 sm:-left-8 sm:bottom-10">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-cyan/15 text-cyan"><ScanSearch size={16} /></span>
            <span className="font-display text-[14px] sm:text-[16px]">{typed}<span className="ml-0.5 inline-block h-4 w-px animate-pulse bg-cyan align-middle" /></span>
          </motion.div>
        )}
      </AnimatePresence>
      {/* answer panel */}
      <AnimatePresence>
        {phase === 4 && hp && (
          <motion.div initial={{ opacity: 0, x: 24, filter: 'blur(8px)' }} animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }} exit={{ opacity: 0 }} transition={{ delay: .4, duration: .7 }}
            className="absolute left-[3%] top-[14%] hidden w-[270px] rounded-[22px] glass-strong p-4 sm:block">
            <div className="eyebrow !text-[10px]">Last seen</div>
            <div className="mt-1.5 font-display text-[19px] font-medium">My Black Headphones</div>
            <div className="mt-3 space-y-1.5 text-[13px]">
              <div className="flex justify-between"><span className="text-mist">Room</span><span>Bedroom</span></div>
              <div className="flex justify-between"><span className="text-mist">Last detected</span><span>2:42 PM</span></div>
              <div className="flex justify-between gap-3"><span className="text-mist">Position</span><span className="text-right">{hp.position?.replace(/\.$/, '')}</span></div>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><motion.div className="h-full bg-gradient-to-r from-cyan-deep to-cyan" initial={{ width: 0 }} animate={{ width: '89%' }} transition={{ delay: .8, duration: 1 }} /></div>
            <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-mist"><span>recognition</span><span>89%</span></div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const STEPS = [
  { icon: Camera, t: 'Connect', d: 'Point any webcam at a room. TraceBack asks for consent and shows when it is capturing.' },
  { icon: Timer, t: 'Capture', d: 'Every few seconds it takes a still photo. Unchanged scenes are skipped, not stored.' },
  { icon: Cpu, t: 'Recognise', d: 'A YOLO detector finds belongings; visual fingerprints tell your headphones from anyone else’s.' },
  { icon: History, t: 'Recall', d: 'Ask in plain words. Get the real photo, the object highlighted, and when it was last seen.' },
]

export default function Landing() {
  const meta = useHeroMeta()
  const heroRef = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] })
  const y = useTransform(scrollYProgress, [0, 1], [0, 120])
  const op = useTransform(scrollYProgress, [0, .8], [1, .2])
  const [demoQ, setDemoQ] = useState(0)
  const QUERIES = [
    { q: 'Where are my headphones?', cat: 'headphones', scene: 'bed' as const, ans: 'Bedroom · on the bed, towards the left side' },
    { q: 'Where did I leave my keys?', cat: 'keys', scene: 'desk' as const, ans: 'Bedroom · on the desk, near the middle' },
    { q: 'Find my water bottle', cat: 'bottle', scene: 'bed' as const, ans: 'Bedroom · on the bed, towards the right side' },
    { q: 'Where is my phone?', cat: 'phone', scene: 'desk' as const, ans: 'Bedroom · on the bed, near the middle' },
  ]
  const cur = QUERIES[demoQ]
  const curBox = meta?.[cur.scene].find(b => b.category === cur.cat)

  return (
    <div className="relative overflow-x-clip">
      <div className="ambient" />
      <header className="fixed inset-x-0 top-0 z-50">
        <div className="mx-auto mt-3 flex h-14 max-w-6xl items-center gap-6 rounded-full glass px-3 pl-5 sm:mt-4">
          <Logo size={26} />
          <nav className="ml-4 hidden gap-6 text-[13.5px] text-mist md:flex">
            <a href="#how" className="hover:text-snow">How it works</a><a href="#features" className="hover:text-snow">Features</a>
            <a href="#search" className="hover:text-snow">Search</a><a href="#privacy" className="hover:text-snow">Privacy</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/start" className="hidden px-3 text-[13.5px] text-fog hover:text-snow sm:block">Sign in</Link>
            <Link to="/start?mode=register" className="btn-primary !h-10 !px-4 text-[13px]">Get started <ArrowRight size={15} /></Link>
          </div>
        </div>
      </header>

      {/* HERO */}
      <section ref={heroRef} className="relative mx-auto max-w-7xl px-5 pb-24 pt-32 sm:px-8 sm:pt-40">
        <motion.div style={{ y, opacity: op }} className="grid items-center gap-14 lg:grid-cols-[0.92fr_1.08fr]">
          <div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-6 inline-flex items-center gap-2 rounded-full glass px-3 py-1.5 text-[12.5px] text-fog">
              <Sparkles size={13} className="text-cyan" /> Visual memory for physical spaces
            </motion.div>
            <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .08, duration: .8, ease: [0.16, 1, 0.3, 1] }}
              className="font-display text-[48px] font-medium leading-[0.98] tracking-[-0.035em] sm:text-[72px] lg:text-[80px]">
              Never lose track of your <span className="text-gradient">things</span> again.
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .2, duration: .8 }} className="mt-7 max-w-lg text-[17px] leading-relaxed text-fog">
              TraceBack gives your room a memory. It quietly photographs the space, recognises your belongings, and when something goes missing, shows you the exact photo where it was last seen.
            </motion.p>
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .3 }} className="mt-9 flex flex-wrap gap-3">
              <Link to="/start?mode=register" className="btn-primary !h-12 !px-6 text-[15px]">Get started <ArrowRight size={17} /></Link>
              <Link to="/start" className="btn-ghost !h-12 !px-6 text-[15px]"><FlaskConical size={16} /> Explore the demo</Link>
            </motion.div>
            <div className="mt-10 flex flex-wrap gap-x-6 gap-y-2 font-mono text-[11.5px] text-mist">
              <span className="flex items-center gap-1.5"><Lock size={12} /> Runs on your machine</span>
              <span className="flex items-center gap-1.5"><Eye size={12} /> Camera indicator always on</span>
              <span className="flex items-center gap-1.5"><Trash2 size={12} /> Delete anytime</span>
            </div>
          </div>
          <motion.div initial={{ opacity: 0, y: 30, rotateX: 8 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ delay: .2, duration: 1.1, ease: [0.16, 1, 0.3, 1] }} style={{ perspective: 1200 }}>
            <HeroStage meta={meta} />
          </motion.div>
        </motion.div>
      </section>

      {/* HOW */}
      <section id="how" className="relative mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8">
        <Heading eyebrow="How it works" title={<>From a webcam to <span className="text-gradient">total recall</span>.</>} />
        <div className="relative mt-16 grid gap-10 md:grid-cols-4 md:gap-6">
          <div className="absolute left-0 right-0 top-7 hidden h-px bg-gradient-to-r from-transparent via-cyan/40 to-transparent md:block" />
          {STEPS.map((s, i) => (
            <motion.div key={s.t} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-80px' }} transition={{ delay: i * .1, duration: .7 }} className="relative">
              <div className="relative grid h-14 w-14 place-items-center rounded-2xl glass-strong text-cyan">
                <s.icon size={22} /><span className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-ink-950 font-mono text-[10px] text-mist ring-1 ring-white/10">0{i + 1}</span>
              </div>
              <h3 className="mt-5 font-display text-xl font-medium">{s.t}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-mist">{s.d}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8">
        <Heading eyebrow="Features" title={<>Not an object detector.<br />A <span className="text-gradient">memory</span>.</>} />
        <div className="mt-14 grid gap-5 lg:grid-cols-[1.25fr_1fr]">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="relative overflow-hidden rounded-[30px] glass p-8">
            <Fingerprint className="text-violet" />
            <h3 className="mt-5 font-display text-[28px] font-medium leading-tight tracking-tight">It knows <em className="not-italic text-violet">your</em> headphones.</h3>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-mist">Register a belonging with a few reference photos. Every detected candidate is compared on appearance, colour and fine texture. If it isn’t sure, it says so instead of guessing.</p>
            <div className="mt-8 grid grid-cols-3 gap-3">
              {[['Appearance', 0.86, 'from-cyan-deep to-cyan'], ['Colour', 0.91, 'from-violet/60 to-violet'], ['Texture', 0.64, 'from-azure/60 to-azure']].map(([k, v, g]) => (
                <div key={k as string} className="rounded-2xl bg-white/[.03] p-3">
                  <div className="text-[12px] text-mist">{k}</div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><motion.div className={`h-full bg-gradient-to-r ${g}`} initial={{ width: 0 }} whileInView={{ width: `${(v as number) * 100}%` }} viewport={{ once: true }} transition={{ duration: 1.2, delay: .2 }} /></div>
                </div>
              ))}
            </div>
            <div className="mt-2 font-mono text-[10.5px] text-mist">illustrative values</div>
          </motion.div>
          <div className="grid gap-5">
            {[
              { icon: ScanSearch, t: 'Ask like a person', d: '“Where did I leave my keys?” Natural language maps to your objects, with typo tolerance.' },
              { icon: History, t: 'A timeline for every object', d: 'Browse earlier sightings, filter by room or day, and compare two photos side by side.' },
              { icon: ShieldCheck, t: 'Honest by design', d: '“Last seen at”, never “is at”. Absence from one photo is never treated as proof of a move.' },
            ].map((f, i) => (
              <motion.div key={f.t} initial={{ opacity: 0, x: 20 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * .1 }} className="flex gap-4 rounded-[24px] glass p-5">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-cyan/10 text-cyan"><f.icon size={19} /></span>
                <div><h3 className="font-display text-[17px] font-medium">{f.t}</h3><p className="mt-1 text-[14px] leading-relaxed text-mist">{f.d}</p></div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* SEARCH DEMO */}
      <section id="search" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8">
        <Heading eyebrow="Try it" title={<>Ask. <span className="text-gradient">See it.</span></>}>Pick a question. This preview uses an illustration; in the app the answer is a real photograph from your own captures.</Heading>
        <div className="mt-12 flex flex-wrap justify-center gap-2">
          {QUERIES.map((q, i) => <button key={q.q} className={`chip !h-10 !px-4 !text-[14px] ${i === demoQ ? 'chip-active' : ''}`} onClick={() => setDemoQ(i)}>{q.q}</button>)}
        </div>
        <div className="relative mx-auto mt-8 max-w-4xl overflow-hidden rounded-[28px] hairline" style={{ aspectRatio: '16/9' }}>
          <img src={`/scenes/hero-${cur.scene}.svg`} alt="" className="absolute inset-0 h-full w-full" />
          {curBox && (
            <motion.div key={demoQ} className="absolute" initial={{ opacity: 0, scale: 1.5 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .7, ease: [0.16, 1, 0.3, 1] }}
              style={{ left: `${curBox.box[0] * 100}%`, top: `${curBox.box[1] * 100}%`, width: `${(curBox.box[2] - curBox.box[0]) * 100}%`, height: `${(curBox.box[3] - curBox.box[1]) * 100}%` }}>
              <div className="absolute inset-0 rounded" style={{ boxShadow: '0 0 0 200vmax rgba(4,6,11,.5)' }} />
              <div className="brackets absolute -inset-2" style={{ ['--l' as string]: '12px' }} />
            </motion.div>
          )}
          <motion.div key={`a${demoQ}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .3 }}
            className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center gap-3 rounded-2xl glass-strong px-4 py-3 sm:bottom-5 sm:left-5 sm:right-auto">
            <span className="h-2 w-2 rounded-full bg-mint shadow-[0_0_8px_#5cf0b0]" />
            <span className="text-[14px]"><span className="text-mist">Last seen ·</span> {cur.ans}</span>
            <span className="rounded bg-amber/15 px-1.5 font-mono text-[10px] text-amber">ILLUSTRATION</span>
          </motion.div>
        </div>
      </section>

      {/* PRIVACY */}
      <section id="privacy" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8">
        <div className="relative overflow-hidden rounded-[34px] glass p-8 sm:p-14">
          <div className="absolute -left-20 -top-28 h-80 w-80 rounded-full bg-violet/15 blur-3xl" />
          <div className="relative grid gap-12 lg:grid-cols-2">
            <div>
              <div className="eyebrow mb-4">Privacy</div>
              <h2 className="font-display text-[38px] font-medium leading-[1.05] tracking-tight sm:text-[48px]">Your room stays <span className="text-gradient">yours</span>.</h2>
              <p className="mt-5 text-[15.5px] leading-relaxed text-mist">TraceBack monitors personal spaces, so it’s built local-first. Images are analysed on your own machine and never sent to third-party AI services.</p>
              <ul className="mt-7 space-y-3 text-[14.5px] text-fog">
                {['Explicit consent before the camera is ever used', 'Clear live indicator, with pause, stop and camera-off controls', 'Configurable retention; delete single photos or everything', 'Per-account isolation, hashed passwords, metadata stripped'].map(x => (
                  <li key={x} className="flex gap-3"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-cyan" />{x}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col justify-center gap-3">
              {[[Camera, 'Your browser camera', 'still frames, at your interval'], [Cpu, 'Your TraceBack server', 'detection + recognition, on-device'], [Database, 'Local database', 'detections, sightings, history'], [HardDrive, 'Local image folder', 'auto-deleted by retention']].map(([I, t, d], i) => {
                const Icon = I as typeof Camera
                return (
                  <motion.div key={t as string} initial={{ opacity: 0, x: 20 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * .12 }} className="relative flex items-center gap-4 rounded-2xl border border-white/10 bg-ink-900/60 p-4">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan/10 text-cyan"><Icon size={18} /></span>
                    <div><div className="text-[14.5px] font-medium">{t as string}</div><div className="text-[12.5px] text-mist">{d as string}</div></div>
                    {i < 3 && <span className="absolute -bottom-3 left-9 h-3 w-px bg-cyan/50" />}
                  </motion.div>
                )
              })}
              <div className="mt-2 text-center font-mono text-[11px] text-mist">nothing leaves this machine</div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-4xl px-5 pb-20 pt-16 text-center sm:px-8">
        <h2 className="font-display text-[42px] font-medium leading-[1.02] tracking-tight sm:text-[64px]">Stop searching.<br /><span className="text-gradient">Start recalling.</span></h2>
        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <Link to="/start?mode=register" className="btn-primary !h-12 !px-7 text-[15px]">Create your space <ArrowRight size={17} /></Link>
          <Link to="/start" className="btn-ghost !h-12 !px-7 text-[15px]">Explore the demo</Link>
        </div>
      </section>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-white/5 px-5 py-8 text-[12.5px] text-mist sm:px-8">
        <Logo size={22} /><span>Room imagery on this page is illustrative. © {new Date().getFullYear()} TraceBack</span>
      </footer>
    </div>
  )
}

function Heading({ eyebrow, title, children }: { eyebrow: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: .7 }} className="text-center">
      <div className="eyebrow mb-4">{eyebrow}</div>
      <h2 className="font-display text-[38px] font-medium leading-[1.05] tracking-tight sm:text-[54px]">{title}</h2>
      {children && <p className="mx-auto mt-4 max-w-xl text-[15px] text-mist">{children}</p>}
    </motion.div>
  )
}
