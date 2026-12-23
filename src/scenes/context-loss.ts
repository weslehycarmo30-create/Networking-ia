// OLIMPO-101: what the 3D scene does when the browser takes its WebGL context away.
// Browsers often hand the context back within moments (a GPU reset, memory pressure, a tab
// coming back), and three.js rebuilds its state on 'webglcontextrestored'. So the scene waits a
// short grace period before switching to the 2D map. A context that keeps getting lost is not
// worth waiting for again: after the allowed number of losses it gives up at once.
export const CONTEXT_RESTORE_GRACE_MS = 3000
export const MAX_CONTEXT_LOSSES = 2

type Timers = {
  setTimeout: (callback: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

export type ContextLossOptions = {
  onGiveUp: () => void
  onRestored?: () => void
  graceMs?: number
  maxLosses?: number
  timers?: Timers
}

export function watchContextLoss(canvas: EventTarget, options: ContextLossOptions) {
  const graceMs = options.graceMs ?? CONTEXT_RESTORE_GRACE_MS
  const maxLosses = options.maxLosses ?? MAX_CONTEXT_LOSSES
  const timers: Timers = options.timers ?? {
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
  let losses = 0
  let pending: unknown
  let finished = false

  const giveUp = () => {
    if (finished) return
    finished = true
    pending = undefined
    options.onGiveUp()
  }
  const onLost = (event: Event) => {
    // Without preventDefault the browser never offers the context back.
    event.preventDefault()
    if (finished) return
    losses += 1
    if (losses > maxLosses) { giveUp(); return }
    if (pending === undefined) pending = timers.setTimeout(giveUp, graceMs)
  }
  const onRestored = () => {
    if (finished || pending === undefined) return
    timers.clearTimeout(pending)
    pending = undefined
    options.onRestored?.()
  }

  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)
  return {
    dispose() {
      if (pending !== undefined) timers.clearTimeout(pending)
      pending = undefined
      finished = true
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
    },
  }
}
