/**
 * OLIMPO-109: where focus goes after the room rules are accepted. With a keyboard and mouse, the
 * message field, so the person can type at once. On a touch screen (the Android app), focusing the
 * field opens the on-screen keyboard by itself, and the first press of the back button then only
 * closes the keyboard instead of leaving the room: focus goes to the room heading instead.
 */
export type RulesFocusTarget = 'message' | 'heading'

export function focusAfterRulesAccepted(coarsePointer: boolean): RulesFocusTarget {
  return coarsePointer ? 'heading' : 'message'
}

export function hasCoarsePointer(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches } catch { return false }
}
