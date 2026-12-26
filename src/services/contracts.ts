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
