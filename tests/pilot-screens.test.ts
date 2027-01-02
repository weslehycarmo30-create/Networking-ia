// OLIMPO-117: the pilot's screens, from the e-mail to the staff, against a server that refuses, ends the
// session or loses an answer. What is written here is what a person reads and does.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { browser, show } from './mini-dom'

const { default: PilotApp } = await import('../src/ui/PilotApp')
const SESSION = 'olimpo:pilot-session'
const at = '2026-12-30T10:00:00+00:00'
type Row = Record<string, unknown> & { id: string }
type Reply = { status: number; body?: unknown }
type Person = 'ana' | 'bia' | 'caio'

const person = (id: string) => ({ id, handle: id, display_name: id.toUpperCase(), avatar_id: 'solar', bio: `Bio de ${id}`, interests: [], territory_affinities: [] })
const refused = (message = 'OLIMPO_NOT_ALLOWED'): Reply => ({ status: 403, body: { code: '42501', message } })
const message = (id: string, author: string) => ({ id, room_id: 'athena', body: `texto de ${author}`, reply_to: null, created_at: at, edited_at: null, deleted_at: null as string | null, updated_at: at, author: person(author), message_reactions: [] })

/** `intercept` answers instead of the server, or throws to lose the answer after the server did it. */
function server() {
  const state = {
    role: { ana: 'admin', bia: 'participant', caio: 'moderator' } as Record<string, string>,
    status: { ana: 'active', bia: 'active', caio: 'active' } as Record<string, string>,
    members: true, messages: [message('m1', 'bia'), message('m2', 'ana')], reports: [] as Row[], invites: [] as Row[], calls: [] as string[],
    ended: false, intercept: (_path: string, _act: () => Reply): Reply | Promise<Reply> | undefined => undefined,
  }
  const answer = (path: string, method: string, query: URLSearchParams, body: Record<string, string>, me: string): Reply => {
    const active = state.members && state.status[me] === 'active'
    const ok = (data?: unknown): Reply => ({ status: 200, body: data })
    switch (path) {
      case '/auth/v1/verify': { state.ended = false; return ok({ access_token: `${body.token}-token`, refresh_token: 'r', expires_in: 3600, user: { id: body.token, email: `${body.token}@example.test` } }) }
      case '/auth/v1/token': return { status: 400, body: { error_code: 'refresh_token_not_found' } }
      case '/auth/v1/logout': return { status: 204 }
      case '/rest/v1/memberships': return ok(!query.get('user_id') ? Object.keys(state.role).map((id) => ({ role: state.role[id], status: state.status[id], person: person(id) })) : state.members ? [{ role: state.role[me], status: state.status[me] }] : [])
      case '/rest/v1/profiles': return method === 'PATCH' ? ok([{ ...person(me), ...body }]) : ok(active ? [person(query.get('id')!.slice(3))] : [])
      case '/rest/v1/messages': return ok(!active ? [] : state.messages.filter((item) => !query.get('id') || query.get('id') === `eq.${item.id}`).toReversed())
      case '/rest/v1/blocks': case '/rest/v1/moderation_log': return ok([])
      case '/rest/v1/reports': return ok(query.get('reporter_id') ? [] : state.reports)
      case '/rest/v1/invite_codes': return ok(state.invites)
      case '/rest/v1/rpc/create_invite': state.invites.unshift({ id: `i${state.invites.length + 1}`, role: 'participant', created_at: at, expires_at: '2027-01-30T10:00:00+00:00', creator: person(me) }); return ok('AAAA-BBBB-CCCC-DDDD')
      case '/rest/v1/rpc/submit_report': return ok('r1')
      case '/rest/v1/rpc/edit_message': { const found = state.messages.find((item) => item.id === body.message_id); return found && !found.deleted_at ? ok() : refused() }
      default: return { status: 404 }
    }
  }
  browser.fetch = (async (input: string, init: RequestInit) => {
    const url = new URL(input)
    const me = (new Headers(init.headers).get('authorization') ?? '').replace('Bearer ', '').split('-')[0]
    state.calls.push(url.pathname)
    const act = () => answer(url.pathname, init.method ?? 'GET', url.searchParams, init.body ? JSON.parse(String(init.body)) : {}, me)
    const reply = state.ended && url.pathname.startsWith('/rest') ? { status: 401, body: {} } : await state.intercept(url.pathname, act) ?? act()
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status })
  }) as typeof fetch
  return state
}

