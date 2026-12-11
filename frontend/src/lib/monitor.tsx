/**
 * Browser camera monitoring engine.
 *
 * Lives at the app-shell level so monitoring continues while the user navigates inside TraceBack.
 * Honest limits: the browser can only capture while this tab is open and camera permission is granted.
 * Closing the tab, revoking permission or unplugging the camera ends the session (and we record why).
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, tokenStore } from './api'
import type { Camera, CaptureResult, Room, Session } from './types'

export type CamStatus = 'idle' | 'requesting' | 'ready' | 'monitoring' | 'paused' | 'error'
export interface CamError { code: string; message: string; recover?: string }

export interface LastCapture extends CaptureResult { at: string; frameUrl?: string; error?: string }

interface MonitorCtx {
  status: CamStatus; error: CamError | null; stream: MediaStream | null
  devices: MediaDeviceInfo[]; deviceId: string | null
  room: Pick<Room, 'id' | 'name'> | null; camera: Camera | null; session: Session | null
  intervalS: number; lastCapture: LastCapture | null; nextAt: number | null; busy: boolean
  stored: number; unchanged: number
  connect: (room: Pick<Room, 'id' | 'name'>, deviceId?: string | null) => Promise<void>
  switchDevice: (deviceId: string) => Promise<void>
  release: () => Promise<void>
  start: (intervalS: number) => Promise<void>
  pause: () => Promise<void>
  resume: () => Promise<void>
  stop: (reason?: string) => Promise<void>
  captureNow: () => Promise<void>
  setIntervalS: (s: number) => void
}
const Ctx = createContext<MonitorCtx>(null!)

// browsers report a friendly device name; anything else (empty, or an opaque id) becomes a generic label
const camLabel = (l: string) => (l && l.length <= 60 && /\s/.test(l) ? l : 'Browser camera')

function describeError(e: unknown): CamError {
  const name = (e as DOMException)?.name
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return { code: 'insecure', message: 'Camera access needs a secure context (https or localhost) and a modern browser.', recover: 'Open TraceBack via http://localhost or https.' }
  switch (name) {
    case 'NotAllowedError': case 'SecurityError':
      return { code: 'denied', message: 'Camera permission was denied.', recover: 'Click the camera icon in your browser’s address bar, allow access for this site, then try again.' }
    case 'NotFoundError': case 'OverconstrainedError':
      return { code: 'notfound', message: 'No compatible camera was found.', recover: 'Connect a webcam, or pick a different camera from the list.' }
    case 'NotReadableError': case 'AbortError':
      return { code: 'busy', message: 'The camera is in use by another application or could not be started.', recover: 'Close other apps using the camera (video calls, camera app) and retry.' }
    default:
      return { code: 'unknown', message: (e as Error)?.message || 'The camera could not be started.' }
  }
}

export function MonitorProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CamStatus>('idle')
  const [error, setError] = useState<CamError | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [room, setRoom] = useState<Pick<Room, 'id' | 'name'> | null>(null)
  const [camera, setCamera] = useState<Camera | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [intervalS, setIntervalS] = useState(15)
  const [lastCapture, setLastCapture] = useState<LastCapture | null>(null)
  const [nextAt, setNextAt] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [stored, setStored] = useState(0)
  const [unchanged, setUnchanged] = useState(0)

  const video = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const sessionRef = useRef<Session | null>(null); sessionRef.current = session
  const roomRef = useRef(room); roomRef.current = room
  const cameraRef = useRef(camera); cameraRef.current = camera
  const busyRef = useRef(false)
  const timer = useRef<number | null>(null)
  // every stream we ever opened (so none can be orphaned) + a generation counter that cancels
  // in-flight getUserMedia calls when the user turns the camera off while it is still starting
  const allStreams = useRef(new Set<MediaStream>())
  const gen = useRef(0)

  const refreshDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices()
      setDevices(all.filter(d => d.kind === 'videoinput'))
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    if (!navigator.mediaDevices) return
    navigator.mediaDevices.addEventListener?.('devicechange', refreshDevices)
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', refreshDevices)
  }, [refreshDevices])

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach(t => { t.onended = null; t.stop() })
    allStreams.current.forEach(st => st.getTracks().forEach(t => { t.onended = null; t.stop() }))
    allStreams.current.clear()
    streamRef.current = null
    setStream(null)
    if (video.current) video.current.srcObject = null
  }

  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } setNextAt(null) }

  const endSession = useCallback(async (reason: string) => {
    const s = sessionRef.current
    clearTimer()
    if (s && s.status !== 'stopped') {
      try { const r = await api<Session>(`/api/monitoring/${s.id}/stop`, { body: { reason } }); setSession(r) } catch { /* best effort */ }
    }
  }, [])

  const openStream = useCallback(async (devId?: string | null) => {
    const constraints: MediaStreamConstraints = {
      audio: false,
      video: devId ? { deviceId: { exact: devId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 } },
    }
    const myGen = gen.current
    const s = await navigator.mediaDevices.getUserMedia(constraints)
    allStreams.current.add(s)
    if (myGen !== gen.current) {   // camera was turned off while the permission prompt was open
      s.getTracks().forEach(t => t.stop()); allStreams.current.delete(s)
      throw new DOMException('Camera start cancelled', 'AbortError')
    }
    const track = s.getVideoTracks()[0]
    track.onended = () => {
      // unplugged, permission revoked, or OS took the camera
      const wasMonitoring = !!sessionRef.current && sessionRef.current.status !== 'stopped'
      stopTracks()
      setStatus('error')
      setError({ code: 'disconnected', message: 'The camera disconnected.', recover: 'Reconnect the camera (or re-allow permission) and start monitoring again.' })
      if (wasMonitoring) endSession('camera_disconnected')
    }
    if (!video.current) {
      const v = document.createElement('video')
      v.muted = true; v.playsInline = true
      video.current = v
    }
    video.current.srcObject = s
    streamRef.current = s
    await video.current.play().catch(() => {})
    if (myGen !== gen.current) { stopTracks(); throw new DOMException('Camera start cancelled', 'AbortError') }
    setStream(s)
    const settings = track.getSettings()
    setDeviceId(settings.deviceId ?? devId ?? null)
    await refreshDevices()
    return { track, settings }
  }, [endSession, refreshDevices])

  const connect = useCallback(async (r: Pick<Room, 'id' | 'name'>, devId?: string | null) => {
    if (roomRef.current && roomRef.current.id !== r.id && sessionRef.current?.status !== 'stopped' && sessionRef.current) {
      await endSession('switched_room')
      setSession(null)
    }
    stopTracks()
    const myGen = ++gen.current
    setRoom(r); setError(null); setStatus('requesting'); setLastCapture(null); setStored(0); setUnchanged(0)
    try {
      const { track, settings } = await openStream(devId)
      const cam = await api<Camera>(`/api/rooms/${r.id}/cameras`, { body: { label: camLabel(track.label), device_key: settings.deviceId ?? null, kind: 'browser' } })
      if (myGen !== gen.current) return
      setCamera(cam)
      setStatus('ready')
    } catch (e) {
      if (myGen !== gen.current) return   // cancelled by the user: release() already reset the state
      stopTracks()
      setStatus('error')
      setError(e instanceof ApiError ? { code: 'api', message: e.message } : describeError(e))
    }
  }, [endSession, openStream])

  const switchDevice = useCallback(async (devId: string) => {
    const r = roomRef.current
    if (!r) return
    const wasMonitoring = sessionRef.current?.status === 'active'
    stopTracks()
    try {
      const { track, settings } = await openStream(devId)
      const cam = await api<Camera>(`/api/rooms/${r.id}/cameras`, { body: { label: camLabel(track.label), device_key: settings.deviceId ?? null, kind: 'browser' } })
      setCamera(cam)
      setStatus(wasMonitoring ? 'monitoring' : sessionRef.current?.status === 'paused' ? 'paused' : 'ready')
      setError(null)
    } catch (e) { setStatus('error'); setError(describeError(e)) }
  }, [openStream])

  // Turn the camera OFF: hardware first (instant, works even if the server is unreachable), then the session.
  const release = useCallback(async () => {
    gen.current++
    clearTimer()
    stopTracks()
    const s = sessionRef.current
    setStatus('idle'); setError(null); setLastCapture(null); setCamera(null); setRoom(null); setSession(null)
    sessionRef.current = null; roomRef.current = null
    if (s && s.status !== 'stopped') {
      try { await api<Session>(`/api/monitoring/${s.id}/stop`, { body: { reason: 'user' } }) } catch { /* camera is already off */ }
    }
  }, [])

  // ---- capture -------------------------------------------------------------
  const grabFrame = async (): Promise<Blob> => {
    const v = video.current
    if (!v || !streamRef.current || v.readyState < 2 || !v.videoWidth) throw new Error('Camera frame not ready')
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    return await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Frame encoding failed'))), 'image/jpeg', 0.88))
  }

  const doCapture = useCallback(async () => {
    const r = roomRef.current
    if (!r || busyRef.current) return
    busyRef.current = true; setBusy(true)
    const at = new Date().toISOString()
    try {
      const blob = await grabFrame()
      const fd = new FormData()
      fd.append('file', blob, 'frame.jpg')
      fd.append('source', 'camera')
      if (sessionRef.current && sessionRef.current.status === 'active') fd.append('session_id', String(sessionRef.current.id))
      if (cameraRef.current) fd.append('camera_id', String(cameraRef.current.id))
      const res = await api<CaptureResult>(`/api/rooms/${r.id}/captures`, { form: fd })
      if (res.skipped) setUnchanged(n => n + 1); else setStored(n => n + 1)
      setLastCapture(prev => {
        if (prev?.frameUrl && !res.skipped) URL.revokeObjectURL(prev.frameUrl)
        if (res.skipped && prev) return { ...prev, ...res, detections: prev.detections, sightings: prev.sightings, at, frameUrl: prev.frameUrl }
        return { ...res, at, frameUrl: URL.createObjectURL(blob) }
      })
    } catch (e) {
      const msg = (e as Error).message
      setLastCapture(prev => ({ ...(prev ?? { skipped: true }), at, error: `Capture failed: ${msg}` }))
      if (e instanceof ApiError && (e.status === 409 || e.status === 412)) { clearTimer() }
    } finally { busyRef.current = false; setBusy(false) }
  }, [])

  // capture loop while active
  useEffect(() => {
    if (status !== 'monitoring') { clearTimer(); return }
    let cancelled = false
    const tick = async () => {
      if (cancelled) return
      await doCapture()
      if (cancelled) return
      setNextAt(Date.now() + intervalS * 1000)
      timer.current = window.setTimeout(tick, intervalS * 1000)
    }
    tick()
    return () => { cancelled = true; clearTimer() }
  }, [status, intervalS, doCapture])

  const start = useCallback(async (s: number) => {
    const r = roomRef.current
    if (!r) return
    setIntervalS(s)
    const sess = await api<Session>(`/api/rooms/${r.id}/monitoring/start`, { body: { camera_id: cameraRef.current?.id ?? null, interval_s: s } })
    setSession(sess); setStored(0); setUnchanged(0)
    setStatus('monitoring')
  }, [])

  const pause = useCallback(async () => {
    const s = sessionRef.current; if (!s) return
    setSession(await api<Session>(`/api/monitoring/${s.id}/pause`, { method: 'POST' }))
    setStatus('paused')
  }, [])
  const resume = useCallback(async () => {
    const s = sessionRef.current; if (!s) return
    setSession(await api<Session>(`/api/monitoring/${s.id}/resume`, { method: 'POST' }))
    setStatus(streamRef.current ? 'monitoring' : 'error')
  }, [])
  // Stop monitoring AND turn the camera off (what people expect from "Stop").
  const stop = useCallback(async (reason = 'user') => {
    if (reason === 'user') return release()
    await endSession(reason)
    setStatus(streamRef.current ? 'ready' : 'idle')
  }, [endSession, release])

  const captureNow = useCallback(async () => { await doCapture() }, [doCapture])

  // tab closing: end the session server-side so history shows why monitoring stopped
  useEffect(() => {
    const onUnload = () => {
      stopTracks()
      const s = sessionRef.current
      if (s && s.status !== 'stopped') {
        fetch(`/api/monitoring/${s.id}/stop`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenStore.get()}` }, body: JSON.stringify({ reason: 'page_closed' }) })
      }
    }
    window.addEventListener('pagehide', onUnload)
    return () => window.removeEventListener('pagehide', onUnload)
  }, [])

  // release camera if the provider unmounts (logout)
  useEffect(() => () => { stopTracks() }, [])

  const value: MonitorCtx = {
    status, error, stream, devices, deviceId, room, camera, session, intervalS, lastCapture, nextAt, busy, stored, unchanged,
    connect, switchDevice, release, start, pause, resume, stop, captureNow,
    setIntervalS: (s: number) => setIntervalS(s),
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useMonitor = () => useContext(Ctx)
