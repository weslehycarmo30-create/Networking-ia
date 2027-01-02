// OLIMPO-112: e-mail sign-in, invite and leaving, against a simulated Supabase server. What only the
// real server can prove is listed in docs/SERVIDOR.md.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { AccountError, type AccountErrorCode } from '../src/services/account-errors'
import { readServerConfig } from '../src/services/server-config'
import { createSupabaseAccount } from '../src/services/supabase-account'
import { createSupabaseClient, SESSION_KEY, type AccountEnvironment } from '../src/services/supabase-client'

const server = { url: 'https://pilot.test', publishableKey: 'sb_publishable_test' }
const connect = (env: AccountEnvironment) => createSupabaseAccount(createSupabaseClient(server, env), env)
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const page = 'https://app.test/Networking-ia/'

type Call = { path: string; method: string; body: Record<string, unknown> | null; token: string | null; key: string | null }
type Reply = { status: number; body?: unknown } | 'offline'

/** Answers like the server; `replies` overrides one address, once per item, then the default returns. */
function setup() {
  const calls: Call[] = []
  const replies: Record<string, Reply[]> = {}
  const values = new Map<string, string>()
  const state = { url: page, now: 1_000_000, member: null as { role: string; status: string } | null, tokens: 0, challenge: '' }
  const session = () => { state.tokens += 1; return { access_token: `access-${state.tokens}`, refresh_token: `refresh-${state.tokens}`, expires_in: 3600, user: { id: 'user-1', email: 'ana@example.test' } } }
  const answer = (call: Call): Reply => {
    const path = call.path.split('?')[0]
    const forced = replies[path]?.shift()
    if (forced) return forced
    switch (path) {
      case '/auth/v1/otp': state.challenge = String(call.body?.code_challenge); return { status: 200, body: {} }
      case '/auth/v1/verify': return call.body?.token === '123456' ? { status: 200, body: session() } : { status: 403, body: { error_code: 'otp_expired' } }
      case '/auth/v1/token': {
        if (call.path.endsWith('refresh_token')) return { status: 200, body: session() }
        const challenge = createHash('sha256').update(String(call.body?.code_verifier)).digest('base64url')
        return challenge === state.challenge ? { status: 200, body: session() } : { status: 400, body: { error_code: 'bad_code_verifier' } }
      }
      case '/auth/v1/logout': return { status: 204 }
      case '/rest/v1/memberships': return { status: 200, body: state.member ? [state.member] : [] }
      case '/rest/v1/profiles': return { status: 200, body: [{ handle: 'ana.lima', display_name: 'Ana', avatar_id: 'solar' }] }
      case '/rest/v1/rpc/redeem_invite': state.member = { role: 'participant', status: 'active' }; return { status: 204 }
      case '/rest/v1/rpc/delete_account': state.member = null; return { status: 204 }
      default: return { status: 404 }
    }
  }
  const env: AccountEnvironment = {
    fetch: (async (input: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      const call: Call = { path: input.replace(server.url, ''), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null, token: headers.get('authorization'), key: headers.get('apikey') }
      calls.push(call)
      const reply = answer(call)
      if (reply === 'offline') throw new TypeError('Failed to fetch')
      return new Response(reply.body === undefined ? null : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status })
    }) as typeof fetch,
    storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } },
    currentUrl: () => state.url,
    replaceUrl: (url) => { state.url = url },
    returnUrl: page,
    now: () => state.now,
    exclusive: (task) => task(),
  }
  const account = connect(env)
  const signIn = () => account.confirmCode('ana@example.test', '123456')
  const paths = () => calls.map((call) => call.path.split('?')[0])
  return { account, calls, replies, values, state, env, signIn, paths }
}
const fails = (promise: Promise<unknown>, code: AccountErrorCode) => assert.rejects(promise, (error) => { assert.ok(error instanceof AccountError, String(error)); assert.equal(error.code, code); return true })
const invite = { code: 'ABCD-1234-ABCD-1234', handle: ' @Ana.Lima ', displayName: ' Ana ', avatarId: 'solar', isAdult: true, rulesVersion: 1 }
const refused = (message: string, code = '22023', status = 400): Reply => ({ status, body: { code, message } })

