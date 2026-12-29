// OLIMPO-106 (part 2): demo data, service errors and what stays stored in Portuguese.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { catalogs, DEFAULT_LOCALE, locales, setLocaleForTests, translateKnown } from '../src/i18n/index'
import { createDemoServices } from '../src/services/demo'
import { DEMO_STORAGE_KEY } from '../src/services/demo-storage'
import { installMemoryStorage } from './memory-storage'

let storage: ReturnType<typeof installMemoryStorage>
beforeEach(() => { storage = installMemoryStorage() })
afterEach(() => setLocaleForTests(DEFAULT_LOCALE))
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('dados da demonstração em três idiomas', () => {
  it('as mensagens iniciais das salas têm tradução nos três catálogos', () => {
    const services = createDemoServices()
    const seeds = services.rooms.listRooms().flatMap((room) => services.messages.listByRoom(room.id)).filter((message) => message.id.includes('-seed-'))
    assert.equal(seeds.length, 18)
    for (const message of seeds) for (const locale of locales) assert.ok(message.text in catalogs[locale], `${locale}: ${message.text}`)
    setLocaleForTests('en')
    assert.notEqual(translateKnown(seeds[0].text), seeds[0].text)
  })

  it('as mensagens iniciais continuam gravadas em português', () => {
    createDemoServices().messages.sendToRoom('athena', 'nova')
    const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY) ?? '{}')
    assert.equal(stored.messages.athena[0].text, 'Oi, pessoal! Cheguei agora. O que estão criando por aqui?')
    const source = read('src/data/demo.ts')
    const block = source.slice(source.indexOf('const seedTexts'), source.indexOf('export const messageSeeds'))
    assert.ok(block.length > 100)
    assert.doesNotMatch(block, /\bt\(/)
  })

  it('o texto gravado de mensagem removida não depende do idioma', () => {
    assert.match(read('src/services/demo-storage.ts'), /removedMessageText = 'Esta mensagem foi removida pelo autor\.'/)
    assert.doesNotMatch(read('src/services/demo.ts'), /t\('Esta mensagem foi removida pelo autor\.'\)/)
  })

  it('os erros dos serviços saem no idioma escolhido', () => {
    const services = createDemoServices()
    setLocaleForTests('en')
    assert.throws(() => services.safety.block('ninguem'), /This profile cannot be blocked\./)
    setLocaleForTests('es')
    assert.throws(() => services.messages.sendToRoom('athena', '   '), /El mensaje no puede estar vacío\./)
    setLocaleForTests('pt-BR')
    assert.throws(() => services.safety.block('ninguem'), /Este perfil não pode ser bloqueado\./)
  })
})
