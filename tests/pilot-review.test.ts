// OLIMPO-116: lost answers, late answers and two tabs, found by using the pilot with a server that fails.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { AccountError, authError, type AccountErrorCode } from '../src/services/account-errors'
import { clearDrafts, createDrafts } from '../src/services/room-feed'
import { createSupabaseAccount } from '../src/services/supabase-account'
import { createSupabaseClient, SESSION_KEY, type AccountEnvironment } from '../src/services/supabase-client'
import { createSupabaseCommunity } from '../src/services/supabase-community'

const page = 'https://app.test/'
type Reply = { status: number; body?: unknown }
type Call = { path: string; body: Record<string, unknown>; token: string | null }
const ok = (body?: unknown): Reply => ({ status: 200, body })
const refused = (message: string): Reply => ({ status: 403, body: { code: '42501', message } })
const fails = (promise: Promise<unknown>, code: AccountErrorCode) => assert.rejects(promise, (error) => { assert.ok(error instanceof AccountError, String(error)); assert.equal(error.code, code); return true })

/** `answer` is the whole server: it can wait, change the session meanwhile, or lose the answer by throwing. */
function setup(answer: (call: Call) => Reply | Promise<Reply>) {
  const values = new Map<string, string>()
  const calls: Call[] = []
  const state = { url: page }
  const env: AccountEnvironment = {
    fetch: (async (input: string, init: RequestInit) => {
      const call = { path: input.replace('https://pilot.test', ''), body: init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}, token: new Headers(init.headers).get('authorization') }
      calls.push(call)
      const reply = await answer(call)
      return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status })
    }) as typeof fetch,
    storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } },
    currentUrl: () => state.url, replaceUrl: (url) => { state.url = url }, returnUrl: page, now: () => 1_000_000, exclusive: (task) => task(),
  }
  const client = createSupabaseClient({ url: 'https://pilot.test', publishableKey: 'sb_publishable_test' }, env)
  const signIn = (person: string, expiresAt = 9_000_000) => { values.set(SESSION_KEY, JSON.stringify({ accessToken: `${person}-token`, refreshToken: `${person}-refresh`, expiresAt, userId: person, email: `${person}@example.test` })) }
  return { values, calls, state, env, signIn, account: createSupabaseAccount(client, env), community: createSupabaseCommunity(client) }
}
const sessionOf = (person: string) => ok({ access_token: `${person}-new`, refresh_token: `${person}-refresh-2`, expires_in: 3600, user: { id: person, email: `${person}@example.test` } })
const personOf = (call: Call) => call.token?.replace('Bearer ', '').split('-')[0]
const active = (call: Call): Reply => call.path.includes('/memberships') ? ok([{ role: 'participant', status: 'active' }]) : ok([{ handle: 'x', display_name: personOf(call), avatar_id: 'solar' }])

const realTimeout = AbortSignal.timeout
beforeEach(() => { AbortSignal.timeout = () => new AbortController().signal })
afterEach(() => { AbortSignal.timeout = realTimeout })

describe('resposta atrasada da conta anterior', () => {
  it('sair enquanto a conta é lida não a traz de volta', async () => {
    const s = setup((call) => { if (call.path.includes('/profiles')) s.values.delete(SESSION_KEY); return active(call) })
    s.signIn('ana')
    assert.deepEqual(await s.account.load(), { status: 'signed-out' })
  })

  it('entrar com outra conta enquanto a primeira é lida devolve a nova', async () => {
    const s = setup((call) => { if (call.path.includes('/profiles') && personOf(call) === 'ana') s.signIn('bia'); return active(call) })
    s.signIn('ana')
    const state = await s.account.load()
    assert.equal(state.status === 'active' && `${state.userId} ${state.profile.displayName}`, 'bia bia')
  })

  it('uma recusa atrasada não repete a ação com a conta nova nem termina a sessão dela', async () => {
    for (const late of [{ status: 401, body: {} }, { status: 409, body: { code: '23503', message: 'x' } }]) {
      const s = setup(() => { s.signIn('bia'); return late })
      s.signIn('ana')
      await fails(s.account.deleteAccount(), 'session-expired')
      assert.deepEqual(s.calls.map(personOf), ['ana'])
      assert.match(s.values.get(SESSION_KEY) ?? '', /"bia"/)
    }
  })
})

