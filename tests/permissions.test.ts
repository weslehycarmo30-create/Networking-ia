// OLIMPO-103: what the current person may not do to other people's data in the demo adapter.
// There is no server yet; these rules live in the adapter and must hold before one exists.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { createDemoServices } from '../src/services/demo'
import { DEMO_STORAGE_KEY } from '../src/services/demo-storage'
import { installMemoryStorage, type MemoryStorage } from './memory-storage'

let storage: MemoryStorage
beforeEach(() => { storage = installMemoryStorage() })

function setup() {
  const services = createDemoServices()
  const me = services.profile.getCurrent().id
  const othersMessage = services.messages.listByRoom('athena').find((message) => message.authorId !== me)
  assert.ok(othersMessage, 'a sala começa com mensagens de outras pessoas')
  return { services, me, othersMessage }
}

describe('permissões: mensagens de outras pessoas', () => {
  it('não dá para editar nem remover, e nada muda no que está gravado', () => {
    const { services, othersMessage } = setup()
    const before = storage.getItem(DEMO_STORAGE_KEY)
    assert.throws(() => services.messages.editInRoom('athena', othersMessage.id, 'alterado'), /Somente o perfil atual/)
    assert.throws(() => services.messages.removeFromRoom('athena', othersMessage.id), /Somente o perfil atual/)
    assert.equal(storage.getItem(DEMO_STORAGE_KEY), before)
    assert.equal(services.messages.listByRoom('athena').find((message) => message.id === othersMessage.id)?.text, othersMessage.text)
  })

  it('não dá para alterar uma mensagem pela sala errada', () => {
    const { services } = setup()
    const own = services.messages.sendToRoom('athena', 'minha mensagem')
    assert.throws(() => services.messages.editInRoom('hermes', own.id, 'outra sala'), /não existe nesta sala/)
    assert.throws(() => services.messages.removeFromRoom('hermes', own.id), /não existe nesta sala/)
  })

  it('a reação gravada é sempre da pessoa atual, sem tocar nas dos outros', () => {
    const { services, me, othersMessage } = setup()
    const reacted = services.messages.toggleReaction(othersMessage.id, '👍')
    assert.deepEqual(reacted.reactions, [{ profileId: me, emoji: '👍' }])
  })
})

describe('permissões: convites de conexão', () => {
  it('não dá para cancelar o convite que outra pessoa enviou', () => {
    const { services, me } = setup()
    const incoming = services.connections.listConnections().find((connection) => connection.toProfileId === me && connection.status === 'pending')
    assert.ok(incoming)
    assert.throws(() => services.connections.cancelInvite(incoming.id, me), /Somente quem enviou/)
    assert.throws(() => services.connections.cancelInvite(incoming.id, incoming.fromProfileId === 'lia' ? 'caio' : 'lia'), /Somente quem enviou/)
  })

  it('não dá para responder ao próprio convite nem ao convite de outro destinatário', () => {
    const { services, me } = setup()
    const outgoing = services.connections.requestConnection('nina')
    assert.throws(() => services.connections.respondToInvite(outgoing.id, me, 'accepted'), /Somente o destinatário/)
    assert.throws(() => services.connections.respondToInvite(outgoing.id, 'caio', 'accepted'), /Somente o destinatário/)
    assert.equal(services.connections.listConnections().find((connection) => connection.id === outgoing.id)?.status, 'pending')
  })

  it('convite desfeito não pode ser aceito depois', () => {
    const { services, me } = setup()
    const outgoing = services.connections.requestConnection('nina')
    services.connections.cancelInvite(outgoing.id, me)
    assert.throws(() => services.connections.respondToInvite(outgoing.id, 'nina', 'accepted'), /não está mais pendente/)
  })

  it('convite recusado não pode ser cancelado nem respondido de novo', () => {
    const { services, me } = setup()
    const incoming = services.connections.listConnections().find((connection) => connection.toProfileId === me && connection.status === 'pending')
    assert.ok(incoming)
    services.connections.respondToInvite(incoming.id, me, 'declined')
    assert.throws(() => services.connections.respondToInvite(incoming.id, me, 'accepted'), /não está mais pendente/)
    assert.throws(() => services.connections.cancelInvite(incoming.id, incoming.fromProfileId), /Somente convites pendentes/)
  })
})

describe('permissões: perfis e encontros', () => {
  it('não dá para inscrever nem desinscrever outra pessoa', () => {
    const { services, me } = setup()
    const [event] = services.events.listEvents()
    assert.throws(() => services.events.register(event.id, 'lia'), /Somente o participante atual/)
    services.events.register(event.id, me)
    assert.throws(() => services.events.cancelRegistration(event.id, 'lia'), /Somente o participante atual/)
    assert.ok(services.events.isRegistered(event.id, me))
  })

  it('não dá para sinalizar o próprio perfil nem um perfil inexistente', () => {
    const { services, me } = setup()
    assert.throws(() => services.reports.submit({ targetType: 'profile', targetId: me, reason: 'spam' }), /não pode ser sinalizado/)
    assert.throws(() => services.reports.submit({ targetType: 'profile', targetId: 'nao-existe', reason: 'spam' }), /não pode ser sinalizado/)
  })

  it('o progresso de outra pessoa não é exposto pelo serviço da pessoa atual', () => {
    const { services } = setup()
    assert.equal(services.gamification.getProgress('lia'), undefined)
  })

  it('cópias devolvidas não alteram o perfil guardado', () => {
    const { services } = setup()
    const current = services.profile.getCurrent()
    current.displayName = 'outra pessoa'
    assert.notEqual(services.profile.getCurrent().displayName, 'outra pessoa')
  })
})