let s: ReturnType<typeof server>
let app: Awaited<ReturnType<typeof show>>
const open = async () => { app = await show(PilotApp, { server: { url: 'https://pilot.test', publishableKey: 'sb_publishable_test' } }) }
const signedIn = (who: Person) => browser.localStorage.setItem(SESSION, JSON.stringify({ accessToken: `${who}-token`, refreshToken: 'r', expiresAt: Date.now() + 3600_000, userId: who, email: `${who}@example.test` }))
const enterAs = async (who: Person) => { signedIn(who); await open() }
/** The simulated server takes the person's name as the code of the e-mail. */
const signInAgain = async (who: Person) => { await app.type('pilot-email', `${who}@example.test`); await app.click('Já tenho um código'); await app.type('pilot-code', who); await app.click('Entrar com o código') }
const room = async () => { await app.settle(20); if (!app.button('Voltar à Praça Central')) await app.click('ferramentas para o futuro.') }
const everywhere = () => JSON.stringify([...browser.localStorage.values, ...browser.sessionStorage.values])

const realTimeout = AbortSignal.timeout
beforeEach(() => { AbortSignal.timeout = () => new AbortController().signal; browser.localStorage.values.clear(); browser.sessionStorage.values.clear(); browser.location.replaced = []; s = server() })
afterEach(async () => { await app.close(); AbortSignal.timeout = realTimeout })

describe('o servidor mostra vazio, a tela não', () => {
  it('pessoa suspensa que abre uma sala, ou o próprio perfil, vê que foi suspensa', async () => {
    for (const enter of [room, () => app.click('Perfil')]) {
      await enterAs('bia')
      await app.shows('Praça Central')
      s.status.bia = 'suspended'
      await enter()
      await app.shows('Conta suspensa')
      await app.close()
      s.status.bia = 'active'
    }
    await open()
  })

  it('a equipe não lê "Nenhuma denúncia" quando a leitura falha', async () => {
    await enterAs('ana')
    await app.click('Equipe')
    await app.shows('Nenhuma denúncia aberta.')
    await app.click('Membros')
    s.intercept = (path) => path.endsWith('/reports') ? { status: 503 } : undefined
    await app.click('Denúncias')
    await app.shows('O servidor não está respondendo')
    assert.doesNotMatch(app.text(), /Nenhuma denúncia/)
  })
})

describe('denúncia a caminho', () => {
  it('não pode ser cancelada, nem pelo botão de voltar do Android', async () => {
    await enterAs('ana')
    await room()
    await app.click('Denunciar')
    await app.type('pilot-report-reason', 'spam')
    let finish = () => {}
    s.intercept = (path, act) => path.endsWith('submit_report') ? new Promise((done) => { finish = () => done(act()) }) : undefined
    await app.click('Enviar denúncia')
    assert.equal(app.button('Cancelar')?.disabled, true)
    const back = (browser as unknown as { olimpoBack(): boolean }).olimpoBack
    assert.equal(back(), true)
    await app.settle()
    assert.ok(app.field('pilot-report-note'), 'a janela continua aberta')
    finish()
    await app.shows('Denúncia registrada')
    assert.equal(app.field('pilot-report-note'), undefined)
  })
})

