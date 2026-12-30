import type { Avatar, CommunityEvent, Connection, DemoNotification, DemoReport, EventRegistration, FeedbackEntry, FeedbackKind, GamificationProgress, Message, MessageReactionEmoji, NotificationPreferences, Presence, Profile, ReportReason, ReportTargetType, SavedMessageReference, TerritoryId, TerritoryRoom } from '../domain/models'
import type { DemoExportDocument, DemoPersistenceStatus } from './demo-storage'

export interface RoomService {
  listRooms(): TerritoryRoom[]
  getRoom(roomId: string): TerritoryRoom | undefined
}

export interface ParticipantService {
  listByRoom(roomId: string): Presence[]
  joinRoom(roomId: string): Presence
  leaveRoom(roomId: string): void
  clearCurrentPresence(): void
}

export interface MessageService {
  listByRoom(roomId: string): Message[]
  getDraft(roomId: string): string
  setDraft(roomId: string, text: string): void
  listSaved(): SavedMessageReference[]
  isSaved(messageId: Message['id']): boolean
  toggleSaved(messageId: Message['id']): boolean
  sendToRoom(roomId: string, text: string, replyToMessageId?: Message['id']): Message
  editInRoom(roomId: string, messageId: Message['id'], text: string): Message
  removeFromRoom(roomId: string, messageId: Message['id']): Message
  toggleReaction(messageId: Message['id'], emoji: MessageReactionEmoji): Message
}

export interface ProfileService {
  getCurrent(): Profile
  getProfile(profileId: Profile['id']): Profile | undefined
  listCommunity(): Profile[]
  updateAvatar(avatarId: Avatar['id']): Profile
}

export interface ConnectionService {
  listConnections(): Connection[]
  listForProfile(profileId: Profile['id']): Connection[]
  requestConnection(toProfileId: Profile['id']): Connection
  respondToInvite(inviteId: Connection['id'], recipientProfileId: Profile['id'], decision: 'accepted' | 'declined'): Connection
  cancelInvite(inviteId: Connection['id'], senderProfileId: Profile['id']): Connection
}

export interface ReportService {
  hasReport(targetType: ReportTargetType, targetId: DemoReport['targetId']): boolean
  submit(input: { targetType: ReportTargetType; targetId: DemoReport['targetId']; reason: ReportReason; note?: string }): DemoReport
}

export interface GamificationService {
  getProgress(profileId: Profile['id']): GamificationProgress | undefined
}

export interface CommunityEventService {
  listEvents(territoryId?: TerritoryId): CommunityEvent[]
  isRegistered(eventId: CommunityEvent['id'], profileId: Profile['id']): boolean
  register(eventId: CommunityEvent['id'], profileId: Profile['id']): EventRegistration
  cancelRegistration(eventId: CommunityEvent['id'], profileId: Profile['id']): void
}

export interface NotificationService {
  list(): DemoNotification[]
  unreadCount(): number
  getPreferences(): NotificationPreferences
  setPreference(key: keyof NotificationPreferences, enabled: boolean): NotificationPreferences
  markAsRead(notificationId: DemoNotification['id']): DemoNotification
  markAllAsRead(): number
}

// OLIMPO-105: blocking, rules of use and in-app feedback. Everything stays on this device.
export interface SafetyService {
  listBlocked(): Profile['id'][]
  isBlocked(profileId: Profile['id']): boolean
  block(profileId: Profile['id']): void
  unblock(profileId: Profile['id']): void
  hasAcceptedRules(): boolean
  acceptRules(): void
  listFeedback(): FeedbackEntry[]
  sendFeedback(kind: FeedbackKind, text: string): FeedbackEntry
}

export interface DemoStateService {
  getStatus(): DemoPersistenceStatus
  getBackup(): string | null
  syncExternalChange(raw: string | null): boolean
  exportData(): DemoExportDocument
  importData(value: unknown): DemoPersistenceStatus
  reset(): DemoPersistenceStatus
}

export type OlimpoServices = {
  rooms: RoomService
  participants: ParticipantService
  messages: MessageService
  profile: ProfileService
  connections: ConnectionService
  reports: ReportService
  gamification: GamificationService
  events: CommunityEventService
  notifications: NotificationService
  safety: SafetyService
  demoState: DemoStateService
}

// OLIMPO-112: the person's account on the pilot server. The first contract that waits for the network,
// so every method returns a promise; failures are AccountError (src/services/account-errors.ts).
// It does not exist in the demo. The other contracts stay synchronous until their data goes to the server.
export type AccountProfile = { handle: string; displayName: string; avatarId: Avatar['id'] }
export type AccountState =
  | { status: 'signed-out' }
  | { status: 'needs-invite'; email: string }
  | { status: 'active'; userId: string; email: string; role: 'participant' | 'moderator' | 'admin'; profile: AccountProfile }
  | { status: 'suspended'; email: string }

