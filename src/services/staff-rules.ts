// OLIMPO-114: which buttons make sense for whom. It repeats the rules of set_suspended and set_role only
// to hide what would be refused; the database is the one that decides.
import { AccountError } from './account-errors'
import type { OpenInvite, Role, StaffService } from './contracts'

type Person = { id: string; role: Role }
export const isStaff = (role: Role) => role !== 'participant'
export const canSuspend = (me: Person, person: Person) => person.id !== me.id && (me.role === 'admin' || (me.role === 'moderator' && person.role === 'participant'))
/** The code comes once. When its answer is lost, the list says whether an invite was made; nothing is
    asked again here, because that would make a second one. `known` is the list from before. */
export async function createInvite(staff: StaffService, me: string, days: number, known: OpenInvite[] | null): Promise<string> {
  try { return await staff.createInvite(days) } catch (error) {
    if (!(error instanceof AccountError) || !['offline', 'server-unavailable'].includes(error.code)) throw error
    const now = await staff.listOpenInvites().catch(() => null)
    if (!now || !known) throw new AccountError('invite-unsure')
    const made = now.some((invite) => invite.creator?.id === me && !known.some((item) => item.id === invite.id))
    throw made ? new AccountError('invite-lost') : error
  }
}
export const canChangeRole = (me: Person, person: Person) => person.id !== me.id && me.role === 'admin'
