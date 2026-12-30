// OLIMPO-114: the staff service against a simulated server that applies the role rules of
// supabase/migrations. The rules themselves are tested on Postgres by supabase/tests/pilot_rules.sql.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { AccountError, type AccountErrorCode } from '../src/services/account-errors'
import type { Role } from '../src/services/contracts'
import { canChangeRole, canSuspend, isStaff } from '../src/services/staff-rules'
import { createSupabaseClient, SESSION_KEY } from '../src/services/supabase-client'
import { createSupabaseCommunity } from '../src/services/supabase-community'
import { createSupabaseStaff } from '../src/services/supabase-staff'

type Row = Record<string, unknown>
const person = (id: string) => ({ id, handle: id, display_name: id.toUpperCase(), avatar_id: 'solar' })
const at = '2026-12-29T10:00:00+00:00'

/** `me` is signed in; the others exist with fixed roles. */
function setup(me: 'ana' | 'mod' | 'admin') {
  const people = new Map<string, { role: Role; status: string }>([['ana', { role: 'participant', status: 'active' }], ['bia', { role: 'participant', status: 'active' }], ['mod', { role: 'moderator', status: 'active' }], ['admin', { role: 'admin', status: 'active' }]])
  const messages = new Map([['m1', { id: 'm1', room_id: 'athena', author: 'bia', body: 'golpe', deleted_at: null as string | null }]])
  const report = (id: string, more: Row = {}) => ({ id, target_type: 'message', target_id: 'm1', reason: 'scam', note: null, created_at: at, status: 'open', reporter: 'ana' as string | null, author: 'bia' as string | null, content: 'golpe', ...more })
  const reports = [report('r1')]
  const log: Row[] = []
  const invites = [{ id: 'i1', role: 'participant', created_at: at, expires_at: at, creator: null as Row | null }]
  const requests: URL[] = []
  const state = { offline: false }
  const role = () => people.get(me)?.status === 'active' ? people.get(me)?.role : undefined
  const staff = () => role() === 'moderator' || role() === 'admin'
  const answer = (url: URL, body: Row): { status: number; body?: unknown } => {
    const refuse = { status: 403, body: { code: '42501', message: 'OLIMPO_NOT_ALLOWED' } }
    const ids = url.searchParams.get('id')?.match(/^in\.\((.*)\)$/)?.[1].split(',') ?? []
    const target = String(body.target)
    const done = (action: string, target_id: unknown, detail = '') => { log.unshift({ id: `l${log.length}`, action, target_id, detail, created_at: at, actor: person(me) }); return { status: 204 } }
    switch (url.pathname.replace('/rest/v1/', '')) {
      // Policy "own reports, or staff"; the copy is only for the staff.
      case 'reports': return { status: 200, body: reports.filter((item) => item.status === 'open' && item.author !== me && (staff() || item.reporter === me)).map(({ reporter, author, content, ...rest }) => ({ ...rest, reporter: reporter && person(reporter), evidence: staff() ? { content, author: author && { ...person(author), membership: people.get(author) } } : null })) }
      case 'messages': return { status: 200, body: role() ? [...messages.values()].filter((item) => ids.includes(item.id)) : [] }
      case 'profiles': return { status: 200, body: ids.filter((id) => people.has(id)).map(person) }
      case 'memberships': return { status: 200, body: [...people].filter(([id]) => staff() || id === me).map(([id, member]) => ({ ...member, person: person(id) })) }
      case 'moderation_log': return { status: 200, body: staff() ? log.filter((item) => !reports.some((row) => row.id === item.target_id && row.author === me)) : [] }
      case 'rpc/close_report': {
        const found = reports.find((item) => item.id === body.report_id && item.status === 'open')
        if (!staff() || !found || found.author === me) return refuse
        if (found.reporter === me && [...people].some(([id, item]) => id !== me && id !== found.author && item.role !== 'participant' && item.status === 'active')) return { status: 403, body: { code: '42501', message: 'OLIMPO_OWN_REPORT' } }
        found.status = String(body.new_status)
        return done('close_report', found.id, found.status)
      }
      case 'rpc/remove_message': {
        const found = messages.get(String(body.message_id))
        if (!found || found.deleted_at || (found.author !== me && !staff())) return refuse
        found.deleted_at = at
        return done('remove_message', found.id, found.body)
      }
      case 'rpc/set_suspended': {
        const found = people.get(target)
        if (!staff() || !found || target === me || (found.role !== 'participant' && role() !== 'admin')) return refuse
        found.status = body.suspended ? 'suspended' : 'active'
        return done(body.suspended ? 'suspend' : 'reactivate', target)
      }
      case 'rpc/set_role': {
        const found = people.get(target)
        if (role() !== 'admin' || !found || target === me) return refuse
        found.role = body.new_role as Role
        return done('set_role', target, found.role)
      }
      case 'rpc/create_invite': return role() === 'admin' ? { status: 200, body: 'AAAA-BBBB-CCCC-DDDD' } : refuse
      case 'invite_codes': return { status: 200, body: role() === 'admin' ? invites : [] }
      case 'rpc/cancel_invite': {
        const index = invites.findIndex((item) => item.id === body.invite_id)
        if (role() !== 'admin' || index < 0) return refuse
        invites.splice(index, 1)
        return { status: 204 }
      }
      default: return { status: 404 }
    }
  }
  const values = new Map([[SESSION_KEY, JSON.stringify({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000, userId: me, email: 'x@example.test' })]])
  const client = createSupabaseClient({ url: 'https://pilot.test', publishableKey: 'sb_publishable_test' }, {
    fetch: (async (input: string, init: RequestInit) => {
      if (state.offline) throw new TypeError('Failed to fetch')
      const url = new URL(input)
      requests.push(url)
      const reply = answer(url, init.body ? JSON.parse(String(init.body)) as Row : {})
      return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status })
    }) as typeof fetch,
    storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } },
    currentUrl: () => 'https://app.test/', replaceUrl: () => undefined, now: () => Date.now(), exclusive: (task) => task(),
  })
  return { staff: createSupabaseStaff(client), community: createSupabaseCommunity(client), people, messages, reports, report, requests, state }
}
const fails = (promise: Promise<unknown>, code: AccountErrorCode) => assert.rejects(promise, (error) => { assert.ok(error instanceof AccountError, String(error)); assert.equal(error.code, code); return true })

