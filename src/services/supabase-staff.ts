// OLIMPO-114: reports, people, log and invites for the staff of the pilot. The policies and functions of
// supabase/migrations decide who can read and do each thing; this file only asks and translates.
import type { ReportReason, ReportTargetType } from '../domain/models'
import { AccountError } from './account-errors'
import type { OpenInvite, Role, StaffAction, StaffMember, StaffReport, StaffService } from './contracts'
import { memberColumns, toMember, type MemberRow } from './supabase-community'
import type { SupabaseClient } from './supabase-client'

export const STAFF_PAGE = 50
/** The API's own limit for one answer; the closed pilot is far from it. */
export const STAFF_MEMBERS = 1000

type Membership = { role: Role; status: 'active' | 'suspended' }
type PersonRow = MemberRow & { membership: Membership | null }
type ReportRow = {
  id: string; target_type: ReportTargetType; target_id: string; reason: ReportReason; note: string | null; created_at: string
  reporter: MemberRow | null; evidence: { content: string; author: PersonRow | null } | null
}
type ActionRow = { id: string; action: StaffAction['action']; target_id: string; detail: string; created_at: string; actor: MemberRow | null }

// Constraint names, because more than one path joins these tables.
const reportColumns = `id,target_type,target_id,reason,note,created_at,reporter:profiles!reports_reporter_id_fkey(${memberColumns}),evidence:report_evidence!report_evidence_report_id_fkey(content,author:profiles!report_evidence_author_id_fkey(${memberColumns},membership:memberships!memberships_user_id_fkey(role,status)))`
const actionColumns = `id,action,target_id,detail,created_at,actor:profiles!moderation_log_actor_id_fkey(${memberColumns})`

const toStaffMember = (row: MemberRow, membership: Membership): StaffMember => ({ ...toMember(row), role: membership.role, suspended: membership.status === 'suspended' })

export function createSupabaseStaff({ database }: SupabaseClient): StaffService {
  const rows = async <T,>(table: string, query: Record<string, string>) => await database(`/${table}?${new URLSearchParams(query)}`, { method: 'GET' }) as T[]
  /** Rows with these ids, by id. Nothing is asked when there are none. */
  const byId = async <T extends { id: string }>(table: string, select: string, ids: string[]) => {
    const unique = [...new Set(ids)]
    return new Map((unique.length ? await rows<T>(table, { select, id: `in.(${unique.join(',')})` }) : []).map((row) => [row.id, row]))
  }

  return {
    async listOpenReports() {
      const reports = await rows<ReportRow>('reports', { select: reportColumns, status: 'eq.open', order: 'created_at.asc,id.asc', limit: String(STAFF_PAGE) })
      const messages = await byId<{ id: string; room_id: string; deleted_at: string | null }>('messages', 'id,room_id,deleted_at', reports.filter((report) => report.target_type === 'message').map((report) => report.target_id))
      return reports.map((report): StaffReport => {
        // Every report has a copy. Without it, this person is no longer staff and got only their own reports.
        if (!report.evidence) throw new AccountError('not-allowed')
        const { content, author } = report.evidence
        const message = messages.get(report.target_id)
        return {
          id: report.id, targetType: report.target_type, targetId: report.target_id, reason: report.reason, note: report.note, createdAt: report.created_at, content,
          author: author?.membership ? toStaffMember(author, author.membership) : null,
          reporter: report.reporter && toMember(report.reporter),
          message: report.target_type !== 'message' ? null : message ? { state: message.deleted_at ? 'removed' : 'visible', roomId: message.room_id } : { state: 'gone' },
        }
      })
    },
    async closeReport(reportId, status) { await database('/rpc/close_report', { body: { report_id: reportId, new_status: status } }) },
    async listMembers() {
      const found = await rows<Membership & { person: MemberRow }>('memberships', { select: `role,status,person:profiles!memberships_user_id_fkey(${memberColumns})`, order: 'joined_at.desc', limit: String(STAFF_MEMBERS) })
      return found.map((row) => toStaffMember(row.person, row))
    },
    async setSuspended(memberId, suspended) { await database('/rpc/set_suspended', { body: { target: memberId, suspended } }) },
    async setRole(memberId, role) { await database('/rpc/set_role', { body: { target: memberId, new_role: role } }) },
    async listActions() {
      const actions = await rows<ActionRow>('moderation_log', { select: actionColumns, order: 'created_at.desc,id.desc', limit: String(STAFF_PAGE) })
      const people = await byId<MemberRow>('profiles', memberColumns, actions.filter((row) => ['suspend', 'reactivate', 'set_role'].includes(row.action)).map((row) => row.target_id))
      return actions.map((row) => {
        const person = people.get(row.target_id)
        return { id: row.id, action: row.action, detail: row.detail, createdAt: row.created_at, actor: row.actor && toMember(row.actor), person: person ? toMember(person) : null }
      })
    },
    async createInvite(days) { return await database('/rpc/create_invite', { body: { days } }) as string },
    async listOpenInvites() {
      const invites = await rows<{ id: string; role: Role; created_at: string; expires_at: string; creator: MemberRow | null }>('invite_codes', { select: `id,role,created_at,expires_at,creator:profiles!invite_codes_created_by_fkey(${memberColumns})`, used_at: 'is.null', expires_at: `gt.${new Date().toISOString()}`, order: 'created_at.desc,id.desc', limit: String(STAFF_PAGE) })
      return invites.map((row): OpenInvite => ({ id: row.id, role: row.role, createdAt: row.created_at, expiresAt: row.expires_at, creator: row.creator && toMember(row.creator) }))
    },
    async cancelInvite(inviteId) { await database('/rpc/cancel_invite', { body: { invite_id: inviteId } }) },
  }
}
