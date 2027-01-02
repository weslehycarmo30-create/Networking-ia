// OLIMPO-113: what a room shows, apart from the screen so it can be tested.
import type { CommunityService, RoomMessage } from './contracts'

/** Changes are asked from a little before the last one seen: two people can finish out of order. */
const OVERLAP_MS = 15_000
export const POLL_MS = 8_000
export const FULL_RELOAD_MS = 5 * 60_000

/** The next wait: the normal one, or longer and longer while the server does not answer. */
export const nextPollDelay = (failures: number) => Math.min(POLL_MS * 2 ** failures, 64_000)

export function changesSince(messages: RoomMessage[]): string | null {
  if (messages.length === 0) return null
  return new Date(Math.max(...messages.map((message) => Date.parse(message.changedAt))) - OVERLAP_MS).toISOString()
}

const inOrder = (a: RoomMessage, b: RoomMessage) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : 1)

/** Adds new messages and replaces changed ones. An old message that is not on the screen stays out:
    it would show up without the ones around it. */
export function mergeChanges(messages: RoomMessage[], changes: RoomMessage[]): RoomMessage[] {
  const known = new Map(messages.map((message) => [message.id, message]))
  const oldest = messages.length ? Date.parse(messages[0].createdAt) : -Infinity
  let changed = false
  for (const change of changes) {
    const current = known.get(change.id)
    if (current ? current.changedAt === change.changedAt : Date.parse(change.createdAt) < oldest) continue
    known.set(change.id, change)
    changed = true
  }
  return changed ? [...known.values()].sort(inOrder) : messages
}

const PAGE = 50

/** The messages of one room, and the only place that changes the list. */
export function createRoomFeed(community: Pick<CommunityService, 'listMessages' | 'listChanges'>, roomId: string, onChange: (messages: RoomMessage[], hasEarlier: boolean) => void) {
  let messages: RoomMessage[] | null = null
  let hasEarlier = false
  let queue: Promise<unknown> = Promise.resolve()
  const show = (next: RoomMessage[], more = hasEarlier) => { messages = next; hasEarlier = more; onChange(next, more) }
  /** One reading at a time, whatever it reads: each one starts from the list the one before it left. */
  const inTurn = (task: () => Promise<void>) => {
    const next = queue.catch(() => undefined).then(task)
    queue = next
    return next
  }
  return {
    refresh: (full: boolean) => inTurn(async () => {
      const shown = messages
      const since = shown && !full ? changesSince(shown) : null
      if (shown && since) { show(mergeChanges(shown, await community.listChanges(roomId, since))); return }
      const limit = Math.min(Math.max(PAGE, shown?.length ?? 0), 500)
      const latest = await community.listMessages(roomId, { limit })
      show(latest, latest.length === limit)
    }),
    loadEarlier: () => inTurn(async () => {
      const first = messages?.[0]
      if (!first) return
      const earlier = await community.listMessages(roomId, { limit: PAGE, before: first.createdAt })
      const known = new Set(messages?.map((message) => message.id))
      show([...earlier.filter((message) => !known.has(message.id)), ...(messages ?? [])], earlier.length === PAGE)
    }),
  }
}

const DRAFTS_KEY = 'olimpo:pilot-drafts'
/** `id` is the message it was last sent as: sending the same again must not make a second one. */
type Draft = { text: string; replyToId: string | null; id?: string }
type Drafts = { memberId: string; rooms: Record<string, Draft | Form> }
/** What was typed in another form of the pilot, kept together so it has the same owner and the same end. */
type Form = { form: unknown }
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** What the person typed and did not send, by room or by form. Survives a closed app and an ended session. */
export function createDrafts(storage: DraftStorage, memberId: string) {
  let memory: Drafts | null = null
  /** Read every time: another tab writes here too, and leaving the account empties it. */
  const read = (): Drafts | null => {
    if (memory) return memory
    try { return JSON.parse(storage.getItem(DRAFTS_KEY) ?? 'null') as Drafts | null } catch { return null }
  }
  const draft = (roomId: string): Draft | null => {
    const saved = read()
    const found = (saved?.memberId === memberId ? saved.rooms?.[roomId] : undefined) as Partial<Draft> | undefined
    return typeof found?.text === 'string' ? found as Draft : null
  }
  const write = (roomId: string, next: Draft | Form | null) => {
    const saved = read()
    const own = saved?.memberId === memberId
    // Nothing to take out, maybe from somebody else's drafts.
    if (!next && !own) return
    const rooms = { ...(own ? saved.rooms : {}) }
    if (next) rooms[roomId] = next
    else delete rooms[roomId]
    const all: Drafts = { memberId, rooms }
    if (memory) { memory = all; return }
    try { storage.setItem(DRAFTS_KEY, JSON.stringify(all)) } catch { memory = all }
  }
  const same = (saved: Draft | null, text: string, replyToId: string | null) => saved?.text === text && (saved.replyToId ?? null) === replyToId
  return {
    get: (roomId: string) => draft(roomId)?.text ?? '',
    replyTo: (roomId: string) => draft(roomId)?.replyToId ?? null,
    /** The id this draft was last sent as, if it was. */
    sentAs: (roomId: string) => draft(roomId)?.id ?? null,
    set(roomId: string, text: string, replyToId: string | null = null) {
      if (!same(draft(roomId), text, replyToId)) write(roomId, text ? { text, replyToId } : null)
    },
    /** The id to send it as: the same one until the text or the reply changes. */
    attempt(roomId: string, text: string, replyToId: string | null): string {
      const saved = draft(roomId)
      if (saved?.id && same(saved, text, replyToId)) return saved.id
      const id = crypto.randomUUID()
      write(roomId, { text, replyToId, id })
      return id
    },
    /** It arrived. Anything typed after it stays. */
    sent(roomId: string, id: string) { if (draft(roomId)?.id === id) write(roomId, null) },
    getForm<T extends object>(name: string): T | null {
      const saved = read()
      const found = (saved?.memberId === memberId ? saved.rooms?.[`form:${name}`] : undefined) as Partial<Form> | undefined
      return found?.form && typeof found.form === 'object' ? found.form as T : null
    },
    /** null when it was sent or given up. */
    setForm(name: string, form: object | null) { write(`form:${name}`, form && { form }) },
  }
}
export function clearDrafts(storage: DraftStorage) { try { storage.removeItem(DRAFTS_KEY) } catch { /* Nothing was saved. */ } }
