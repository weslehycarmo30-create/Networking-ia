// OLIMPO-118: how every screen of the pilot reads from the server. Phones say "online" some seconds before
// the network works, so a failed reading goes on trying by itself: after longer and longer waits, and at once
// when the connection or the app comes back. Only readings: what a person sends is never sent again by the app.
import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '../i18n/index'
import { AccountError } from '../services/account-errors'
import { retryDelay } from '../services/room-feed'

/** `read` gives back what to show; only the last reading shows it, so an older one never brings back what changed.
    With `every`, it reads again after that time too. Nothing is asked while the app is hidden. */
export function useReading(read: () => Promise<() => void>, explain: (failure: unknown) => string, every?: number) {
  const [error, setError] = useState('')
  const [trying, setTrying] = useState(false)
  const start = useRef<() => Promise<void>>(async () => undefined)

  useEffect(() => {
    let turn = 0
    let timer = 0
    let failures = 0
    let running = false
    const wait = (ms: number) => { timer = window.setTimeout(() => { if (!document.hidden) void run() }, ms) }
    const run = async () => {
      window.clearTimeout(timer)
      const mine = ++turn
      running = true
      try {
        const show = await read()
        if (mine !== turn) return
        show()
        failures = 0
        setError('')
        if (every) wait(every)
      } catch (failure) {
        if (mine !== turn) return
        failures += 1
        setError(explain(failure))
        // An ended session does not come back: the screen changes to the sign-in.
        if (!(failure instanceof AccountError) || failure.code !== 'session-expired') wait(retryDelay(failures))
      }
      running = false
      setTrying(false)
    }
    start.current = () => { failures = 0; return run() }
    const wake = () => { if (!document.hidden && (every || failures || running)) void start.current() }
    setError('')
    setTrying(false)
    void run()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => { turn += 1; window.clearTimeout(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake) }
  }, [read, explain, every])

  return { error, trying, reload: useCallback(() => start.current(), []), retry: useCallback(() => { setTrying(true); void start.current() }, []) }
}

/** What failed, and the button for who does not want to wait. */
export function LoadFailed({ reading: { error, trying, retry }, note }: { reading: ReturnType<typeof useReading>; note?: string }) {
  return <>
    <div role="alert">{error && <p className="pilot-error">{error} {t('O app também tenta de novo sozinho.')}{note && ` ${note}`}</p>}</div>
    {error && <button type="button" className="primary-button pilot-retry" aria-disabled={trying} onClick={() => { if (!trying) retry() }}>{trying ? t('Tentando…') : t('Tentar de novo')}</button>}
  </>
}
