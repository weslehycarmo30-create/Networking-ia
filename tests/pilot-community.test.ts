// OLIMPO-113: rooms, profiles, blocks and reports against a simulated server that follows the rules of
// supabase/migrations. The rules themselves are tested on Postgres by supabase/tests/pilot_rules.sql.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { AccountError, type AccountErrorCode } from '../src/services/account-errors'
import type { RoomMessage } from '../src/services/contracts'
import { changesSince, clearDrafts, createDrafts, createRoomFeed, mergeChanges, nextPollDelay, POLL_MS } from '../src/services/room-feed'
import { createSupabaseClient, SESSION_KEY } from '../src/services/supabase-client'
import { createSupabaseCommunity } from '../src/services/supabase-community'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
type Call = { table: string; method: string; query: URLSearchParams; body: Record<string, unknown> | null }
type Reply = { status: number; body?: unknown } | 'offline'
const refused = (message: string, code: string, status = 400): Reply => ({ status, body: { code, message } })
const duplicate = (constraint: string) => refused(`duplicate key value violates unique constraint "${constraint}"`, '23505', 409)
const person = (id: string) => ({ id, handle: id, display_name: id.toUpperCase(), avatar_id: 'solar' })
const row = (id: string, author = 'bia', more = {}) => ({ id, room_id: 'athena', body: `texto ${id}`, reply_to: null, created_at: '2026-12-29T10:00:00+00:00', edited_at: null, deleted_at: null, updated_at: '2026-12-29T10:00:00+00:00', author: person(author), message_reactions: [], ...more })

function setup() {
  const calls: Call[] = []
  const replies: Reply[] = []
  const values = new Map([[SESSION_KEY, JSON.stringify({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000, userId: 'ana', email: 'ana@example.test' })]])
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
  const client = createSupabaseClient({ url: 'https://pilot.test', publishableKey: 'sb_publishable_test' }, {
    fetch: (async (input: string, init: RequestInit) => {
      const url = new URL(input)
      calls.push({ table: url.pathname.replace('/rest/v1/', ''), method: init.method ?? '', query: url.searchParams, body: init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null })
      const reply = replies.shift() ?? { status: 200, body: [] }
      if (reply === 'offline') throw new TypeError('Failed to fetch')
      return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status })
    }) as typeof fetch,
    storage, currentUrl: () => 'https://app.test/', replaceUrl: () => undefined, now: () => Date.now(), exclusive: (task) => task(),
  })
  return { calls, replies, values, storage, community: createSupabaseCommunity(client) }
}
const fails = (promise: Promise<unknown>, code: AccountErrorCode) => assert.rejects(promise, (error) => { assert.ok(error instanceof AccountError, String(error)); assert.equal(error.code, code); return true })

let s: ReturnType<typeof setup>
const realTimeout = AbortSignal.timeout
beforeEach(() => { s = setup(); AbortSignal.timeout = () => new AbortController().signal })
afterEach(() => { AbortSignal.timeout = realTimeout })

