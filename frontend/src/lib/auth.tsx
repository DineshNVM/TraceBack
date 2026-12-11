import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, setUnauthorizedHandler, tokenStore } from './api'
import type { User } from './types'

interface AuthCtx {
  user: User | null; ready: boolean
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, name: string) => Promise<void>
  demo: () => Promise<void>
  logout: () => void
  refresh: () => Promise<void>
}
const Ctx = createContext<AuthCtx>(null!)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)

  const logout = useCallback(() => { tokenStore.clear(); setUser(null) }, [])
  useEffect(() => { setUnauthorizedHandler(logout) }, [logout])

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) { setReady(true); return }
    try { setUser(await api<User>('/api/auth/me')) } catch { /* handled by 401 handler or offline */ }
    setReady(true)
  }, [])
  useEffect(() => { refresh() }, [refresh])

  const take = (r: { token: string; user: User }) => { tokenStore.set(r.token); setUser(r.user) }
  const value: AuthCtx = {
    user, ready, logout, refresh,
    login: async (email, password) => take(await api('/api/auth/login', { body: { email, password } })),
    register: async (email, password, name) => take(await api('/api/auth/register', { body: { email, password, name } })),
    demo: async () => take(await api('/api/auth/demo', { method: 'POST' })),
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useAuth = () => useContext(Ctx)