describe('a sessão termina com um texto na tela', () => {
  const cases = {
    perfil: { open: async () => { await app.click('Perfil'); await app.settle(); if (!app.field('edit-bio')) await app.click('Editar perfil') }, field: 'edit-bio', send: 'Salvar perfil' },
    mensagem: { open: async () => { await room(); await app.shows('texto de bia'); if (!app.field('edit-m2')) await app.click('Editar') }, field: 'edit-m2', send: 'Salvar edição' },
    denúncia: { open: async () => { await room(); await app.click('Denunciar') }, field: 'pilot-report-note', send: 'Enviar denúncia' },
  }
  for (const [name, { open: openForm, field, send }] of Object.entries(cases)) {
    const write = async () => { await openForm(); await app.type(field, 'não quero perder isto'); if (name === 'denúncia') await app.type('pilot-report-reason', 'spam') }

    it(`${name}: volta para a mesma pessoa, e some depois de enviar`, async () => {
      await enterAs('ana')
      await write()
      s.ended = true
      await app.click(send)
      await app.shows('Sua sessão terminou')
      await signInAgain('ana')
      await openForm()
      assert.equal(app.field(field)?.value, 'não quero perder isto')
      await app.shows('Recuperamos o que você ainda não tinha')
      await app.click('Cancelar')
      await openForm()
      assert.doesNotMatch(app.text(), /Recuperamos/)
      await write()
      await app.click(send)
      await app.settle(20)
      assert.equal(app.field(field), undefined)
      assert.doesNotMatch(everywhere(), /não quero perder/)
    })

    it(`${name}: não aparece para outra pessoa, e cancelar ou sair da conta apaga`, async () => {
      await enterAs('ana')
      await write()
      s.ended = true
      await app.click(send)
      await app.shows('Sua sessão terminou')
      s.messages.unshift(message('m3', 'caio'))
      await signInAgain('caio')
      if (name === 'mensagem') { await room(); await app.shows('texto de ana') } else await openForm()
      assert.doesNotMatch(app.box.all().map((node) => 'value' in node ? node.value : '').join() + app.text(), /não quero perder|Recuperamos/)
      await app.close()
      await enterAs('ana')
      await write()
      await app.click('Cancelar')
      assert.doesNotMatch(everywhere(), /não quero perder/)
      await write()
      assert.doesNotMatch(app.text(), /Recuperamos/)
      if (name === 'denúncia') return
      await app.click('Perfil')
      await app.click('Sair da conta')
      await app.shows('Entrar no piloto')
      assert.doesNotMatch(everywhere(), /não quero perder/)
    })
  }
})

describe('trocar o idioma no convite', () => {
  const language = () => app.box.all().find((node) => node.nodeName === 'SELECT')!
  const fill = async () => {
    await app.shows('Use seu convite')
    await app.type('pilot-invite', 'AAAA-BBBB-CCCC-DDDD')
    await app.type('pilot-name', 'Ana Lima')
    await app.type('pilot-handle', 'ana.lima')
    Object.assign(language(), { value: 'en' })
    await app.fire(language(), 'noop')
    const event = new (globalThis.Event as typeof Event)('change', { bubbles: true })
    language().dispatchEvent(event as never)
    await app.settle()
    assert.equal(browser.location.replaced.length, 1)
  }
  beforeEach(() => { s.members = false })

  it('o formulário volta, e o código não fica guardado', async () => {
    await enterAs('ana')
    await fill()
    assert.doesNotMatch(JSON.stringify([...browser.localStorage.values]), /AAAA/)
    await app.close()
    await open()
    await app.shows('Use seu convite')
    assert.deepEqual(['pilot-invite', 'pilot-name', 'pilot-handle'].map((id) => app.field(id)?.value), ['AAAA-BBBB-CCCC-DDDD', 'Ana Lima', 'ana.lima'])
    assert.doesNotMatch(everywhere(), /AAAA|Ana Lima/)
  })

  it('não aparece para outra pessoa', async () => {
    await enterAs('ana')
    await fill()
    await app.close()
    await enterAs('bia')
    await app.shows('Use seu convite')
    assert.equal(app.field('pilot-invite')?.value, '')
    assert.doesNotMatch(everywhere(), /AAAA/)
  })
})

describe('convite criado com a resposta perdida', () => {
  const create = async () => { await enterAs('ana'); await app.click('Equipe'); await app.click('Convite'); await app.shows('Nenhum convite esperando uso.'); await app.click('Criar convite') }
  const created = () => s.calls.filter((path) => path.endsWith('create_invite')).length

  it('avisa, mostra o convite na lista e não cria outro', async () => {
    s.intercept = (path, act) => { if (!path.endsWith('create_invite')) return undefined; act(); throw new TypeError('Failed to fetch') }
    await create()
    await app.shows('O convite foi criado, mas o código se perdeu')
    await app.shows('Criado em')
    assert.equal(created(), 1)
    assert.equal(s.invites.length, 1)
  })

  it('se nada foi criado, diz só que faltou conexão; se não dá para saber, diz isso', async () => {
    s.intercept = (path) => { if (path.endsWith('create_invite')) throw new TypeError('Failed to fetch'); return undefined }
    await create()
    await app.shows('Sem conexão com o servidor.')
    assert.doesNotMatch(app.text(), /se perdeu/)
    s.intercept = (path) => { if (/invite/.test(path)) throw new TypeError('Failed to fetch'); return undefined }
    await app.click('Criar convite')
    await app.shows('Não deu para saber se o convite foi criado.')
    assert.equal(created(), 2)
  })
})

