import { useCallback, useEffect, useRef, useState } from 'react'

/** Small data-loading hook: { data, error, loading, reload, setData } */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = [], opts: { poll?: number } = {}) {
  const [data, setData] = useState<T | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn); fnRef.current = fn
  const reload = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try { setData(await fnRef.current()); setError(null) } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload() }, deps)
  useEffect(() => {
    if (!opts.poll) return
    const id = setInterval(() => { if (document.visibilityState === 'visible') reload(true) }, opts.poll)
    return () => clearInterval(id)
  }, [opts.poll, reload])
  return { data, error, loading, reload, setData }
}
