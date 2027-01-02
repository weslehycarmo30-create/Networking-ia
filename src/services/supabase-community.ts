// OLIMPO-113: rooms, profiles, blocks and reports of the pilot, on top of the tables and functions of
// supabase/migrations. The database decides who can do what; this file only asks and translates.
import type { MessageReactionEmoji, TerritoryId } from '../domain/models'
import { AccountError } from './account-errors'
import type { CommunityService, Member, MemberProfile, RoomMessage } from './contracts'
import type { SupabaseClient } from './supabase-client'

export type MemberRow = { id: string; handle: string; display_name: string; avatar_id: string }
type ProfileRow = MemberRow & { bio: string; interests: string[]; territory_affinities: TerritoryId[] }
type MessageRow = {
  id: string; room_id: string; body: string; reply_to: string | null
  created_at: string; edited_at: string | null; deleted_at: string | null; updated_at: string
  author: MemberRow; message_reactions: { profile_id: string; emoji: MessageReactionEmoji }[]
}

export const memberColumns = 'id,handle,display_name,avatar_id'
const profileColumns = `${memberColumns},bio,interests,territory_affinities`
// The constraint name says which link to follow: reactions and saved messages also join these tables.
const messageColumns = `id,room_id,body,reply_to,created_at,edited_at,deleted_at,updated_at,author:profiles!messages_author_id_fkey(${memberColumns}),message_reactions(profile_id,emoji)`

export const toMember = (row: MemberRow): Member => ({ id: row.id, handle: row.handle, displayName: row.display_name, avatarId: row.avatar_id })
const toProfile = (row: ProfileRow): MemberProfile => ({ ...toMember(row), bio: row.bio, interests: row.interests, affinities: row.territory_affinities })
const toMessage = (row: MessageRow): RoomMessage => ({
  id: row.id, roomId: row.room_id, author: toMember(row.author), text: row.body, replyToId: row.reply_to, createdAt: row.created_at,
  edited: row.edited_at !== null, removed: row.deleted_at !== null, changedAt: row.updated_at,
  reactions: row.message_reactions.map((reaction) => ({ memberId: reaction.profile_id, emoji: reaction.emoji })),
})

export function createSupabaseCommunity({ database, readSession }: SupabaseClient): CommunityService {
  const me = () => {
    const session = readSession()
    if (!session) throw new AccountError('session-expired')
    return session.userId
  }
  const rows = async <T,>(table: string, query: Record<string, string>) => await database(`/${table}?${new URLSearchParams(query)}`, { method: 'GET' }) as T[]
  const remove = (table: string, query: Record<string, string>) => database(`/${table}?${new URLSearchParams(query)}`, { method: 'DELETE' })
  /** The row was already there: a repeated click, or a first try whose answer was lost. */
  const insertOnce = async (table: string, body: unknown, constraint: string) => {
    const result = await database(`/${table}`, { body, duplicate: constraint })
    return result !== 'duplicate'
  }

  const isRemoved = async (messageId: string) => {
    const [message] = await rows<{ deleted_at: string | null }>('messages', { select: 'deleted_at', id: `eq.${messageId}` })
    return !!message?.deleted_at
  }

  return {
    async listMessages(roomId, { limit = 50, before } = {}) {
      const found = await rows<MessageRow>('messages', { select: messageColumns, room_id: `eq.${roomId}`, ...(before ? { created_at: `lt.${before}` } : {}), order: 'created_at.desc,id.desc', limit: String(limit) })
      return found.map(toMessage).reverse()
    },
    async listChanges(roomId, since) {
      return (await rows<MessageRow>('messages', { select: messageColumns, room_id: `eq.${roomId}`, updated_at: `gte.${since}`, order: 'updated_at.asc', limit: '200' })).map(toMessage)
    },
    async sendMessage({ id, roomId, text, replyToId }) {
      const body = text.trim()
      if (!body || body.length > 300) throw new AccountError('message-invalid')
      await insertOnce('messages', { id, room_id: roomId, author_id: me(), body, reply_to: replyToId }, 'messages_pkey')
    },
    async editMessage(messageId, text) {
      const body = text.trim()
      if (!body || body.length > 300) throw new AccountError('message-invalid')
      try { await database('/rpc/edit_message', { body: { message_id: messageId, new_body: body } }) } catch (error) {
        if (!(error instanceof AccountError) || error.code !== 'not-allowed') throw error
        throw await isRemoved(messageId) ? new AccountError('message-removed') : error
      }
    },
    async removeMessage(messageId) {
      try { await database('/rpc/remove_message', { body: { message_id: messageId } }) } catch (error) {
        // Already removed, by somebody else or by a first try whose answer was lost: that is what was asked.
        if (!(error instanceof AccountError) || error.code !== 'not-allowed') throw error
        if (!await isRemoved(messageId)) throw error
      }
    },
    async react(messageId, emoji) {
      const own = { message_id: `eq.${messageId}`, profile_id: `eq.${me()}` }
      if (emoji === null) { await remove('message_reactions', own); return }
      // Not an upsert: that would need the right to change whose reaction it is.
      if (await insertOnce('message_reactions', { message_id: messageId, profile_id: me(), emoji }, 'message_reactions_pkey')) return
      await database(`/message_reactions?${new URLSearchParams(own)}`, { method: 'PATCH', body: { emoji } })
    },
    async getProfile(memberId) {
      const [row] = await rows<ProfileRow>('profiles', { select: profileColumns, id: `eq.${memberId}` })
      return row ? toProfile(row) : null
    },
    async updateProfile({ displayName, avatarId, bio, interests, affinities }) {
      const query = new URLSearchParams({ id: `eq.${me()}`, select: profileColumns })
      const body = { display_name: displayName.trim(), avatar_id: avatarId, bio: bio.trim(), interests: [...new Set(interests.map((item) => item.trim()).filter(Boolean))], territory_affinities: affinities }
      const [row] = await database(`/profiles?${query}`, { method: 'PATCH', body, prefer: 'return=representation' }) as ProfileRow[]
      // No error, but nothing changed: the policy no longer lets this person in.
      if (!row) throw new AccountError('not-allowed')
      return toProfile(row)
    },
    async listBlocked() {
      return (await rows<{ blocked: MemberRow }>('blocks', { select: `blocked:profiles!blocks_blocked_id_fkey(${memberColumns})`, order: 'created_at.desc' })).map((row) => toMember(row.blocked))
    },
    async block(memberId) { await insertOnce('blocks', { blocker_id: me(), blocked_id: memberId }, 'blocks_pkey') },
    async unblock(memberId) { await remove('blocks', { blocker_id: `eq.${me()}`, blocked_id: `eq.${memberId}` }) },
    // The staff can read everybody's reports, so the filter matters.
    async listReported() { return (await rows<{ target_id: string }>('reports', { select: 'target_id', reporter_id: `eq.${me()}` })).map((row) => row.target_id) },
    async report({ targetType, targetId, reason, note }) {
      await database('/rpc/submit_report', { body: { target_type: targetType, target_id: targetId, reason, note: note?.trim() || null } })
    },
  }
}
