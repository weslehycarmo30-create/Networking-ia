// OLIMPO-112: account adapter for the pilot server.
// Sign-in uses PKCE: the e-mail link carries a code that only works together with a secret kept in this
// browser. The code typed from the e-mail works anywhere, which is what the Android app needs.
import type { AccountProfile, AccountService, AccountState } from './contracts'
import { AccountError } from './account-errors'
import type { AccountEnvironment, SupabaseClient } from './supabase-client'

/** Secrets of the last requests, newest first. More than one, because a request can lose its answer and
    still send the e-mail. */
const VERIFIER_KEY = 'olimpo:pilot-verifier'
const KEPT_VERIFIERS = 3

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

export function createSupabaseAccount({ storage, readSession, saveSession, send, auth, database, endSession }: SupabaseClient, env: AccountEnvironment): AccountService {
  let loading: Promise<AccountState> | null = null
  /** From a link, until the server answers: it is no longer in the address. */
  let linkCode: string | null = null
  const verifiers = () => (storage.get(VERIFIER_KEY) ?? '').split(',').filter(Boolean)

  async function readAccount(): Promise<AccountState> {
    const session = readSession()
    if (!session) return { status: 'signed-out' }
    const own = encodeURIComponent(`eq.${session.userId}`)
    const [membership] = await database(`/memberships?select=role,status&user_id=${own}`, { method: 'GET' }) as { role: 'participant' | 'moderator' | 'admin'; status: 'active' | 'suspended' }[]
    // The person left, or somebody else came in, while the server answered.
    const changed = () => readSession()?.userId !== session.userId
    if (changed()) return readAccount()
    if (!membership) return { status: 'needs-invite', email: session.email }
    if (membership.status !== 'active') return { status: 'suspended', email: session.email }
    const [profile] = await database(`/profiles?select=handle,display_name,avatar_id&id=${own}`, { method: 'GET' }) as { handle: string; display_name: string; avatar_id: AccountProfile['avatarId'] }[]
    if (changed()) return readAccount()
    if (!profile) throw new AccountError('unknown')
    return { status: 'active', userId: session.userId, email: session.email, role: membership.role, profile: { handle: profile.handle, displayName: profile.display_name, avatarId: profile.avatar_id } }
  }

  /** Takes what the e-mail link left in the address, and cleans it before anything else can fail. */
  async function finishLink(): Promise<void> {
    const url = new URL(env.currentUrl())
    const hash = new URLSearchParams(url.hash.slice(1))
    const names = ['code', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'type', 'sb']
    const code = url.searchParams.get('code')
    const failure = url.searchParams.get('error_code') ?? hash.get('error_code') ?? url.searchParams.get('error') ?? hash.get('error')
    if (code || failure || hash.has('access_token')) {
      for (const name of names) url.searchParams.delete(name)
      url.hash = ''
      env.replaceUrl(url.toString())
      linkCode = null
      if (failure) throw new AccountError('link-invalid')
      // Tokens in the address are ignored: anybody could send a link that signs the person in as someone else.
      if (!code) throw new AccountError('link-other-browser')
      linkCode = code
    }
    if (!linkCode) return
    for (const verifier of verifiers()) {
      try {
        saveSession(await auth('/token?grant_type=pkce', { auth_code: linkCode, code_verifier: verifier }))
        linkCode = null
        storage.remove(VERIFIER_KEY)
        return
      } catch (error) {
        const reason = error instanceof AccountError ? error.code : 'unknown'
        if (reason === 'link-other-browser') continue
        // Without an answer the link is still good: trying again uses it.
        if (!['offline', 'server-unavailable', 'too-many'].includes(reason)) linkCode = null
        throw error
      }
    }
    linkCode = null
    throw new AccountError('link-other-browser')
  }

  return {
    load() {
      // React runs effects twice in development, and the link works only once.
      loading ??= (async () => {
        try { await finishLink() } catch (error) { if (!readSession()) throw error; linkCode = null }
        return readAccount()
      })().finally(() => { loading = null })
      return loading
    },

    async requestSignIn(email) {
      const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)))
      const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
      const query = env.returnUrl ? `?redirect_to=${encodeURIComponent(env.returnUrl)}` : ''
      const keep = () => storage.set(VERIFIER_KEY, [verifier, ...verifiers()].slice(0, KEPT_VERIFIERS).join(','))
      try {
        await auth(`/otp${query}`, { email: email.trim(), create_user: true, code_challenge: challenge, code_challenge_method: 's256' })
      } catch (error) {
        // No answer does not mean no e-mail. A refusal does, and keeps what the earlier links need.
        if (error instanceof AccountError && error.code === 'offline') keep()
        throw error
      }
      keep()
    },

    async confirmCode(email, code) {
      try {
        saveSession(await auth('/verify', { type: 'email', email: email.trim(), token: code.replace(/\s/g, '') }))
      } catch (error) {
        if (error instanceof AccountError && ['link-invalid', 'email-refused', 'unknown'].includes(error.code)) throw new AccountError('code-invalid')
        throw error
      }
      linkCode = null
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
      endSession()
      storage.remove(VERIFIER_KEY)
      if (session) await send('/auth/v1/logout?scope=local', { token: session.accessToken }).catch(() => undefined)
    },

    async deleteAccount() {
      await database('/rpc/delete_account', { body: {} })
      endSession()
      storage.remove(VERIFIER_KEY)
    },
  }
}
