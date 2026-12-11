import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import AppShell from './components/AppShell'
import { Spinner, ToastProvider } from './components/ui'
import { AuthProvider, useAuth } from './lib/auth'
import { MonitorProvider } from './lib/monitor'
import Activity from './pages/Activity'
import Dashboard from './pages/Dashboard'
import Find from './pages/Find'
import Landing from './pages/Landing'
import Objects from './pages/Objects'
import RoomDetail from './pages/RoomDetail'
import Rooms from './pages/Rooms'
import Settings from './pages/Settings'
import Start from './pages/Start'

function Protected({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth()
  const loc = useLocation()
  if (!ready) return <div className="grid min-h-dvh place-items-center text-mist"><Spinner size={22} /></div>
  if (!user) return <Navigate to={`/start?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  return <>{children}</>
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <MonitorProvider>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/start" element={<Start />} />
              <Route path="/app" element={<Protected><AppShell /></Protected>}>
                <Route index element={<Dashboard />} />
                <Route path="find" element={<Find />} />
                <Route path="rooms" element={<Rooms />} />
                <Route path="rooms/:id" element={<RoomDetail />} />
                <Route path="objects" element={<Objects />} />
                <Route path="activity" element={<Activity />} />
                <Route path="settings" element={<Settings />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </MonitorProvider>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