describe('mensagens', () => {
  const draft = { id: 'm1', roomId: 'athena', text: ' oi ', replyToId: null }

  it('lê as mais recentes da sala, da mais antiga para a mais nova', async () => {
    s.replies.push({ status: 200, body: [row('2', 'ana', { edited_at: 'x', message_reactions: [{ profile_id: 'bia', emoji: '💡' }] }), row('1', 'bia', { deleted_at: 'x', body: '' })] })
    const messages = await s.community.listMessages('athena', { before: '2026-12-30T00:00:00+00:00' })
    assert.deepEqual(messages.map((message) => [message.id, message.author.displayName, message.edited, message.removed]), [['1', 'BIA', false, true], ['2', 'ANA', true, false]])
    assert.deepEqual(messages[1].reactions, [{ memberId: 'bia', emoji: '💡' }])
    const { query } = s.calls[0]
    assert.deepEqual([query.get('room_id'), query.get('created_at'), query.get('limit')], ['eq.athena', 'lt.2026-12-30T00:00:00+00:00', '50'])
  })

  it('envia em nome da própria pessoa, com o id escolhido pelo app e sem a hora', async () => {
    s.replies.push({ status: 201 })
    await s.community.sendMessage(draft)
    assert.deepEqual(s.calls[0].body, { id: 'm1', room_id: 'athena', author_id: 'ana', body: 'oi', reply_to: null })
  })

  it('repetir depois de cair a internet não duplica nem falha', async () => {
    s.replies.push('offline', duplicate('messages_pkey'))
    await fails(s.community.sendMessage(draft), 'offline')
    await s.community.sendMessage(draft)
    assert.equal(s.calls[0].body?.id, s.calls[1].body?.id)
  })

  it('explica limite, permissão negada, resposta apagada e tamanho', async () => {
    const cases: [Reply, AccountErrorCode][] = [
      [refused('OLIMPO_TOO_FAST', '54000', 500), 'too-many'],
      [refused('new row violates row-level security policy for table "messages"', '42501', 403), 'not-allowed'],
      [refused('insert or update on table "messages" violates foreign key constraint "messages_room_id_reply_to_fkey"', '23503', 409), 'reply-gone'],
      [refused('insert or update on table "messages" violates foreign key constraint "messages_author_id_fkey"', '23503', 409), 'session-expired'],
    ]
    for (const [reply, code] of cases) { s = setup(); s.replies.push(reply); await fails(s.community.sendMessage(draft), code) }
    s = setup()
    await fails(s.community.sendMessage({ ...draft, text: '  ' }), 'message-invalid')
    await fails(s.community.editMessage('m1', 'a'.repeat(301)), 'message-invalid')
    assert.equal(s.calls.length, 0)
  })

  it('editar e remover usam as funções do banco, que conferem o autor', async () => {
    s.replies.push({ status: 204 }, { status: 204 }, refused('OLIMPO_NOT_ALLOWED', '42501', 403))
    await s.community.editMessage('m1', ' novo ')
    await s.community.removeMessage('m1')
    await fails(s.community.removeMessage('m2'), 'not-allowed')
    assert.deepEqual(s.calls.slice(0, 2).map((call) => [call.table, call.body]), [['rpc/edit_message', { message_id: 'm1', new_body: 'novo' }], ['rpc/remove_message', { message_id: 'm1' }]])
  })

  it('reage, troca a própria reação e tira', async () => {
    s.replies.push({ status: 201 }, duplicate('message_reactions_pkey'), { status: 204 }, { status: 204 })
    await s.community.react('m1', '👍')
    await s.community.react('m1', '💡')
    await s.community.react('m1', null)
    assert.deepEqual(s.calls.map((call) => call.method), ['POST', 'POST', 'PATCH', 'DELETE'])
    assert.deepEqual(s.calls[2].body, { emoji: '💡' })
    for (const call of s.calls.slice(2)) assert.deepEqual([call.query.get('message_id'), call.query.get('profile_id')], ['eq.m1', 'eq.ana'])
  })
})

