// OLIMPO-114: which buttons make sense for whom. It repeats the rules of set_suspended and set_role only
// to hide what would be refused; the database is the one that decides.
import type { Role } from './contracts'

type Person = { id: string; role: Role }
export const isStaff = (role: Role) => role !== 'participant'
export const canSuspend = (me: Person, person: Person) => person.id !== me.id && (me.role === 'admin' || (me.role === 'moderator' && person.role === 'participant'))
export const canChangeRole = (me: Person, person: Person) => person.id !== me.id && me.role === 'admin'