const realTimeout = AbortSignal.timeout
beforeEach(() => { AbortSignal.timeout = () => new AbortController().signal })
afterEach(() => { AbortSignal.timeout = realTimeout })

describe('denúncias', () => {
  it('moderador vê a cópia, quem escreveu, quem denunciou e o estado da mensagem', async () => {
    const s = setup('mod')
    const [report] = await s.staff.listOpenReports()
    assert.deepEqual([report.content, report.author?.id, report.author?.role, report.author?.suspended, report.reporter?.id], ['golpe', 'bia', 'participant', false, 'ana'])
    assert.deepEqual(report.message, { state: 'visible', roomId: 'athena' })
    // account_deleted_at is refused by the database, so the columns have to be named.
    const { searchParams } = s.requests[0]
    assert.equal(searchParams.get('status'), 'eq.open')
    assert.doesNotMatch(searchParams.get('select') ?? '', /\*|account_deleted_at/)
  })

  it('remove a mensagem, a denúncia continua aberta e a cópia não muda; depois encerra uma vez só', async () => {
    const s = setup('mod')
    await s.community.removeMessage('m1')
    const [report] = await s.staff.listOpenReports()
    assert.deepEqual([report.content, report.message], ['golpe', { state: 'removed', roomId: 'athena' }])
    await s.staff.closeReport('r1', 'resolved')
    assert.deepEqual(await s.staff.listOpenReports(), [])
    await fails(s.staff.closeReport('r1', 'dismissed'), 'not-allowed')
    assert.deepEqual((await s.staff.listActions()).map((item) => [item.action, item.detail, item.actor?.id, item.person]), [['close_report', 'resolved', 'mod', null], ['remove_message', 'golpe', 'mod', null]])
  })

  it('conta excluída: a cópia fica, sem autor, sem mensagem e sem quem denunciou', async () => {
    const s = setup('mod')
    s.messages.clear()
    s.people.delete('bia')
    s.reports.splice(0, 1, s.report('r1', { author: null }), s.report('r2', { target_type: 'profile', target_id: 'bia', author: null, reporter: null, content: 'Bia\nbio' }))
    const [message, profile] = await s.staff.listOpenReports()
    assert.deepEqual([message.author, message.message, message.content, message.reporter?.id], [null, { state: 'gone' }, 'golpe', 'ana'])
    assert.deepEqual([profile.author, profile.message, profile.reporter], [null, null, null])
    await s.staff.closeReport('r2', 'dismissed')
  })

  it('sem denúncias não faz pedidos a mais', async () => {
    const s = setup('mod')
    s.reports.length = 0
    assert.deepEqual(await s.staff.listOpenReports(), [])
    assert.equal(s.requests.length, 1)
  })
})

describe('denúncia que envolve a própria equipe', () => {
  it('quem é alvo não a recebe, não a encerra e não a vê no registro', async () => {
    const s = setup('mod')
    s.reports.splice(0, 1, s.report('r1', { author: 'mod' }))
    assert.deepEqual(await s.staff.listOpenReports(), [])
    await fails(s.staff.closeReport('r1', 'dismissed'), 'not-allowed')
    assert.deepEqual(await s.staff.listActions(), [])
  })

  it('quem denunciou recebe uma explicação própria, a menos que esteja só', async () => {
    const s = setup('mod')
    s.reports.splice(0, 1, s.report('r1', { reporter: 'mod' }))
    await fails(s.staff.closeReport('r1', 'resolved'), 'own-report')
    s.people.set('admin', { role: 'admin', status: 'suspended' })
    await s.staff.closeReport('r1', 'resolved')
  })
})