describe('perfil, bloqueio e denúncia', () => {
  it('salva só o próprio perfil e percebe quando nada mudou', async () => {
    const saved = { ...person('ana'), bio: 'Oi', interests: ['IA'], territory_affinities: ['athena'] }
    s.replies.push({ status: 200, body: [saved] }, { status: 200, body: [] })
    const input = { displayName: ' ANA ', avatarId: 'solar', bio: 'Oi ', interests: ['IA', ' ', 'IA'], affinities: ['athena' as const] }
    assert.deepEqual(await s.community.updateProfile(input), { id: 'ana', handle: 'ana', displayName: 'ANA', avatarId: 'solar', bio: 'Oi', interests: ['IA'], affinities: ['athena'] })
    assert.equal(s.calls[0].query.get('id'), 'eq.ana')
    assert.deepEqual(s.calls[0].body?.interests, ['IA'])
    await fails(s.community.updateProfile(input), 'not-allowed')
  })

  it('bloqueia uma vez só, desbloqueia e lista', async () => {
    s.replies.push({ status: 201 }, duplicate('blocks_pkey'), { status: 204 }, { status: 200, body: [{ blocked: person('bia') }] })
    await s.community.block('bia')
    await s.community.block('bia')
    await s.community.unblock('bia')
    assert.deepEqual((await s.community.listBlocked()).map((item) => item.id), ['bia'])
    assert.deepEqual(s.calls[0].body, { blocker_id: 'ana', blocked_id: 'bia' })
    assert.deepEqual([s.calls[2].query.get('blocker_id'), s.calls[2].query.get('blocked_id')], ['eq.ana', 'eq.bia'])
  })

  it('denuncia pela função do banco, e o app nunca pede a cópia', async () => {
    const input = { targetType: 'message' as const, targetId: 'm1', reason: 'spam' as const, note: '  ' }
    s.replies.push({ status: 200, body: 'id' }, duplicate('reports_reporter_id_target_type_target_id_key'), refused('OLIMPO_INVALID_REPORT', '22023'), { status: 200, body: [{ target_id: 'm1' }] })
    await s.community.report(input)
    assert.deepEqual(s.calls[0].body, { target_type: 'message', target_id: 'm1', reason: 'spam', note: null })
    await fails(s.community.report(input), 'already-reported')
    await fails(s.community.report(input), 'report-invalid')
    assert.deepEqual(await s.community.listReported(), ['m1'])
    assert.deepEqual([s.calls[3].query.get('select'), s.calls[3].query.get('reporter_id')], ['target_id', 'eq.ana'])
    for (const file of ['src/services/supabase-community.ts', 'src/ui/PilotReport.tsx', 'src/ui/PilotRoom.tsx']) assert.doesNotMatch(read(file), /report_evidence/, file)
  })
})

describe('conexão e sessão', () => {
  it('sessão vencida termina, mas o rascunho volta para a mesma pessoa', async () => {
    const drafts = createDrafts(s.storage, 'ana')
    drafts.set('athena', 'texto que eu estava escrevendo')
    s.replies.push({ status: 401, body: {} }, { status: 400, body: { error_code: 'refresh_token_not_found' } })
    await fails(s.community.sendMessage({ id: 'm1', roomId: 'athena', text: 'texto', replyToId: null }), 'session-expired')
    assert.equal(s.values.has(SESSION_KEY), false)
    assert.equal(createDrafts(s.storage, 'ana').get('athena'), 'texto que eu estava escrevendo')
    assert.equal(createDrafts(s.storage, 'bia').get('athena'), '')
    clearDrafts(s.storage)
    assert.equal(createDrafts(s.storage, 'ana').get('athena'), '')
  })

  it('sem armazenamento o rascunho dura a visita; com dado estranho começa vazio', () => {
    const refuse = () => { throw new Error('denied') }
    const drafts = createDrafts({ getItem: refuse, setItem: refuse, removeItem: refuse }, 'ana')
    drafts.set('athena', 'oi')
    assert.equal(drafts.get('athena'), 'oi')
    for (const bad of ['{', 'null', '[]', '{"memberId":"ana","rooms":{"athena":3}}']) assert.equal(createDrafts({ ...s.storage, getItem: () => bad }, 'ana').get('athena'), '')
  })

  it('espera mais a cada falha, até um limite, e volta ao normal', () => {
    assert.deepEqual([0, 1, 2, 3, 10].map(nextPollDelay), [POLL_MS, 16_000, 32_000, 64_000, 64_000])
  })
})

