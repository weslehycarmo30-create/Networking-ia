// OLIMPO-112/113: session and requests to the pilot server, shared by the account and the conversations.
// It calls the Supabase HTTP API directly: the app needs few requests, so the client library is not
// worth adding yet.
import { AccountError, authError, databaseError } from './account-errors'
import type { ServerConfig } from './server-config'

export const SESSION_KEY = 'olimpo:pilot-session'
const REQUEST_TIMEOUT_MS = 15_000

type Session = { accessToken: string; refreshToken: string; expiresAt: number; userId: string; email: string }
type AuthReply = { access_token?: string; refresh_token?: string; expires_in?: number; user?: { id?: string; email?: string } }
type ServerReply = { status: number; ok: boolean; body: unknown }

export type AccountEnvironment = {
  fetch: typeof fetch
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  /** Address of the page now, and how to replace it without reloading. */
  currentUrl(): string
  replaceUrl(url: string): void
  /** Where the e-mail link returns to; undefined in the Android app, where it cannot return. */
  returnUrl?: string
  now(): number
  /** Runs one at a time across the tabs of this browser. */
  exclusive<T>(task: () => Promise<T>): Promise<T>
}

/** The app keeps working for this visit when the browser refuses storage. */
function safeStorage(storage: AccountEnvironment['storage']) {
  const memory = new Map<string, string>()
  return {
    get(key: string) { try { return storage.getItem(key) ?? memory.get(key) ?? null } catch { return memory.get(key) ?? null } },
    set(key: string, value: string) { try { storage.setItem(key, value); memory.delete(key) } catch { memory.set(key, value) } },
    remove(key: string) { memory.delete(key); try { storage.removeItem(key) } catch { /* Only in memory. */ } },
  }
}

export function createSupabaseClient(config: ServerConfig, env: AccountEnvironment) {
  const storage = safeStorage(env.storage)

  function readSession(): Session | null {
    try {
      const value = JSON.parse(storage.get(SESSION_KEY) ?? 'null') as Session | null
      return value && typeof value.accessToken === 'string' && typeof value.refreshToken === 'string' && typeof value.userId === 'string' ? value : null
    } catch { return null }
  }

  function saveSession(reply: unknown): Session {
    const { access_token, refresh_token, expires_in, user } = (reply ?? {}) as AuthReply
    if (!access_token || !refresh_token || !user?.id) throw new AccountError('unknown')
    const session = { accessToken: access_token, refreshToken: refresh_token, expiresAt: env.now() + (expires_in ?? 3600) * 1000, userId: user.id, email: user.email ?? '' }
    storage.set(SESSION_KEY, JSON.stringify(session))
    return session
  }

  async function send(path: string, init: { method?: string; body?: unknown; token?: string; prefer?: string } = {}): Promise<ServerReply> {
    let response: Response
    let text: string
    try {
      response = await env.fetch(`${config.url}${path}`, {
        method: init.method ?? 'POST',
        headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.prefer ? { Prefer: init.prefer } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      text = await response.text()
    } catch { throw new AccountError('offline') }
    let body: unknown = null
    try { body = text ? JSON.parse(text) : null } catch { /* A proxy or a paused project can answer with a page. */ }
    return { status: response.status, ok: response.ok, body }
  }

  async function auth(path: string, body: unknown): Promise<unknown> {
    const reply = await send(`/auth/v1${path}`, { body })
    if (!reply.ok) throw authError(reply.status, (reply.body as { error_code?: string } | null)?.error_code)
    return reply.body
  }

  /** `stale` is the token the server just refused; another tab may already have renewed it. */
  const renew = (stale: string) => env.exclusive(async () => {
    const session = readSession()
    if (!session) throw new AccountError('session-expired')
    if (session.accessToken !== stale) return session
    const reply = await send('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.refreshToken } })
    // Signed out while the answer was on its way: stay signed out.
    if (readSession()?.refreshToken !== session.refreshToken) throw new AccountError('session-expired')
    if (reply.ok) return saveSession(reply.body)
    if (reply.status === 429 || reply.status >= 500) throw authError(reply.status)
    storage.remove(SESSION_KEY)
    throw new AccountError('session-expired')
  })

  async function database(path: string, { duplicate, ...init }: { method?: string; body?: unknown; prefer?: string; duplicate?: string } = {}): Promise<unknown> {
    let session = readSession()
    if (!session) throw new AccountError('session-expired')
    const { userId } = session
    // Somebody else may have signed in meanwhile: never do this in their name, nor end their session.
    const renewOwn = async (stale: string) => {
      const next = await renew(stale)
      if (next.userId !== userId) throw new AccountError('session-expired')
      return next
    }
    const endOwn = () => { if (readSession()?.userId === userId) storage.remove(SESSION_KEY) }
    if (session.expiresAt - 60_000 <= env.now()) session = await renewOwn(session.accessToken)
    let reply = await send(`/rest/v1${path}`, { ...init, token: session.accessToken })
    if (reply.status === 401) {
      session = await renewOwn(session.accessToken)
      reply = await send(`/rest/v1${path}`, { ...init, token: session.accessToken })
    }
    if (reply.ok) return reply.body
    if (reply.status === 401) { endOwn(); throw new AccountError('session-expired') }
    const { code, message } = (reply.body ?? {}) as { code?: string; message?: string }
    // `duplicate` names the constraint that means "already there" to the caller.
    if (duplicate && code === '23505' && message?.includes(`"${duplicate}"`)) return 'duplicate'
    const error = databaseError(reply.status, code, message)
    if (error.code === 'session-expired') endOwn()
    throw error
  }

  return { storage, readSession, saveSession, send, auth, database, endSession: () => storage.remove(SESSION_KEY) }
}
export type SupabaseClient = ReturnType<typeof createSupabaseClient>

export function browserEnvironment(returnUrl: string | undefined): AccountEnvironment {
  return {
    fetch: (...args) => window.fetch(...args),
    storage: {
      getItem: (key) => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
      removeItem: (key) => window.localStorage.removeItem(key),
    },
    currentUrl: () => window.location.href,
    replaceUrl: (url) => window.history.replaceState(window.history.state, '', url),
    returnUrl,
    now: () => Date.now(),
    exclusive: (task) => navigator.locks ? navigator.locks.request('olimpo:pilot-session', task) : task(),
  }
}