describe('participante não tem acesso', () => {
  it('nem à lista, mesmo com uma denúncia própria aberta', async () => {
    const s = setup('ana')
    await fails(s.staff.listOpenReports(), 'not-allowed')
    assert.deepEqual(await s.staff.listActions(), [])
    assert.deepEqual((await s.staff.listMembers()).map((item) => item.id), ['ana'])
  })

  it('nem às ações', async () => {
    const s = setup('ana')
    for (const task of [s.staff.closeReport('r1', 'resolved'), s.staff.setSuspended('bia', true), s.staff.setRole('ana', 'admin'), s.staff.createInvite(7), s.community.removeMessage('m1')]) await fails(task, 'not-allowed')
    assert.equal(s.people.get('bia')?.status, 'active')
    assert.equal(s.people.get('ana')?.role, 'participant')
  })

  it('moderador rebaixado durante o uso deixa de ler', async () => {
    const s = setup('mod')
    s.reports.push(s.report('r2', { reporter: 'mod' }))
    s.people.set('mod', { role: 'participant', status: 'active' })
    await fails(s.staff.listOpenReports(), 'not-allowed')
  })
})

describe('moderador e administrador', () => {
  it('moderador suspende e reativa participante, mas não age sobre administrador nem sobre si', async () => {
    const s = setup('mod')
    await s.staff.setSuspended('bia', true)
    assert.equal((await s.staff.listMembers()).find((item) => item.id === 'bia')?.suspended, true)
    await s.staff.setSuspended('bia', false)
    assert.equal(s.people.get('bia')?.status, 'active')
    for (const task of [s.staff.setSuspended('admin', true), s.staff.setSuspended('mod', true), s.staff.setRole('admin', 'participant'), s.staff.setRole('bia', 'moderator'), s.staff.createInvite(7)]) await fails(task, 'not-allowed')
    assert.deepEqual(s.people.get('admin'), { role: 'admin', status: 'active' })
  })

  it('administrador muda função, suspende moderador e cria convite', async () => {
    const s = setup('admin')
    await s.staff.setRole('bia', 'moderator')
    await s.staff.setSuspended('mod', true)
    assert.equal(await s.staff.createInvite(7), 'AAAA-BBBB-CCCC-DDDD')
    await fails(s.staff.setRole('admin', 'participant'), 'not-allowed')
    assert.deepEqual((await s.staff.listActions()).map((item) => [item.action, item.person?.id, item.detail]), [['suspend', 'mod', ''], ['set_role', 'bia', 'moderator']])
  })

  it('administrador vê e cancela um convite não usado, uma vez só; moderador não', async () => {
    const s = setup('admin')
    assert.deepEqual((await s.staff.listOpenInvites()).map((item) => [item.id, item.role, item.creator]), [['i1', 'participant', null]])
    const { searchParams } = s.requests[0]
    assert.equal(searchParams.get('used_at'), 'is.null')
    assert.match(searchParams.get('expires_at') ?? '', /^gt\.\d{4}-/)
    // The hash is refused by the database, so it is never asked for.
    assert.doesNotMatch(searchParams.get('select') ?? '', /\*|code_hash/)
    await s.staff.cancelInvite('i1')
    assert.deepEqual(await s.staff.listOpenInvites(), [])
    await fails(s.staff.cancelInvite('i1'), 'not-allowed')
    const moderator = setup('mod')
    assert.deepEqual(await moderator.staff.listOpenInvites(), [])
    await fails(moderator.staff.cancelInvite('i1'), 'not-allowed')
  })

  it('a tela só oferece o que o banco aceita', async () => {
    for (const me of ['ana', 'mod', 'admin'] as const) for (const target of ['ana', 'bia', 'mod', 'admin']) {
      const accepted = async (task: (s: ReturnType<typeof setup>) => Promise<void>) => { try { await task(setup(me)); return true } catch { return false } }
      const { people } = setup(me)
      const mine = { id: me, role: people.get(me)!.role }
      const other = { id: target, role: people.get(target)!.role }
      assert.equal(canSuspend(mine, other), await accepted((s) => s.staff.setSuspended(target, true)), `${me} suspende ${target}`)
      assert.equal(canChangeRole(mine, other), await accepted((s) => s.staff.setRole(target, 'moderator')), `${me} muda ${target}`)
    }
    assert.deepEqual((['participant', 'moderator', 'admin'] as const).map(isStaff), [false, true, true])
  })

  it('sem internet nada muda e o motivo aparece', async () => {
    const s = setup('admin')
    s.state.offline = true
    await fails(s.staff.setSuspended('bia', true), 'offline')
    await fails(s.staff.createInvite(7), 'offline')
    assert.equal(s.people.get('bia')?.status, 'active')
  })
})