describe('editar uma mensagem já removida', () => {
  const remove = () => { Object.assign(s.messages[1], { deleted_at: at, updated_at: '2026-12-30T11:00:00+00:00', body: '' }) }
  const edit = async () => { await enterAs('ana'); await room(); await app.click('Editar'); await app.type('edit-m2', 'texto novo') }

  it('ao salvar, explica o que houve', async () => {
    await edit()
    remove()
    await app.click('Salvar edição')
    await app.shows('Esta mensagem foi removida da sala, e por isso a edição não foi salva.')
    assert.doesNotMatch(app.text(), /não tem permissão/)
    assert.equal(app.field('edit-m2'), undefined)
    assert.doesNotMatch(everywhere(), /texto novo/)
  })

  it('enquanto a pessoa ainda escreve, também', async () => {
    await edit()
    remove()
    await app.fire(browser, 'online')
    await app.shows('Esta mensagem foi removida da sala, e por isso a edição não foi salva.')
    assert.equal(app.field('edit-m2'), undefined)
  })

  it('sem permissão por outro motivo continua sendo sem permissão', async () => {
    await edit()
    s.intercept = (path) => path.endsWith('edit_message') ? refused() : undefined
    await app.click('Salvar edição')
    await app.shows('Sua conta não tem permissão para isso.')
    assert.equal(app.field('edit-m2')?.value, 'texto novo')
  })
})

