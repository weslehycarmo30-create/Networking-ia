// OLIMPO-112: account adapter for the pilot server. It calls the Supabase HTTP API directly: these
// screens need six requests, so the client library is not worth adding yet.
// Sign-in uses PKCE: the e-mail link carries a code that only works together with a secret kept in this
// browser. The code typed from the e-mail works anywhere, which is what the Android app needs.
import type { AccountProfile, AccountService, AccountState } from './contracts'
import { AccountError, authError, databaseError } from './account-errors'
import type { ServerConfig } from './server-config'

export const SESSION_KEY = 'olimpo:pilot-session'
const VERIFIER_KEY = 'olimpo:pilot-verifier'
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

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

/** The app keeps working for this visit when the browser refuses storage. */
function safeStorage(storage: AccountEnvironment['storage']) {
  const memory = new Map<string, string>()
  return {
    get(key: string) { try { return storage.getItem(key) ?? memory.get(key) ?? null } catch { return memory.get(key) ?? null } },
    set(key: string, value: string) { try { storage.setItem(key, value); memory.delete(key) } catch { memory.set(key, value) } },
    remove(key: string) { memory.delete(key); try { storage.removeItem(key) } catch { /* Only in memory. */ } },
  }
}

export function createSupabaseAccount(config: ServerConfig, env: AccountEnvironment): AccountService {
  const storage = safeStorage(env.storage)
  let loading: Promise<AccountState> | null = null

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

  async function send(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<ServerReply> {
    let response: Response
    let text: string
    try {
      response = await env.fetch(`${config.url}${path}`, {
        method: init.method ?? 'POST',
        headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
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

  async function database(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
    let session = readSession()
    if (!session) throw new AccountError('session-expired')
    if (session.expiresAt - 60_000 <= env.now()) session = await renew(session.accessToken)
    let reply = await send(`/rest/v1${path}`, { ...init, token: session.accessToken })
    if (reply.status === 401) {
      session = await renew(session.accessToken)
      reply = await send(`/rest/v1${path}`, { ...init, token: session.accessToken })
    }
    if (reply.ok) return reply.body
    if (reply.status === 401) { storage.remove(SESSION_KEY); throw new AccountError('session-expired') }
    const { code, message } = (reply.body ?? {}) as { code?: string; message?: string }
    const error = databaseError(reply.status, code, message)
    if (error.code === 'session-expired') storage.remove(SESSION_KEY)
    throw error
  }

  async function readAccount(): Promise<AccountState> {
    const session = readSession()
    if (!session) return { status: 'signed-out' }
    const own = encodeURIComponent(`eq.${session.userId}`)
    const [membership] = await database(`/memberships?select=role,status&user_id=${own}`, { method: 'GET' }) as { role: 'participant' | 'moderator' | 'admin'; status: 'active' | 'suspended' }[]
    if (!membership) return { status: 'needs-invite', email: session.email }
    if (membership.status !== 'active') return { status: 'suspended', email: session.email }
    const [profile] = await database(`/profiles?select=handle,display_name,avatar_id&id=${own}`, { method: 'GET' }) as { handle: string; display_name: string; avatar_id: AccountProfile['avatarId'] }[]
    if (!profile) throw new AccountError('unknown')
    return { status: 'active', email: session.email, role: membership.role, profile: { handle: profile.handle, displayName: profile.display_name, avatarId: profile.avatar_id } }
  }

  /** Takes what the e-mail link left in the address, and cleans it before anything else can fail. */
  async function finishLink(): Promise<void> {
    const url = new URL(env.currentUrl())
    const hash = new URLSearchParams(url.hash.slice(1))
    const names = ['code', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'type', 'sb']
    const code = url.searchParams.get('code')
    const failure = url.searchParams.get('error_code') ?? hash.get('error_code') ?? url.searchParams.get('error') ?? hash.get('error')
    if (!code && !failure && !hash.has('access_token')) return
    for (const name of names) url.searchParams.delete(name)
    url.hash = ''
    env.replaceUrl(url.toString())
    if (failure) throw new AccountError('link-invalid')
    const verifier = storage.get(VERIFIER_KEY)
    // Tokens in the address are ignored: anybody could send a link that signs the person in as someone else.
    if (!code || !verifier) throw new AccountError('link-other-browser')
    saveSession(await auth('/token?grant_type=pkce', { auth_code: code, code_verifier: verifier }))
    storage.remove(VERIFIER_KEY)
  }

  return {
    load() {
      // React runs effects twice in development, and the link works only once.
      loading ??= (async () => {
        try { await finishLink() } catch (error) { if (!readSession()) throw error }
        return readAccount()
      })().finally(() => { loading = null })
      return loading
    },

    async requestSignIn(email) {
      const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)))
      const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
      const query = env.returnUrl ? `?redirect_to=${encodeURIComponent(env.returnUrl)}` : ''
      await auth(`/otp${query}`, { email: email.trim(), create_user: true, code_challenge: challenge, code_challenge_method: 's256' })
      // Only now: a refused request must not break the link already in the person's inbox.
      storage.set(VERIFIER_KEY, verifier)
    },

    async confirmCode(email, code) {
      try {
        saveSession(await auth('/verify', { type: 'email', email: email.trim(), token: code.replace(/\s/g, '') }))
      } catch (error) {
        if (error instanceof AccountError && ['link-invalid', 'email-refused', 'unknown'].includes(error.code)) throw new AccountError('code-invalid')
        throw error
      }
      storage.remove(VERIFIER_KEY)
      return readAccount()
    },

    async redeemInvite({ code, handle, displayName, avatarId, isAdult, rulesVersion }) {
      try {
        await database('/rpc/redeem_invite', { body: { code, handle: handle.trim().replace(/^@/, '').toLowerCase(), display_name: displayName.trim(), avatar_id: avatarId, is_adult: isAdult, rules_version: rulesVersion } })
      } catch (error) {
        // The first try can have worked with its answer lost on the way.
        if (!(error instanceof AccountError) || error.code !== 'already-member') throw error
      }
      return readAccount()
    },

    async signOut() {
      const session = readSession()
      storage.remove(SESSION_KEY)
      storage.remove(VERIFIER_KEY)
      if (session) await send('/auth/v1/logout?scope=local', { token: session.accessToken }).catch(() => undefined)
    },

    async deleteAccount() {
      await database('/rpc/delete_account', { body: {} })
      storage.remove(SESSION_KEY)
      storage.remove(VERIFIER_KEY)
    },
  }
}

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
