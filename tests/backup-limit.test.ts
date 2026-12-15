// OLIMPO-090: safety copies of unreadable data must not pile up in the browser storage.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createDemoServices } from '../src/services/demo'
import { DEMO_BACKUP_PREFIX, DEMO_MAX_BACKUPS, DEMO_STORAGE_KEY } from '../src/services/demo-storage'
import { installMemoryStorage, type MemoryStorage } from './memory-storage'

const backupEntries = (storage: MemoryStorage) => Object.entries(storage.dump())
  .filter(([key]) => key.startsWith(DEMO_BACKUP_PREFIX))
  .sort(([a], [b]) => a.localeCompare(b))

describe('cópias de segurança limitadas', () => {
  it(`guarda só as ${DEMO_MAX_BACKUPS} mais recentes, mesmo criadas no mesmo milissegundo`, () => {
    const storage = installMemoryStorage()
    const raws = ['{a', '{b', '{c', '{d', '{e']
    for (const raw of raws) {
      storage.setItem(DEMO_STORAGE_KEY, raw)
      createDemoServices()
    }
    const kept = backupEntries(storage).map(([, value]) => value)
    assert.deepEqual(kept, raws.slice(-DEMO_MAX_BACKUPS))
    assert.equal(createDemoServices().demoState.getBackup(), '{e')
  })

  it('o mesmo texto não gera uma segunda cópia', () => {
    const storage = installMemoryStorage()
    for (let index = 0; index < 3; index += 1) {
      storage.setItem(DEMO_STORAGE_KEY, '{igual')
      createDemoServices()
    }
    assert.equal(backupEntries(storage).length, 1)
  })

  it('com o armazenamento cheio, cópias antigas dão lugar à nova e o original não se perde', () => {
    const big = (letter: string) => `{${letter.repeat(400)}`
    const storage = installMemoryStorage({
      [`${DEMO_BACKUP_PREFIX}2026-01-01T00:00:00.000Z`]: big('a'),
      [`${DEMO_BACKUP_PREFIX}2026-01-02T00:00:00.000Z`]: big('b'),
      [DEMO_STORAGE_KEY]: big('c'),
    })
    // Room for the state plus about one large copy, as on a nearly full browser.
    storage.quota = 1500
    const services = createDemoServices()
    const kept = backupEntries(storage).map(([, value]) => value)
    assert.ok(kept.includes(big('c')), 'o texto que seria substituído foi copiado')
    assert.ok(!kept.includes(big('a')), 'a cópia mais antiga saiu primeiro')
    assert.equal(services.demoState.getBackup(), big('c'))
  })

  it('sem espaço nem cópias antigas para liberar, o original continua intocado', () => {
    const raw = `{${'x'.repeat(400)}`
    const storage = installMemoryStorage({ [DEMO_STORAGE_KEY]: raw })
    storage.quota = 600
    const services = createDemoServices()
    assert.equal(storage.getItem(DEMO_STORAGE_KEY), raw)
    assert.equal(services.demoState.getStatus().persistent, false)
  })
})