// OLIMPO-118: phones say "online" some seconds before the network works. Waits run 100 times faster here.
describe('a internet cai e volta', () => {
  let down = false
  let waits: number[] = []
  const realWait = browser.setTimeout
  beforeEach(() => {
    down = false
    waits = []
    browser.setTimeout = ((run: () => void, ms = 0) => { waits.push(ms); return realWait(run, ms / 100) }) as typeof realWait
    s.intercept = () => { if (down) throw new TypeError('Failed to fetch'); return undefined }
  })
  afterEach(() => { browser.setTimeout = realWait; browser.document.hidden = false })
  const writes = () => s.calls.filter((path) => /rpc|otp|verify/.test(path))

  const screens: Record<string, { who: Person; go: () => Promise<void>; then: string; never: RegExp }> = {
    'sala': { who: 'bia', go: room, then: 'texto de ana', never: /Ainda não há mensagens/ },
    'perfil': { who: 'bia', go: () => app.click('Perfil'), then: 'Bio de bia', never: /não existe mais/ },
    'denúncias': { who: 'ana', go: () => app.click('Equipe'), then: 'Nenhuma denúncia aberta.', never: /Nenhuma denúncia/ },
    'membros': { who: 'ana', go: async () => { await app.click('Equipe'); await app.click('Membros') }, then: 'Pessoas na lista', never: /Pessoas na lista/ },
    'registro': { who: 'ana', go: async () => { await app.click('Equipe'); await app.click('Registro') }, then: 'Nenhuma ação registrada.', never: /Nenhuma ação/ },
    'convites': { who: 'ana', go: async () => { await app.click('Equipe'); await app.click('Convite') }, then: 'Nenhum convite esperando uso.', never: /Nenhum convite/ },
  }
  for (const [name, { who, go, then, never }] of Object.entries(screens)) it(`${name}: abre sem rede, diz que falhou e volta sozinha`, async () => {
    await enterAs(who)
    await app.shows('Praça Central')
    down = true
    await go()
    await app.shows('Sem conexão com o servidor.')
    assert.doesNotMatch(app.text(), never)
    assert.ok(app.button('Tentar de novo'))
    // "online" comes, and the network still fails for a while.
    await app.fire(browser, 'online')
    await app.settle(50)
    await app.shows('Sem conexão com o servidor.')
    down = false
    await app.shows(then)
    assert.doesNotMatch(app.text(), /Sem conexão/)
    assert.deepEqual(writes(), [])
  })

  it('abrir o app sem rede: nem entrada, nem convite, e volta sozinho', async () => {
    down = true
    await enterAs('bia')
    await app.shows('Sem conexão com o servidor.')
    assert.doesNotMatch(app.text(), /Entrar no piloto|Use seu convite|suspensa/)
    await app.fire(browser, 'online')
    await app.settle(50)
    down = false
    await app.shows('Praça Central')
  })

  it('a conta responde e as listas da pessoa não: volta sozinho', async () => {
    s.intercept = (path) => { if (down || /blocks/.test(path) && s.calls.filter((item) => item === path).length < 4) throw new TypeError('Failed to fetch'); return undefined }
    await enterAs('bia')
    await app.shows('Sem conexão com o servidor.')
    await app.shows('Praça Central')
  })

  it('sessão vencida sem rede não manda entrar de novo', async () => {
    const token = s.intercept
    s.intercept = (path, act) => token(path, act) ?? (path.endsWith('/token') ? { status: 200, body: { access_token: 'bia-token', refresh_token: 'r2', expires_in: 3600, user: { id: 'bia', email: 'bia@example.test' } } } : undefined)
    signedIn('bia')
    const old = JSON.parse(browser.localStorage.getItem(SESSION)!)
    browser.localStorage.setItem(SESSION, JSON.stringify({ ...old, expiresAt: 1 }))
    down = true
    await open()
    await app.shows('Sem conexão com o servidor.')
    await app.settle(60)
    assert.doesNotMatch(app.text(), /Entrar no piloto|sessão terminou/)
    down = false
    await app.shows('Praça Central')
  })

  it('espera cada vez mais, para com o app escondido e tenta na hora ao voltar ou pelo botão', async () => {
    await enterAs('bia')
    await app.shows('Praça Central')
    down = true
    waits = []
    await app.click('Perfil')
    await app.settle(700)
    assert.deepEqual(waits.slice(0, 5), [2000, 4000, 8000, 16_000, 32_000])
    browser.document.hidden = true
    await app.settle(700)
    const before = s.calls.length
    await app.settle(300)
    assert.equal(s.calls.length, before)
    browser.document.hidden = false
    await app.fire(browser.document, 'visibilitychange')
    assert.ok(s.calls.length > before, 'tenta na hora')
    browser.setTimeout = (() => 0) as unknown as typeof realWait
    await app.click('Tentar de novo')
    await app.settle(20)
    down = false
    await app.click('Tentar de novo')
    await app.shows('Bio de bia')
  })

  it('perder a rede com a tela aberta não tira o que está nela', async () => {
    await enterAs('bia')
    await room()
    await app.shows('texto de ana')
    down = true
    await app.fire(browser, 'online')
    await app.shows('As mensagens abaixo podem estar desatualizadas.')
    await app.shows('texto de ana')
    down = false
    await app.settle(200)
    assert.doesNotMatch(app.text(), /Sem conexão/)
  })

  it('mensagem, denúncia e convite que falharam nunca saem sozinhos', async () => {
    await enterAs('ana')
    await room()
    await app.shows('texto de bia')
    down = true
    await app.type('pilot-message', 'só quando eu mandar')
    await app.click('Enviar')
    await app.shows('Sem conexão com o servidor.')
    await app.click('Denunciar')
    await app.type('pilot-report-reason', 'spam')
    await app.click('Enviar denúncia')
    await app.settle(20)
    await app.click('Cancelar')
    await app.click('Equipe')
    await app.click('Convite')
    await app.click('Criar convite')
    await app.settle(20)
    const sent = [s.calls.filter((path) => path.endsWith('/messages')).length, writes().length]
    down = false
    await app.fire(browser, 'online')
    await app.settle(300)
    assert.equal(writes().length, sent[1])
    assert.equal(s.messages.length, 2)
    assert.equal(s.invites.length, 0)
  })

  it('a pessoa foi suspensa e a conferência da conta falha: nada parece vazio nem apagado', async () => {
    for (const enter of [room, () => app.click('Perfil')]) {
      s.status.bia = 'active'
      down = false
      await enterAs('bia')
      await app.shows('Praça Central')
      s.status.bia = 'suspended'
      const broken = { now: true }
      s.intercept = (path) => { if (broken.now && path.endsWith('/memberships')) throw new TypeError('Failed to fetch'); return undefined }
      await enter()
      await app.shows('Sem conexão com o servidor.')
      assert.doesNotMatch(app.text(), /Ainda não há mensagens|não existe mais/)
      broken.now = false
      await app.shows('Conta suspensa')
      await app.close()
    }
    await open()
  })
})
