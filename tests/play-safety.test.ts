// OLIMPO-105: what Google Play requires from apps where people talk to each other, done without a
// server: blocking people, accepting rules before the first conversation and an in-app feedback
// channel that says plainly nobody receives it yet. Plus the privacy and child safety drafts.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, it } from 'node:test'
import { COMMUNITY_RULES_VERSION, communityRules } from '../src/data/community-rules'
import { createDemoServices } from '../src/services/demo'
import { DEMO_STORAGE_KEY, validateDemoImportDocument, validatePersistedDemoState } from '../src/services/demo-storage'
import { installMemoryStorage } from './memory-storage'

let storage: ReturnType<typeof installMemoryStorage>
beforeEach(() => { storage = installMemoryStorage() })

const authors = (services: ReturnType<typeof createDemoServices>, roomId: string) => new Set(services.messages.listByRoom(roomId).map((message) => message.authorId))
const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

describe('bloquear e desbloquear', () => {
  it('quem está bloqueado some das mensagens e da lista de pessoas da sala, e volta ao desbloquear', () => {
    const services = createDemoServices()
    const room = services.rooms.listRooms().find((candidate) => authors(services, candidate.id).has('lia'))
    assert.ok(room, 'a seeded room has a message by lia')
    services.safety.block('lia')
    assert.equal(authors(services, room.id).has('lia'), false)
    assert.equal(services.participants.listByRoom(room.id).some((person) => person.profileId === 'lia'), false)
    assert.deepEqual(services.safety.listBlocked(), ['lia'])
    services.safety.unblock('lia')
    assert.equal(authors(services, room.id).has('lia'), true)
    assert.deepEqual(services.safety.listBlocked(), [])
  })

  it('o bloqueio fica guardado no aparelho e sobrevive a recarregar', () => {
    createDemoServices().safety.block('nina')
    const reloaded = createDemoServices()
    assert.equal(reloaded.safety.isBlocked('nina'), true)
  })

  it('não bloqueia o próprio perfil nem perfis que não existem, e bloquear duas vezes não duplica', () => {
    const services = createDemoServices()
    assert.throws(() => services.safety.block(services.profile.getCurrent().id))
    assert.throws(() => services.safety.block('ninguem'))
    services.safety.block('caio')
    services.safety.block('caio')
    assert.deepEqual(services.safety.listBlocked(), ['caio'])
  })

  it('o bloqueio feito numa aba não se perde quando a outra aba age', () => {
    const tabA = createDemoServices()
    const tabB = createDemoServices()
    tabA.safety.block('lia')
    tabB.messages.sendToRoom('athena', 'da aba B')
    assert.equal(createDemoServices().safety.isBlocked('lia'), true)
  })

  it('reiniciar a demonstração desfaz bloqueios, regras aceitas e feedback', () => {
    const services = createDemoServices()
    services.safety.block('lia')
    services.safety.acceptRules()
    services.safety.sendFeedback('problem', 'algo estranho')
    services.demoState.reset()
    assert.deepEqual(services.safety.listBlocked(), [])
    assert.equal(services.safety.hasAcceptedRules(), false)
    assert.deepEqual(services.safety.listFeedback(), [])
  })
})

describe('regras de uso', () => {
  it('começam não aceitas e ficam aceitas depois de recarregar', () => {
    const services = createDemoServices()
    assert.equal(services.safety.hasAcceptedRules(), false)
    services.safety.acceptRules()
    assert.equal(createDemoServices().safety.hasAcceptedRules(), true)
  })

  it('uma versão nova das regras pede aceite de novo', () => {
    createDemoServices().safety.acceptRules()
    const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY) ?? '{}')
    stored.rulesAcceptance.version = COMMUNITY_RULES_VERSION - 1
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(stored))
    assert.equal(createDemoServices().safety.hasAcceptedRules(), false)
  })

  it('proíbem assédio, conteúdo que coloque crianças em risco e golpes, e explicam denunciar e bloquear', () => {
    const text = communityRules.join(' ')
    for (const word of ['Assédio', 'crianças', 'golpes', 'Sinalizar', 'Bloquear']) assert.match(text, new RegExp(word, 'i'))
  })

  it('a sala só mostra o campo de mensagem depois do aceite', () => {
    const app = read('src/ui/App.tsx')
    assert.match(app, /services\.safety\.hasAcceptedRules\(\) \? <><ConversationSuggestions[\s\S]*?<form className="chat-compose"[\s\S]*?<\/form><\/> : <CommunityRules headingId="room-rules-title" onAccept=\{acceptCommunityRules\} \/>/)
  })
})

