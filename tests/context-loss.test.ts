// OLIMPO-101: waiting briefly for a lost WebGL context to come back (src/scenes/context-loss.ts).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { watchContextLoss } from '../src/scenes/context-loss'

// Timers the test advances by hand.
function fakeTimers() {
  let now = 0
  let next = 1
  const queue = new Map<number, { at: number; callback: () => void }>()
  return {
    timers: {
      setTimeout: (callback: () => void, ms: number) => { const id = next++; queue.set(id, { at: now + ms, callback }); return id },
      clearTimeout: (handle: unknown) => { queue.delete(handle as number) },
    },
    advance(ms: number) {
      now += ms
      for (const [id, item] of [...queue]) if (item.at <= now) { queue.delete(id); item.callback() }
    },
    get pending() { return queue.size },
  }
}

const lose = (canvas: EventTarget) => {
  const event = new Event('webglcontextlost', { cancelable: true })
  canvas.dispatchEvent(event)
  return event
}
const restore = (canvas: EventTarget) => canvas.dispatchEvent(new Event('webglcontextrestored'))

function setup(maxLosses?: number) {
  const canvas = new EventTarget()
  const clock = fakeTimers()
  const calls: string[] = []
  const watcher = watchContextLoss(canvas, {
    onGiveUp: () => calls.push('give-up'),
    onRestored: () => calls.push('restored'),
    graceMs: 3000,
    maxLosses,
    timers: clock.timers,
  })
  return { canvas, clock, calls, watcher }
}

describe('perda do contexto WebGL', () => {
  it('pede o contexto de volta ao navegador (preventDefault)', () => {
    const { canvas } = setup()
    assert.equal(lose(canvas).defaultPrevented, true)
  })

  it('contexto devolvido dentro do prazo: a cena 3D continua', () => {
    const { canvas, clock, calls } = setup()
    lose(canvas)
    clock.advance(1000)
    restore(canvas)
    clock.advance(10_000)
    assert.deepEqual(calls, ['restored'])
  })

  it('contexto não devolvido: cai para o 2D ao fim do prazo, uma vez só', () => {
    const { canvas, clock, calls } = setup()
    lose(canvas)
    clock.advance(2999)
    assert.deepEqual(calls, [])
    clock.advance(1)
    assert.deepEqual(calls, ['give-up'])
    lose(canvas)
    restore(canvas)
    clock.advance(10_000)
    assert.deepEqual(calls, ['give-up'])
  })

  it('perdas repetidas: na terceira desiste na hora', () => {
    const { canvas, clock, calls } = setup(2)
    lose(canvas); restore(canvas)
    lose(canvas); restore(canvas)
    lose(canvas)
    assert.deepEqual(calls, ['restored', 'restored', 'give-up'])
    assert.equal(clock.pending, 0)
  })

  it('restauração sem perda anterior é ignorada', () => {
    const { canvas, calls } = setup()
    restore(canvas)
    assert.deepEqual(calls, [])
  })

  it('ao sair do 3D, nenhum aviso chega depois', () => {
    const { canvas, clock, calls, watcher } = setup()
    lose(canvas)
    watcher.dispose()
    clock.advance(10_000)
    lose(canvas)
    assert.deepEqual(calls, [])
    assert.equal(clock.pending, 0)
  })
})
