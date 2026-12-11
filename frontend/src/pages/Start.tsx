import { motion } from 'motion/react'
import { ArrowRight, FlaskConical, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ErrorNote, Logo, Spinner } from '../components/ui'
import { useAuth } from '../lib/auth'

export default function Start() {
  const [params] = useSearchParams()
  const [mode, setMode] = useState<'login' | 'register'>(params.get('mode') === 'register' ? 'register' : 'login')
  const { user, login, register, demo } = useAuth()
  const nav = useNavigate()
  const next = params.get('next') || '/app'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { if (user) nav(next, { replace: true }) }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy('form')
    try { mode === 'login' ? await login(email, password) : await register(email, password, name) }
    catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }
  const tryDemo = async () => {
    setErr(null); setBusy('demo')
    try { await demo() } catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="ambient" />
      <div className="relative hidden overflow-hidden lg:block">
        <img src="/scenes/hero-bed.svg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-950/30 via-ink-950/40 to-ink-950" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-transparent to-ink-950/60" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link to="/"><Logo /></Link>
          <div className="max-w-md">
            <div className="eyebrow mb-4">Your room. Your memory.</div>
            <p className="font-display text-[34px] font-medium leading-[1.1] tracking-tight">“Your headphones were last seen on the bed, at 2:42 PM.”</p>
            <p className="mt-4 text-sm text-mist">Illustration. TraceBack shows the real photograph from your own captures.</p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .6, ease: [0.16, 1, 0.3, 1] }} className="w-full max-w-[420px]">
          <Link to="/" className="mb-10 inline-block lg:hidden"><Logo /></Link>
          <h1 className="font-display text-[34px] font-medium tracking-tight">{mode === 'login' ? 'Welcome back' : 'Create your space'}</h1>
          <p className="mt-2 text-[15px] text-mist">{mode === 'login' ? 'Sign in to search your rooms’ visual memory.' : 'Your captures stay on this machine, linked only to your account.'}</p>

          <div className="mt-8 grid grid-cols-2 rounded-full glass p-1 text-sm">
            {(['login', 'register'] as const).map(m => (
              <button key={m} onClick={() => { setMode(m); setErr(null) }} className={`relative rounded-full py-2 font-medium transition ${mode === m ? 'text-ink-950' : 'text-fog'}`}>
                {mode === m && <motion.span layoutId="authtab" className="absolute inset-0 rounded-full bg-cyan" />}
                <span className="relative">{m === 'login' ? 'Sign in' : 'Create account'}</span>
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="mt-6 space-y-3">
            {mode === 'register' && <input className="field" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} autoComplete="name" maxLength={120} />}
            <input className="field" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
            <input className="field" type="password" placeholder={mode === 'register' ? 'Password (min. 8 characters)' : 'Password'} value={password}
              onChange={e => setPassword(e.target.value)} required minLength={mode === 'register' ? 8 : 1} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            {err && <ErrorNote>{err}</ErrorNote>}
            <button className="btn-primary w-full !h-12" disabled={!!busy}>{busy === 'form' ? <Spinner /> : <>{mode === 'login' ? 'Sign in' : 'Create account'} <ArrowRight size={16} /></>}</button>
          </form>

          <div className="my-7 flex items-center gap-4 text-xs text-mist"><span className="h-px flex-1 bg-white/10" />or<span className="h-px flex-1 bg-white/10" /></div>

          <button onClick={tryDemo} disabled={!!busy} className="group flex w-full items-center gap-4 rounded-2xl border border-amber/25 bg-amber/[.05] p-4 text-left transition hover:bg-amber/[.09]">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber/15 text-amber">{busy === 'demo' ? <Spinner /> : <FlaskConical size={20} />}</span>
            <span className="flex-1">
              <span className="block font-medium">Explore the demo</span>
              <span className="block text-[13px] text-mist">Illustrated sample rooms, clearly labelled DEMO DATA. No camera needed.</span>
            </span>
            <ArrowRight size={16} className="text-amber transition group-hover:translate-x-1" />
          </button>
          <p className="mt-8 flex items-center gap-2 text-xs text-mist"><Lock size={12} /> Passwords are salted and hashed (PBKDF2). Images are processed locally.</p>
        </motion.div>
      </div>
    </div>
  )
}
