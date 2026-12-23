// OLIMPO-103: two tabs share one localStorage. A tab learns about the other's writes only through
// the 'storage' event, which arrives later as a separate task. A tab that acts in between used to
// write its older state over the newer one, losing what the other tab had just done.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { createDemoServices } from '../src/services/demo'
import { installMemoryStorage } from './memory-storage'

beforeEach(() => { installMemoryStorage() })

const ids = (services: ReturnType<typeof createDemoServices>, roomId: string) => services.messages.listByRoom(roomId).map((message) => message.text)

describe('duas abas agindo antes do aviso de mudança chegar', () => {
  it('mensagens das duas abas ficam gravadas, sem perda nem duplicação', () => {
    const tabA = createDemoServices()
    const tabB = createDemoServices()
    tabA.messages.sendToRoom('athena', 'da aba A')
    tabB.messages.sendToRoom('athena', 'da aba B')
    const reloaded = ids(createDemoServices(), 'athena')
    assert.equal(reloaded.filter((text) => text === 'da aba A').length, 1)
    assert.equal(reloaded.filter((text) => text === 'da aba B').length, 1)
  })

  it('a aba que age depois também passa a mostrar o que a outra fez', () => {
    const tabA = createDemoServices()
    const tabB = createDemoServices()
    tabA.messages.sendToRoom('athena', 'da aba A')
    tabB.messages.sendToRoom('athena', 'da aba B')
    assert.ok(ids(tabB, 'athena').includes('da aba A'))
  })

  it('outras alterações também não se apagam: convite cancelado numa aba e inscrição na outra', () => {
    const tabA = createDemoServices()
    const tabB = createDemoServices()
    const invite = tabA.connections.requestConnection('nina')
    const [event] = tabB.events.listEvents()
    tabB.events.register(event.id, tabB.profile.getCurrent().id)
    const reloaded = createDemoServices()
    assert.ok(reloaded.connections.listConnections().some((connection) => connection.id === invite.id))
    assert.ok(reloaded.events.isRegistered(event.id, reloaded.profile.getCurrent().id))
  })

  it('o aviso que chega depois não desfaz nada nem duplica', () => {
    const tabA = createDemoServices()
    const tabB = createDemoServices()
    tabA.messages.sendToRoom('athena', 'da aba A')
    const afterA = window.localStorage.getItem('olimpo:demo-state')
    tabB.messages.sendToRoom('athena', 'da aba B')
    // The event for A's write reaches B only now, carrying A's older value.
    tabB.demoState.syncExternalChange(afterA)
    tabB.messages.sendToRoom('athena', 'de novo na B')
    const reloaded = ids(createDemoServices(), 'athena')
    for (const text of ['da aba A', 'da aba B', 'de novo na B']) assert.equal(reloaded.filter((item) => item === text).length, 1, text)
  })
})