describe('link do e-mail', () => {
  it('sem internet na volta do link, tentar de novo ainda entra', async () => {
    let online = false
    const s = setup((call) => {
      if (call.path.includes('/otp')) return ok({})
      if (!online) throw new TypeError('Failed to fetch')
      return call.path.includes('/token') ? sessionOf('ana') : active(call)
    })
    await s.account.requestSignIn('ana@example.test')
    s.state.url = `${page}?code=abc`
    await fails(s.account.load(), 'offline')
    assert.equal(s.state.url, page)
    online = true
    assert.equal((await s.account.load()).status, 'active')
  })

  it('o e-mail que chegou depois de a resposta se perder também entra', async () => {
    let sent = ''
    const s = setup(async (call) => {
      if (call.path.includes('/otp')) { sent = String(call.body.code_challenge); throw new TypeError('Failed to fetch') }
      if (!call.path.includes('/token')) return active(call)
      const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(call.body.code_verifier)))).toString('base64url')
      return challenge === sent ? sessionOf('ana') : { status: 400, body: { error_code: 'bad_code_verifier' } }
    })
    await fails(s.account.requestSignIn('ana@example.test'), 'offline')
    s.state.url = `${page}?code=abc`
    assert.equal((await s.account.load()).status, 'active')
    assert.deepEqual([...s.values.keys()], [SESSION_KEY])
  })

  it('o limite de e-mails tem texto próprio, diferente do limite de mensagens', () => {
    assert.equal(authError(429, 'over_email_send_rate_limit').code, 'email-limit')
    assert.equal(authError(429, 'over_request_rate_limit').code, 'too-many')
  })
})

describe('mensagens', () => {
  it('sair da sala, ou entrar de novo, e reenviar o mesmo texto usa o mesmo id', () => {
    const s = setup(() => ok())
    const drafts = createDrafts(s.env.storage, 'ana')
    drafts.set('athena', 'oi', 'm9')
    const id = drafts.attempt('athena', 'oi', 'm9')
    const again = createDrafts(s.env.storage, 'ana')
    assert.deepEqual([again.get('athena'), again.replyTo('athena')], ['oi', 'm9'])
    assert.equal(again.attempt('athena', 'oi', 'm9'), id)
    again.set('athena', 'oi!', 'm9')
    assert.notEqual(again.attempt('athena', 'oi!', 'm9'), id)
  })

  it('um envio que termina tarde só apaga o rascunho que enviou', () => {
    const s = setup(() => ok())
    const drafts = createDrafts(s.env.storage, 'ana')
    drafts.set('athena', 'primeira')
    const id = drafts.attempt('athena', 'primeira', null)
    drafts.set('athena', 'segunda')
    drafts.sent('athena', id)
    assert.equal(drafts.get('athena'), 'segunda')
    drafts.sent('athena', drafts.attempt('athena', 'segunda', null))
    assert.equal(drafts.get('athena'), '')
  })

  it('duas abas não apagam o rascunho uma da outra, e quem saiu não o deixa voltar', () => {
    const s = setup(() => ok())
    const [first, second] = [createDrafts(s.env.storage, 'ana'), createDrafts(s.env.storage, 'ana')]
    first.set('athena', 'da primeira aba')
    second.set('hermes', 'da segunda aba')
    const saved = createDrafts(s.env.storage, 'ana')
    assert.deepEqual([saved.get('athena'), saved.get('hermes')], ['da primeira aba', 'da segunda aba'])
    clearDrafts(s.env.storage)
    createDrafts(s.env.storage, 'bia').set('ares', 'de outra pessoa')
    first.set('athena', '')
    assert.equal(createDrafts(s.env.storage, 'ana').get('athena'), '')
    assert.equal(createDrafts(s.env.storage, 'bia').get('ares'), 'de outra pessoa')
  })

  it('remover o que já foi removido, por outra pessoa ou por um pedido sem resposta, não é erro', async () => {
    const rows: Record<string, unknown[]> = { m1: [{ deleted_at: '2026-12-30T10:00:00+00:00' }], m2: [{ deleted_at: null }], m3: [] }
    const s = setup((call) => call.path.includes('/rpc/') ? refused('OLIMPO_NOT_ALLOWED') : ok(rows[new URL(`https://x${call.path}`).searchParams.get('id')?.slice(3) ?? '']))
    s.signIn('ana')
    await s.community.removeMessage('m1')
    await fails(s.community.removeMessage('m2'), 'not-allowed')
    await fails(s.community.removeMessage('m3'), 'not-allowed')
  })
})
