// OLIMPO-100: decides whether the 3D scene runs well enough to stay, from the time between frames.
// Two 1.5 s windows below 20 fps in a row switch to the 2D map; two healthy windows stop measuring.
// Browsers throttle animation frames in a hidden tab or minimized window, and the first frame after
// coming back carries the whole time away. Neither says anything about the device, so both are
// thrown out instead of counting as a slow window. Long frames in a row on a visible page are the
// device itself (below about 2 fps), and they do count as slow.
export const FRAME_WINDOW_SECONDS = 1.5
export const MIN_FPS = 20
export const STALL_SECONDS = 0.5
const WINDOWS_TO_DECIDE = 2
const STALLS_TO_DECIDE = 3

export type FrameVerdict = 'slow' | 'healthy' | undefined

export function createFrameMonitor() {
  let elapsed = 0
  let frames = 0
  let slowWindows = 0
  let healthyWindows = 0
  let stallStreak = 0
  let decided: FrameVerdict

  const resetWindow = () => { elapsed = 0; frames = 0 }

  return {
    /** Feeds one frame. Returns 'slow' or 'healthy' once, on the frame that decides. */
    tick(deltaSeconds: number, pageHidden: boolean): FrameVerdict {
      if (decided) return undefined
      if (pageHidden || !(deltaSeconds >= 0)) {
        resetWindow()
        stallStreak = 0
        return undefined
      }
      if (deltaSeconds > STALL_SECONDS) {
        resetWindow()
        stallStreak += 1
        if (stallStreak >= STALLS_TO_DECIDE) decided = 'slow'
        return decided
      }
      stallStreak = 0
      elapsed += deltaSeconds
      frames += 1
      if (elapsed < FRAME_WINDOW_SECONDS) return undefined
      const fps = frames / elapsed
      slowWindows = fps < MIN_FPS ? slowWindows + 1 : 0
      healthyWindows = fps >= MIN_FPS ? healthyWindows + 1 : 0
      resetWindow()
      if (slowWindows >= WINDOWS_TO_DECIDE) decided = 'slow'
      else if (healthyWindows >= WINDOWS_TO_DECIDE) decided = 'healthy'
      return decided
    },
    get decided() { return decided },
  }
}
