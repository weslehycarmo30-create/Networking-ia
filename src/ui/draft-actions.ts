import type { MessageService } from '../services/contracts'

// OLIMPO-102: a conversation suggestion put in the message field is kept as the room's draft, the
// same as typed text. It used to go only into the field, so leaving the room or reloading lost it.
// Returns the new draft, or undefined when it would pass 300 characters (nothing changes then).
export function applySuggestionToDraft(messages: Pick<MessageService, 'setDraft'>, roomId: string, draft: string, suggestion: string, mode: 'replace' | 'append'): string | undefined {
  const separator = draft && !/\s$/.test(draft) ? ' ' : ''
  const nextDraft = mode === 'replace' ? suggestion : `${draft}${separator}${suggestion}`
  if (nextDraft.length > 300) return undefined
  messages.setDraft(roomId, nextDraft)
  return nextDraft
}
