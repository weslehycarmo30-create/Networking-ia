// OLIMPO-100: the rule that switches a slow 3D scene to the 2D map (src/scenes/frame-monitor.ts).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createFrameMonitor, type FrameVerdict } from '../src/scenes/frame-monitor'

// Feeds frames at a steady rate for some seconds; returns every verdict given.
function run(monitor: ReturnType<typeof createFrameMonitor>, fps: number, seconds: number, hidden = false) {
  const verdicts: FrameVerdict[] = []
  for (let i = 0; i < Math.round(fps * seconds); i += 1) {
    const verdict = monitor.tick(1 / fps, hidden)
    if (verdict) verdicts.push(verdict)
  }
  return verdicts
}

describe('monitor de quadros da cena 3D', () => {
  it('60 fps: decide "saudável" uma única vez, depois de duas janelas', () => {
    const monitor = createFrameMonitor()
    assert.deepEqual(run(monitor, 60, 2.9), [])
    assert.deepEqual(run(monitor, 60, 5), ['healthy'])
    assert.equal(monitor.decided, 'healthy')
  })

  it('4 fps de verdade: troca para o 2D', () => {
    const monitor = createFrameMonitor()
    assert.deepEqual(run(monitor, 4, 10), ['slow'])
  })

  it('uma janela lenta isolada não basta', () => {
    const monitor = createFrameMonitor()
    run(monitor, 10, 1.6)
    assert.deepEqual(run(monitor, 60, 1.6), [])
    assert.equal(monitor.decided, undefined)
  })

  it('aba em segundo plano não conta como lentidão', () => {
    const monitor = createFrameMonitor()
    assert.deepEqual(run(monitor, 1, 30, true), [])
    assert.equal(monitor.decided, undefined)
    assert.deepEqual(run(monitor, 60, 3.2), ['healthy'])
  })

  it('o quadro longo da volta à aba é descartado', () => {
    const monitor = createFrameMonitor()
    run(monitor, 60, 1)
    assert.equal(monitor.tick(12, false), undefined)
    assert.equal(monitor.tick(12, false), undefined)
    assert.deepEqual(run(monitor, 60, 3.2), ['healthy'])
  })

  it('aparelho abaixo de 2 fps com a aba visível também troca para o 2D', () => {
    const monitor = createFrameMonitor()
    assert.equal(monitor.tick(1, false), undefined)
    assert.equal(monitor.tick(1, false), undefined)
    assert.equal(monitor.tick(1, false), 'slow')
  })

  it('travadas seguidas com a aba escondida não contam', () => {
    const monitor = createFrameMonitor()
    for (let i = 0; i < 10; i += 1) monitor.tick(1, true)
    monitor.tick(1, false)
    assert.equal(monitor.decided, undefined)
  })

  it('intervalos inválidos são ignorados', () => {
    const monitor = createFrameMonitor()
    assert.equal(monitor.tick(Number.NaN, false), undefined)
    assert.equal(monitor.tick(-1, false), undefined)
    assert.deepEqual(run(monitor, 60, 3.2), ['healthy'])
  })
})