export interface AccountService {
  /** Who is signed in. Also finishes the sign-in when the page was opened by the e-mail link. */
  load(): Promise<AccountState>
  requestSignIn(email: string): Promise<void>
  confirmCode(email: string, code: string): Promise<AccountState>
  redeemInvite(input: { code: string; handle: string; displayName: string; avatarId: Avatar['id']; isAdult: boolean; rulesVersion: number }): Promise<AccountState>
  /** Always signs out on this device, even without a connection. */
  signOut(): Promise<void>
  deleteAccount(): Promise<void>
}

// OLIMPO-113: rooms, profiles, blocks and reports on the pilot server. Like the account, it waits for the
// network and fails with AccountError. Separate types, so nothing fictional fits here by accident.
export type Member = { id: string; handle: string; displayName: string; avatarId: Avatar['id'] }
export type MemberProfile = Member & { bio: string; interests: string[]; affinities: TerritoryId[] }
export type RoomMessage = {
  id: string
  roomId: string
  author: Member
  text: string
  replyToId: string | null
  createdAt: string
  edited: boolean
  removed: boolean
  /** Last change of any kind, by the server's clock. */
  changedAt: string
  reactions: { memberId: string; emoji: MessageReactionEmoji }[]
}
export interface CommunityService {
  /** Most recent messages, oldest first; `before` is the createdAt of the oldest one already shown. */
  listMessages(roomId: string, options?: { limit?: number; before?: string }): Promise<RoomMessage[]>
  listChanges(roomId: string, since: string): Promise<RoomMessage[]>
  /** The caller chooses the id: repeating a send with the same id never duplicates the message. */
  sendMessage(input: { id: string; roomId: string; text: string; replyToId: string | null }): Promise<void>
  editMessage(messageId: string, text: string): Promise<void>
  removeMessage(messageId: string): Promise<void>
  /** null removes the reaction. */
  react(messageId: string, emoji: MessageReactionEmoji | null): Promise<void>
  getProfile(memberId: string): Promise<MemberProfile | null>
  updateProfile(profile: Omit<MemberProfile, 'id' | 'handle'>): Promise<MemberProfile>
  listBlocked(): Promise<Member[]>
  block(memberId: string): Promise<void>
  unblock(memberId: string): Promise<void>
  /** Ids of what this person already reported. The copy the staff reads never comes here. */
  listReported(): Promise<string[]>
  report(input: { targetType: ReportTargetType; targetId: string; reason: ReportReason; note?: string }): Promise<void>
}

// OLIMPO-114: what moderators and administrators do. The database checks the role again on every call.
export type Role = 'participant' | 'moderator' | 'admin'
export type StaffMember = Member & { role: Role; suspended: boolean }
export type StaffReport = {
  id: string
  targetType: ReportTargetType
  targetId: string
  reason: ReportReason
  note: string | null
  createdAt: string
  /** What was reported, as it was at that moment. */
  content: string
  /** null: that account was deleted. */
  author: StaffMember | null
  reporter: Member | null
  /** The reported message now; null for a profile. `gone`: deleted together with its author's account. */
  message: { state: 'visible' | 'removed'; roomId: string } | { state: 'gone' } | null
}
export type StaffAction = {
  id: string
  action: 'remove_message' | 'suspend' | 'reactivate' | 'set_role' | 'close_report'
  detail: string
  createdAt: string
  actor: Member | null
  /** Only for actions on a person. */
  person: Member | null
}
export type OpenInvite = { id: string; role: Role; createdAt: string; expiresAt: string; creator: Member | null }
export interface StaffService {
  /** Oldest first, at most STAFF_PAGE: closing some shows the next ones. */
  listOpenReports(): Promise<StaffReport[]>
  closeReport(reportId: string, status: 'resolved' | 'dismissed'): Promise<void>
  listMembers(): Promise<StaffMember[]>
  setSuspended(memberId: string, suspended: boolean): Promise<void>
  setRole(memberId: string, role: Role): Promise<void>
  /** Newest first, at most STAFF_PAGE. */
  listActions(): Promise<StaffAction[]>
  /** The code comes once: the server keeps only its hash. */
  createInvite(days: number): Promise<string>
  /** Not used and not expired, from every administrator. */
  listOpenInvites(): Promise<OpenInvite[]>
  cancelInvite(inviteId: string): Promise<void>
}
