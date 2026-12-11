import { motion } from 'motion/react'
import { ArrowRight, Search, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

const ROTATE = ['Where are my headphones?', 'Find my wallet', 'Where did I leave my keys?', 'When was my water bottle last seen?', 'Where is the remote?']

export default function AskBar({ onSubmit, initial = '', size = 'lg', autoFocus, suggestions = [], busy }: {
  onSubmit: (q: string) => void; initial?: string; size?: 'lg' | 'md'; autoFocus?: boolean; suggestions?: string[]; busy?: boolean
}) {
  const [q, setQ] = useState(initial)
  const [ph, setPh] = useState(0)
  const [focus, setFocus] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => setQ(initial), [initial])
  useEffect(() => { const id = setInterval(() => setPh(p => (p + 1) % ROTATE.length), 3200); return () => clearInterval(id) }, [])
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [autoFocus])
  const big = size === 'lg'
  return (
    <div>
      <form onSubmit={e => { e.preventDefault(); if (q.trim()) onSubmit(q.trim()) }}
        className={`group relative flex items-center rounded-[22px] transition-all duration-500 ${big ? 'h-[68px] sm:h-[76px]' : 'h-14'} ${focus ? 'lit-edge' : ''}`}
        style={{ background: 'linear-gradient(180deg, rgba(22,30,48,.85), rgba(10,14,24,.85))', border: '1px solid rgba(148,163,184,.14)', boxShadow: focus ? '0 0 0 6px rgba(94,231,255,.06), 0 30px 80px -30px rgba(94,231,255,.35)' : '0 20px 60px -30px rgba(0,0,0,.8)' }}>
        <div className={`pointer-events-none absolute inset-y-0 left-0 grid place-items-center ${big ? 'w-16 sm:w-20' : 'w-14'}`}>
          <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-cyan/10 text-cyan">
            {busy ? <Sparkles size={18} className="animate-pulse" /> : <Search size={18} />}
          </div>
        </div>
        <input ref={ref} value={q} onChange={e => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          aria-label="Ask about an object" maxLength={300}
          placeholder={ROTATE[ph]}
          className={`h-full w-full bg-transparent pr-32 text-snow outline-none placeholder:text-mist/60 ${big ? 'pl-16 text-[17px] sm:pl-20 sm:text-[20px]' : 'pl-14 text-[15px]'} font-display tracking-tight`} />
        <motion.button type="submit" whileTap={{ scale: .96 }} disabled={!q.trim() || busy}
          className={`absolute right-2.5 btn-primary ${big ? '!h-12 sm:!h-[54px] !px-5 sm:!px-6' : '!h-10'} !rounded-[16px]`}>
          <span className="hidden sm:inline">Find</span><ArrowRight size={18} />
        </motion.button>
      </form>
      {suggestions.length > 0 && (
        <div className="no-scrollbar mask-fade-x -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {suggestions.map(s => (
            <button key={s} type="button" className="chip shrink-0" onClick={() => { setQ(s); onSubmit(s) }}>{s}</button>
          ))}
        </div>
      )}
    </div>
  )
}