describe('feedback e denúncia no app', () => {
  it('guarda a mensagem no aparelho, recusa texto vazio e longo demais', () => {
    const services = createDemoServices()
    assert.throws(() => services.safety.sendFeedback('safety', '   '))
    assert.throws(() => services.safety.sendFeedback('safety', 'x'.repeat(1001)))
    const entry = services.safety.sendFeedback('safety', '  perfil suspeito  ')
    assert.equal(entry.text, 'perfil suspeito')
    assert.deepEqual(createDemoServices().safety.listFeedback().map((item) => item.text), ['perfil suspeito'])
  })

  it('a tela diz com clareza que ninguém recebe a mensagem hoje', () => {
    const screen = read('src/ui/SafetyCenter.tsx')
    assert.match(screen, /Hoje a mensagem fica só neste aparelho e ninguém a recebe\./)
    assert.match(screen, /Guardar neste aparelho/)
    assert.doesNotMatch(screen, />Enviar</)
  })
})

describe('dados guardados (versão 11)', () => {
  it('exportar e importar mantém bloqueios, aceite e feedback', () => {
    const services = createDemoServices()
    services.safety.block('lia')
    services.safety.acceptRules()
    services.safety.sendFeedback('suggestion', 'mais salas')
    const { state } = validateDemoImportDocument(JSON.parse(JSON.stringify(services.demoState.exportData())))
    assert.deepEqual(state.blockedProfileIds, ['lia'])
    assert.equal(state.rulesAcceptance?.version, COMMUNITY_RULES_VERSION)
    assert.deepEqual(state.feedback.map((item) => item.text), ['mais salas'])
  })

  it('descarta entradas inválidas sem perder o resto', () => {
    const services = createDemoServices()
    services.safety.block('lia')
    const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY) ?? '{}')
    stored.blockedProfileIds = ['lia', 'lia', 'ninguem', 42, stored.avatarId && 'demo-explorer']
    stored.rulesAcceptance = { version: 'um', acceptedAt: 'ontem' }
    stored.feedback = [{ id: 'f1', kind: 'safety', text: 'ok', createdAt: '2026-12-26T10:00:00.000Z' }, { id: 'f2', kind: 'spam', text: 'x', createdAt: '2026-12-26T10:00:00.000Z' }, { id: 'f3', kind: 'problem', text: '', createdAt: '2026-12-26T10:00:00.000Z' }]
    const state = validatePersistedDemoState(stored)
    assert.ok(state)
    assert.deepEqual(state.blockedProfileIds, ['lia'])
    assert.equal(state.rulesAcceptance, undefined)
    assert.deepEqual(state.feedback.map((item) => item.id), ['f1'])
  })

  it('dados da versão 10 abrem sem bloqueios, sem aceite e sem feedback', () => {
    createDemoServices().messages.sendToRoom('athena', 'antiga')
    const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY) ?? '{}')
    delete stored.blockedProfileIds; delete stored.rulesAcceptance; delete stored.feedback
    stored.version = 10
    const state = validatePersistedDemoState(stored)
    assert.ok(state)
    assert.deepEqual([state.blockedProfileIds, state.rulesAcceptance, state.feedback], [[], undefined, []])
    assert.ok(state.messages.athena.some((message) => message.text === 'antiga'))
  })
})

describe('rascunhos de política de privacidade e de segurança infantil', () => {
  const drafts = ['docs/legal/POLITICA-DE-PRIVACIDADE.md', 'docs/legal/SEGURANCA-INFANTIL.md']

  it('estão marcados como rascunho e apontam para o único arquivo de contato', () => {
    for (const path of drafts) {
      const text = read(path)
      assert.match(text.split('\n')[0], /RASCUNHO/, path)
      assert.match(text, /\(CONTATO\.md\)/, path)
    }
    assert.match(read('docs/legal/CONTATO.md'), /RASCUNHO/)
  })

  it('não inventam e-mail, telefone nem empresa', () => {
    for (const path of [...drafts, 'docs/legal/CONTATO.md']) {
      const text = read(path)
      assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[\w.]+/, `${path} has an e-mail address`)
      assert.doesNotMatch(text, /\(\d{2}\)\s?\d{4,5}-?\d{4}|\+55/, `${path} has a phone number`)
      assert.doesNotMatch(text, /\bLtda\b|\bS\.A\.|\bME\b|\bEIRELI\b/, `${path} names a company`)
    }
    assert.ok((read('docs/legal/CONTATO.md').match(/A DEFINIR pelo proprietário/g) ?? []).length >= 3)
  })
})
