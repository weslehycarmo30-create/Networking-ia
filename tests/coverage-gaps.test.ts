// OLIMPO-097: behaviours that no test exercised yet (found with node --experimental-test-coverage).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { createDemoServices } from '../src/services/demo'
import { DEMO_STORAGE_KEY } from '../src/services/demo-storage'
import { installMemoryStorage, type MemoryStorage } from './memory-storage'

let storage: MemoryStorage
beforeEach(() => { storage = installMemoryStorage() })

const stored = () => JSON.parse(storage.getItem(DEMO_STORAGE_KEY) ?? 'null')

// A browser that refuses any access to localStorage (some private modes, blocked site data).
function installBlockedStorage() {
  const blocked = () => { throw new DOMException('blocked', 'SecurityError') }
  const localStorage = { get length() { return blocked() }, key: blocked, getItem: blocked, setItem: blocked, removeItem: blocked, clear: blocked }
  ;(globalThis as { window?: unknown }).window = { localStorage }
}

describe('notificações: marcar uma como lida', () => {
  it('marca só a escolhida, grava, e marcar de novo não muda a data', () => {
    const services = createDemoServices()
    const [first] = services.notifications.list()
    assert.ok(first && !first.readAt, 'a demonstração começa com um aviso não lido')
    const before = services.notifications.unreadCount()
    const read = services.notifications.markAsRead(first.id)
    assert.ok(read.readAt)
    assert.equal(services.notifications.unreadCount(), before - 1)
    assert.ok(stored().notifications.find((item: { id: string }) => item.id === first.id).readAt)
    const again = services.notifications.markAsRead(first.id)
    assert.equal(again.readAt, read.readAt, 'a data de leitura não muda')
    assert.ok(createDemoServices().notifications.list().find((item) => item.id === first.id)?.readAt, 'continua lida ao recarregar')
  })

  it('id desconhecido é recusado sem alterar nada', () => {
    const services = createDemoServices()
    const before = JSON.stringify(services.notifications.list())
    assert.throws(() => services.notifications.markAsRead('nao-existe'), /nao existe/)
    assert.equal(JSON.stringify(services.notifications.list()), before)
  })
})

describe('navegador que bloqueia o armazenamento local', () => {
  it('a demonstração abre com os dados iniciais e avisa que dura só a sessão', () => {
    installBlockedStorage()
    const services = createDemoServices()
    const status = services.demoState.getStatus()
    assert.equal(status.persistent, false)
    assert.match(status.message ?? '', /apenas nesta sessão/)
    const message = services.messages.sendToRoom('athena', 'funciona mesmo sem armazenamento')
    assert.ok(services.messages.listByRoom('athena').some((item) => item.id === message.id))
  })

  it('reiniciar não quebra e mantém o aviso de sessão', () => {
    installBlockedStorage()
    const services = createDemoServices()
    const status = services.demoState.reset()
    assert.equal(status.persistent, false)
    assert.match(status.message ?? '', /apenas nesta sessão/)
    assert.ok(services.connections.listConnections().length > 0, 'os dados iniciais voltam')
  })
})

describe('reações gravadas', () => {
  it('ficam só as válidas e no máximo uma por pessoa', () => {
    createDemoServices()
    const state = stored()
    const [message] = state.messages.athena
    message.reactions = [
      { profileId: 'demo-alex', emoji: '🚫' },
      { profileId: 'lia', emoji: '👍' },
      { profileId: 'demo-alex', emoji: '💡' },
      { profileId: 'demo-alex', emoji: '❤️' },
    ]
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state))
    const loaded = createDemoServices().messages.listByRoom('athena').find((item) => item.id === message.id)
    assert.deepEqual(loaded?.reactions, [{ profileId: 'demo-alex', emoji: '💡' }])
  })
})

describe('consultas a itens inexistentes', () => {
  it('sala e perfil desconhecidos dão undefined; os conhecidos vêm como cópia', () => {
    const services = createDemoServices()
    assert.equal(services.rooms.getRoom('nao-existe'), undefined)
    assert.equal(services.profile.getProfile('nao-existe'), undefined)
    const room = services.rooms.getRoom('athena')
    assert.ok(room)
    room.position[0] = 999
    room.name = 'alterado'
    assert.notEqual(services.rooms.getRoom('athena')?.position[0], 999)
    assert.notEqual(services.rooms.getRoom('athena')?.name, 'alterado')
    const profile = services.profile.getProfile('lia')
    assert.ok(profile)
    profile.displayName = 'alterado'
    assert.notEqual(services.profile.getProfile('lia')?.displayName, 'alterado')
  })
})

describe('avisos gravados de tipo desconhecido', () => {
  it('invalidam o estado, que volta ao início com cópia de segurança', () => {
    createDemoServices()
    const state = stored()
    state.notifications.push({ id: 'estranho', kind: 'tipo-novo', createdAt: '2026-12-01T10:00:00.000Z' })
    const raw = JSON.stringify(state)
    storage.setItem(DEMO_STORAGE_KEY, raw)
    const services = createDemoServices()
    assert.ok(!services.notifications.list().some((item) => item.id === 'estranho'))
    assert.equal(services.demoState.getBackup(), raw)
  })
})