let s: ReturnType<typeof setup>
// Timeouts of the adapter would keep the test process open.
const realTimeout = AbortSignal.timeout
beforeEach(() => { s = setup(); AbortSignal.timeout = () => new AbortController().signal })
afterEach(() => { AbortSignal.timeout = realTimeout })

describe('entrada por e-mail', () => {
  it('sem sessão, mostra a entrada sem falar com o servidor', async () => {
    assert.deepEqual(await s.account.load(), { status: 'signed-out' })
    assert.equal(s.calls.length, 0)
  })

  it('pede o e-mail, abre o link uma vez só e limpa o endereço', async () => {
    await s.account.requestSignIn(' ana@example.test ')
    assert.equal(s.calls[0].path, `/auth/v1/otp?redirect_to=${encodeURIComponent(page)}`)
    assert.equal(s.calls[0].body?.email, 'ana@example.test')
    assert.equal(s.calls[0].key, server.publishableKey)
    s.state.url = `${page}?lang=en&code=abc`
    // React asks twice in development.
    const [first, second] = await Promise.all([s.account.load(), s.account.load()])
    assert.deepEqual(first, { status: 'needs-invite', email: 'ana@example.test' })
    assert.deepEqual(second, first)
    assert.equal(s.state.url, `${page}?lang=en`)
    assert.equal(s.paths().filter((path) => path === '/auth/v1/token').length, 1)
    assert.deepEqual([...s.values.keys()], [SESSION_KEY])
  })

  it('link vencido, aberto em outro navegador ou com tokens de outra pessoa não entra', async () => {
    s.state.url = `${page}?error=access_denied&error_code=otp_expired#error=access_denied&error_code=otp_expired`
    await fails(s.account.load(), 'link-invalid')
    assert.equal(s.state.url, page)
    s.state.url = `${page}?code=abc`
    await fails(s.account.load(), 'link-other-browser')
    s.state.url = `${page}#access_token=evil&refresh_token=evil&token_type=bearer`
    await fails(s.account.load(), 'link-other-browser')
    assert.equal(s.state.url, page)
    assert.equal(s.calls.length, 0)
    assert.equal(s.values.size, 0)
  })

  it('aceita o código digitado, com espaços, e recusa o errado', async () => {
    await fails(s.account.confirmCode('ana@example.test', '000000'), 'code-invalid')
    assert.deepEqual(await s.account.confirmCode('ana@example.test', '123 456'), { status: 'needs-invite', email: 'ana@example.test' })
  })

  it('explica recusa de envio e excesso de pedidos, sem estragar o link anterior', async () => {
    await s.account.requestSignIn('ana@example.test')
    const kept = [...s.values]
    s.replies['/auth/v1/otp'] = [{ status: 400, body: { error_code: 'email_address_not_authorized' } }, { status: 429, body: { error_code: 'over_email_send_rate_limit' } }, { status: 540, body: '<html>paused</html>' }]
    await fails(s.account.requestSignIn('x@example.test'), 'email-refused')
    await fails(s.account.requestSignIn('ana@example.test'), 'email-limit')
    await fails(s.account.requestSignIn('ana@example.test'), 'server-unavailable')
    assert.deepEqual([...s.values], kept)
  })
})