describe('juntar o que mudou', () => {
  const message = (id: string, createdAt: string, changedAt = createdAt): RoomMessage => ({ id, roomId: 'athena', author: { id: 'bia', handle: 'bia', displayName: 'Bia', avatarId: 'solar' }, text: id, replyToId: null, createdAt, changedAt, edited: false, removed: false, reactions: [] })
  const at = (seconds: number) => new Date(Date.UTC(2026, 11, 29, 10, 0, seconds)).toISOString()
  const shown = [message('b', at(20)), message('c', at(30))]

  it('pede a partir de um pouco antes da última mudança vista', () => {
    assert.equal(changesSince([]), null)
    assert.equal(changesSince([message('b', at(20), at(50)), message('c', at(30))]), at(35))
  })

  it('acrescenta novas em ordem, troca as mudadas e ignora antigas fora da tela', () => {
    const merged = mergeChanges(shown, [message('a', at(10), at(40)), { ...message('b', at(20), at(41)), removed: true }, message('d', at(35))])
    assert.deepEqual(merged.map((item) => [item.id, item.removed]), [['b', true], ['c', false], ['d', false]])
  })

  it('sem novidade devolve a mesma lista, para a tela não se mexer', () => {
    assert.equal(mergeChanges(shown, [shown[1]]), shown)
  })
})

describe('leituras ao mesmo tempo', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 29, 10, minute)).toISOString()
  const message = (minute: number): RoomMessage => ({ id: String(minute), roomId: 'athena', author: { id: 'bia', handle: 'bia', displayName: 'Bia', avatarId: 'solar' }, text: 'oi', replyToId: null, createdAt: at(minute), changedAt: at(minute), edited: false, removed: false, reactions: [] })
  const page = (from: number, count: number) => Array.from({ length: count }, (_, index) => message(from + index))

  for (const last of ['consulta', 'página anterior']) it(`as mensagens anteriores não somem quando a resposta da ${last} chega por último`, async () => {
    const waiting = new Map<string, () => void>()
    const answer = (name: string) => { waiting.get(name)?.(); waiting.delete(name) }
    const reply = <T,>(name: string, value: T) => new Promise<T>((resolve) => waiting.set(name, () => resolve(value)))
    let shown: RoomMessage[] = []
    let hasEarlier = false
    const feed = createRoomFeed({
      listMessages: (_room, options) => options?.before ? reply('earlier', page(7, 3)) : Promise.resolve(page(10, 50)),
      listChanges: () => reply('changes', [message(70)]),
    }, 'athena', (messages, more) => { shown = messages; hasEarlier = more })
    await feed.refresh(true)
    assert.deepEqual([shown.length, hasEarlier], [50, true])

    const both = Promise.all([feed.refresh(false), feed.loadEarlier()])
    const order = last === 'consulta' ? ['earlier', 'changes'] : ['changes', 'earlier']
    // The second round answers what only starts after the other reading is over.
    for (const name of [...order, ...order]) { await new Promise(setImmediate); answer(name) }
    await both
    assert.deepEqual(shown.map((item) => item.id), [...page(7, 53), message(70)].map((item) => item.id))
    assert.equal(hasEarlier, false)
  })

  it('uma leitura que falha não trava a seguinte', async () => {
    let fail = true
    let shown: RoomMessage[] = []
    const feed = createRoomFeed({ listMessages: async () => { if (fail) throw new AccountError('offline'); return page(1, 2) }, listChanges: async () => [] }, 'athena', (messages) => { shown = messages })
    await fails(feed.refresh(true), 'offline')
    fail = false
    await feed.refresh(true)
    assert.equal(shown.length, 2)
  })
})

describe('nada fictício no piloto', () => {
  it('as telas do piloto não importam o serviço, as pessoas nem os encontros da demonstração', () => {
    for (const name of ['PilotApp', 'PilotCity', 'PilotRoom', 'PilotProfile', 'PilotReport', 'PilotStaff', 'PilotConfirm']) {
      const source = read(`src/ui/${name}.tsx`)
      assert.doesNotMatch(source, /services\/demo|data\/events|from '\.\/App'|demoProfile|\.people\b|\.suggestions\b/, name)
      for (const [, names] of source.matchAll(/import \{([^}]*)\} from '\.\.\/data\/demo'/g)) assert.equal(names.trim(), 'demoAvatars', name)
    }
  })

  it('a demonstração não conhece o piloto', () => assert.doesNotMatch(read('src/ui/App.tsx'), /[Pp]ilot|supabase/))
})