describe('convite', () => {
  it('resgata e devolve a conta ativa', async () => {
    await s.signIn()
    assert.deepEqual(await s.account.redeemInvite(invite), { status: 'active', userId: 'user-1', email: 'ana@example.test', role: 'participant', profile: { handle: 'ana.lima', displayName: 'Ana', avatarId: 'solar' } })
    const call = s.calls.find((item) => item.path === '/rest/v1/rpc/redeem_invite')
    assert.deepEqual(call?.body, { code: invite.code, handle: 'ana.lima', display_name: 'Ana', avatar_id: 'solar', is_adult: true, rules_version: 1 })
    assert.equal(call?.token, 'Bearer access-1')
  })

  it('traduz cada recusa do banco', async () => {
    await s.signIn()
    const cases: [Reply, AccountErrorCode][] = [
      [refused('OLIMPO_INVALID_INVITE'), 'invite-invalid'], [refused('OLIMPO_ADULTS_ONLY'), 'adults-only'], [refused('OLIMPO_RULES_REQUIRED'), 'rules-required'],
      [refused('duplicate key value violates unique constraint "profiles_handle_key"', '23505', 409), 'handle-taken'],
      [refused('new row for relation "profiles" violates check constraint "profiles_handle_check"', '23514'), 'handle-invalid'],
      [refused('new row for relation "profiles" violates check constraint "profiles_display_name_check"', '23514'), 'name-invalid'],
    ]
    for (const [reply, code] of cases) { s.replies['/rest/v1/rpc/redeem_invite'] = [reply]; await fails(s.account.redeemInvite(invite), code) }
    assert.equal((await s.account.load()).status, 'needs-invite')
  })

  it('e-mail suspenso recebe a mesma resposta de convite inválido, no banco e no app', () => {
    const sql = read('supabase/migrations/20261229120000_pilot_foundation.sql')
    assert.match(sql, /invite\.expires_at <= now\(\)\s+or private\.is_suspended_email\([\s\S]{0,90}then\s+raise exception 'OLIMPO_INVALID_INVITE'/)
    assert.doesNotMatch(new AccountError('invite-invalid').message, /suspens/i)
  })

  it('todo código OLIMPO_ que estas telas podem receber tem texto próprio', () => {
    const sql = read('supabase/migrations/20261229120000_pilot_foundation.sql')
    const errors = read('src/services/account-errors.ts')
    for (const name of ['redeem_invite', 'delete_account']) {
      const body = sql.slice(sql.indexOf(`create function private.${name}(`)).split('end $$;')[0]
      const codes = [...body.matchAll(/OLIMPO_\w+/g)].map((match) => match[0])
      assert.ok(codes.length >= 2, name)
      for (const code of codes) assert.match(errors, new RegExp(`${code}: '`), code)
    }
  })

  it('repetir depois de perder a resposta termina na conta ativa', async () => {
    await s.signIn()
    s.replies['/rest/v1/rpc/redeem_invite'] = ['offline', refused('OLIMPO_ALREADY_MEMBER', '23505', 409)]
    await fails(s.account.redeemInvite(invite), 'offline')
    s.state.member = { role: 'participant', status: 'active' }
    assert.equal((await s.account.redeemInvite(invite)).status, 'active')
  })
})

describe('sessão', () => {
  it('renova antes de vencer, uma vez para pedidos simultâneos de outra aba', async () => {
    await s.signIn()
    s.state.member = { role: 'admin', status: 'active' }
    s.state.now += 3600_000
    assert.equal((await s.account.load()).status, 'active')
    assert.equal(s.paths().filter((path) => path === '/auth/v1/token').length, 1)
    assert.equal(s.calls.at(-1)?.token, 'Bearer access-2')
  })

  it('usa a sessão que outra aba já renovou', async () => {
    await s.signIn()
    let raced = false
    const account = connect({ ...s.env, exclusive: async (task) => {
      if (!raced) { raced = true; s.values.set(SESSION_KEY, JSON.stringify({ accessToken: 'other-tab', refreshToken: 'r', expiresAt: s.state.now + 7200_000, userId: 'user-1', email: 'ana@example.test' })) }
      return task()
    } })
    s.state.now += 3600_000
    await account.load()
    assert.equal(s.calls.at(-1)?.token, 'Bearer other-tab')
    assert.ok(!s.paths().includes('/auth/v1/token'))
  })

  it('sessão recusada pelo servidor termina e pede nova entrada', async () => {
    await s.signIn()
    s.replies['/rest/v1/memberships'] = [{ status: 401, body: { code: 'PGRST301', message: 'JWT expired' } }]
    s.replies['/auth/v1/token'] = [{ status: 400, body: { error_code: 'refresh_token_not_found' } }]
    await fails(s.account.load(), 'session-expired')
    assert.deepEqual(await s.account.load(), { status: 'signed-out' })
  })

  it('sem internet ou com o servidor fora do ar, a sessão continua guardada', async () => {
    await s.signIn()
    s.replies['/rest/v1/memberships'] = ['offline', { status: 503 }]
    await fails(s.account.load(), 'offline')
    await fails(s.account.load(), 'server-unavailable')
    s.state.now += 3600_000
    s.replies['/auth/v1/token'] = ['offline']
    await fails(s.account.load(), 'offline')
    assert.equal((await s.account.load()).status, 'needs-invite')
  })

  it('conta suspensa é reconhecida sem ler o perfil', async () => {
    await s.signIn()
    s.state.member = { role: 'participant', status: 'suspended' }
    assert.deepEqual(await s.account.load(), { status: 'suspended', email: 'ana@example.test' })
    assert.ok(!s.paths().includes('/rest/v1/profiles'))
  })

  it('navegador sem armazenamento ainda entra nesta visita', async () => {
    const refuse = () => { throw new Error('denied') }
    const account = connect({ ...s.env, storage: { getItem: refuse, setItem: refuse, removeItem: refuse } })
    await account.confirmCode('ana@example.test', '123456')
    assert.equal((await account.load()).status, 'needs-invite')
  })
})

describe('sair e excluir', () => {
  it('sair funciona sem internet e apaga a sessão deste aparelho', async () => {
    await s.signIn()
    s.replies['/auth/v1/logout'] = ['offline']
    await s.account.signOut()
    assert.equal(s.values.size, 0)
    assert.equal(s.calls.at(-1)?.path, '/auth/v1/logout?scope=local')
    assert.deepEqual(await s.account.load(), { status: 'signed-out' })
  })

  it('sair durante a renovação não traz a sessão de volta', async () => {
    await s.signIn()
    s.state.now += 3600_000
    const account = connect({ ...s.env, fetch: (async (input: string, init: RequestInit) => {
      const response = await s.env.fetch(input, init)
      if (input.includes('refresh_token')) s.values.delete(SESSION_KEY)
      return response
    }) as typeof fetch })
    await fails(account.load(), 'session-expired')
    assert.equal(s.values.size, 0)
  })

  it('excluir só termina a sessão quando o servidor confirma', async () => {
    await s.signIn()
    s.replies['/rest/v1/rpc/delete_account'] = [refused('OLIMPO_LAST_ADMIN'), 'offline']
    await fails(s.account.deleteAccount(), 'last-admin')
    await fails(s.account.deleteAccount(), 'offline')
    assert.ok(s.values.has(SESSION_KEY))
    await s.account.deleteAccount()
    assert.equal(s.values.size, 0)
  })
})

describe('demonstração sem servidor', () => {
  it('sem as duas variáveis não há servidor, e o site publicado não as define', () => {
    assert.equal(readServerConfig({}), null)
    assert.equal(readServerConfig({ OLIMPO_SUPABASE_URL: '  ', OLIMPO_SUPABASE_PUBLISHABLE_KEY: '' }), null)
    for (const name of readdirSync(new URL('../.github/workflows/', import.meta.url))) assert.doesNotMatch(read(`.github/workflows/${name}`), /OLIMPO_SUPABASE/, name)
    assert.match(read('src/main.tsx'), /__OLIMPO_SERVER__ \? lazy\(\(\) => import\('\.\/ui\/PilotApp'\)\) : null/)
  })

  it('configuração pela metade, sem https ou com chave secreta interrompe a compilação', () => {
    const url = 'https://pilot.test'
    const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`
    assert.deepEqual(readServerConfig({ OLIMPO_SUPABASE_URL: `${url}/`, OLIMPO_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc' }), { url, publishableKey: 'sb_publishable_abc' })
    assert.ok(readServerConfig({ OLIMPO_SUPABASE_URL: url, OLIMPO_SUPABASE_PUBLISHABLE_KEY: jwt('anon') }))
    assert.throws(() => readServerConfig({ OLIMPO_SUPABASE_URL: url }), /both/)
    assert.throws(() => readServerConfig({ OLIMPO_SUPABASE_URL: 'http://pilot.test', OLIMPO_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc' }), /https/)
    for (const key of ['sb_secret_abc', jwt('service_role'), 'abc']) {
      assert.throws(() => readServerConfig({ OLIMPO_SUPABASE_URL: url, OLIMPO_SUPABASE_PUBLISHABLE_KEY: key }), (error: Error) => /not a publishable key/.test(error.message) && !error.message.includes(key))
    }
  })
})
