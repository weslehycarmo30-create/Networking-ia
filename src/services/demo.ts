import { cancelConnection, createConnection, createDemoReport, createEventRegistration, createMessage, defaultNotificationPreferences, editMessageText, findConnectionBetween, hasEventStarted, hasPendingConnection, markNotificationRead, markNotificationsRead, notificationPreferenceEnabled, respondToConnection } from '../domain/rules'
import { messageReactionEmojis, type Avatar, type Connection, type DemoNotification, type DemoReport, type EventRegistration, type FeedbackEntry, type Message, type NotificationPreferences, type Presence, type Profile, type RulesAcceptance, type SavedMessageReference, type TerritoryId } from '../domain/models'
import { demoAvatars, demoCommunityProfiles, demoProfile, demoTerritories, messageSeeds, presenceSeeds } from '../data/demo'
import { buildDemoEvents } from '../data/events'
import { createDemoId } from '../domain/ids'
import { COMMUNITY_RULES_VERSION } from '../data/community-rules'
import type { OlimpoServices } from './contracts'
import { createDemoExportDocument, createDemoStateStorage, DEMO_LIMITS, DEMO_STATE_VERSION, validateDemoImportDocument, validatePersistedDemoState, type DemoPersistenceStatus, type PersistedDemoState } from './demo-storage'
import { t } from '../i18n/index'

export function createDemoServices({ now = () => new Date() }: { now?: () => Date } = {}): OlimpoServices {
  const demoEvents = buildDemoEvents(now())
  const storage = createDemoStateStorage()
  const loaded = storage.load()
  let currentProfile: Profile = structuredClone(demoProfile)
  if (loaded.state) {
    const avatar = demoAvatars.find((candidate) => candidate.id === loaded.state?.avatarId)
    if (avatar) currentProfile = { ...currentProfile, avatar: structuredClone(avatar) }
  }
  let connections: Connection[] = loaded.state?.connections.map((connection) => ({ ...connection })) ?? createInitialConnections()
  let reports: DemoReport[] = loaded.state?.reports.map((report) => ({ ...report })) ?? []
  let eventRegistrations: EventRegistration[] = loaded.state?.eventRegistrations.map((registration) => ({ ...registration })) ?? []
  let notificationPreferences: NotificationPreferences = { ...loaded.state?.notificationPreferences ?? defaultNotificationPreferences }
  let notifications: DemoNotification[] = loaded.state?.notifications.map((notification) => ({ ...notification })) ?? createInitialNotifications(connections, notificationPreferences)
  // OLIMPO-105: blocked people, accepted rules and feedback, kept on this device only.
  let blockedProfileIds: string[] = [...loaded.state?.blockedProfileIds ?? []]
  let rulesAcceptance: RulesAcceptance | undefined = loaded.state?.rulesAcceptance ? { ...loaded.state.rulesAcceptance } : undefined
  let feedback: FeedbackEntry[] = loaded.state?.feedback.map((entry) => ({ ...entry })) ?? []
  const isBlocked = (profileId: string) => blockedProfileIds.includes(profileId)
  let currentRoomId: string | undefined
  const findProfile = (profileId: string): Profile | undefined => profileId === currentProfile.id
    ? currentProfile
    : demoCommunityProfiles.find((candidate) => candidate.id === profileId)
  const rooms = demoTerritories.map((room) => ({ ...room, position: [...room.position] as [number, number, number] }))
  const createInitialMessages = (): Record<string, Message[]> => Object.fromEntries(rooms.map((room) => [room.id, (messageSeeds[room.id] ?? []).map((seed) => ({
    id: `${room.id}-seed-${seed.id}`,
    roomId: room.id,
    authorId: seed.authorId,
    authorName: seed.authorName,
    avatar: structuredClone(seed.avatar),
    createdAt: seed.createdAt,
    text: seed.text,
    reactions: [],
  }))]))
  let messages: Record<string, Message[]> = loaded.state?.messages ?? createInitialMessages()
  let draftsByRoom: Record<string, string> = loaded.state?.draftsByRoom ?? {}
  let savedMessages: SavedMessageReference[] = loaded.state?.savedMessages.map((reference) => ({ ...reference })) ?? []

  function currentState() {
    return { version: DEMO_STATE_VERSION, avatarId: currentProfile.avatar.id, messages, draftsByRoom, savedMessages, connections, reports, eventRegistrations, notifications, notificationPreferences, blockedProfileIds, ...(rulesAcceptance ? { rulesAcceptance } : {}), feedback }
  }

  function saveState(): DemoPersistenceStatus {
    return storage.save(currentState())
  }

  function recordEventNotification(eventId: string, action: 'registered' | 'cancelled') {
    if (!notificationPreferences.eventActivity) return
    notifications.push({
      id: createDemoId('demo-notification'),
      kind: 'event_registration',
      eventId,
      action,
      createdAt: new Date().toISOString(),
    })
    if (notifications.length > DEMO_LIMITS.notifications) notifications.shift()
  }

  // Replaces what is in memory with a validated stored state. Does not write to storage.
  function applyState(state: PersistedDemoState) {
    const avatar = demoAvatars.find((candidate) => candidate.id === state.avatarId)
    if (!avatar) throw new Error(t('O avatar do arquivo não existe nesta demonstração.'))
    currentProfile = { ...currentProfile, avatar: structuredClone(avatar) }
    messages = structuredClone(state.messages)
    draftsByRoom = structuredClone(state.draftsByRoom)
    savedMessages = structuredClone(state.savedMessages)
    connections = structuredClone(state.connections)
    reports = structuredClone(state.reports)
    eventRegistrations = structuredClone(state.eventRegistrations)
    notifications = structuredClone(state.notifications)
    notificationPreferences = structuredClone(state.notificationPreferences)
    blockedProfileIds = [...state.blockedProfileIds]
    rulesAcceptance = state.rulesAcceptance ? { ...state.rulesAcceptance } : undefined
    feedback = structuredClone(state.feedback)
  }

  // Puts the in-memory state back to a first visit. Does not write to storage.
  function restoreInitialState() {
    currentProfile = structuredClone(demoProfile)
    messages = createInitialMessages()
    draftsByRoom = {}
    savedMessages = []
    connections = createInitialConnections()
    reports = []
    eventRegistrations = []
    notificationPreferences = { ...defaultNotificationPreferences }
    blockedProfileIds = []
    rulesAcceptance = undefined
    feedback = []
    // Same as a first visit: the seeded pending invite also gets its notice.
    notifications = createInitialNotifications(connections, notificationPreferences)
  }

  // OLIMPO-103: another tab may have written since this tab last read or wrote, and its
  // 'storage' event arrives later. Adopting that state first keeps this change from erasing it.
  // Returns true when the state in memory changed.
  function adoptExternalChange(): boolean {
    const change = storage.takeExternalChange()
    if (!change) return false
    if (change.raw === null) { restoreInitialState(); return true }
    let parsed: unknown
    try { parsed = JSON.parse(change.raw) } catch { return false }
    const state = validatePersistedDemoState(parsed)
    if (!state) return false
    applyState(state)
    return true
  }

  if (!loaded.state && notifications.length > 0) storage.save(currentState(), { keepNotice: true })

  return {
    rooms: {
      listRooms: () => rooms.map((room) => ({ ...room, position: [...room.position] as [number, number, number] })),
      getRoom: (roomId) => {
        const room = rooms.find((candidate) => candidate.id === roomId)
        return room ? { ...room, position: [...room.position] as [number, number, number] } : undefined
      },
    },
    participants: {
      listByRoom: (roomId): Presence[] => {
        if (!rooms.some((room) => room.id === roomId)) return []
        const seeded = (presenceSeeds[roomId] ?? []).flatMap((person) => {
          const profile = demoCommunityProfiles.find((candidate) => candidate.id === person.profileId)
          return profile && !isBlocked(profile.id) ? [{ ...person, roomId, displayName: profile.displayName, avatar: structuredClone(profile.avatar) }] : []
        })
        const current: Presence[] = currentRoomId === roomId ? [{
          id: `presence-${currentProfile.id}-${roomId}`,
          roomId,
          profileId: currentProfile.id,
          displayName: currentProfile.displayName,
          avatar: structuredClone(currentProfile.avatar),
          role: t('Você · explorador'),
          status: 'online',
        }] : []
        return [...seeded, ...current]
      },
      joinRoom: (roomId) => {
        if (!rooms.some((room) => room.id === roomId)) throw new Error(t('A sala selecionada não existe.'))
        currentRoomId = roomId
        return {
          id: `presence-${currentProfile.id}-${roomId}`,
          roomId,
          profileId: currentProfile.id,
          displayName: currentProfile.displayName,
          avatar: structuredClone(currentProfile.avatar),
          role: t('Você · explorador'),
          status: 'online',
        }
      },
      leaveRoom: (roomId) => { if (currentRoomId === roomId) currentRoomId = undefined },
      clearCurrentPresence: () => { currentRoomId = undefined },
    },
    messages: {
      listByRoom: (roomId) => (messages[roomId] ?? []).filter((message) => !isBlocked(message.authorId)).map((message) => ({ ...message, avatar: structuredClone(message.avatar), reactions: message.reactions.map((reaction) => ({ ...reaction })) })),
      getDraft: (roomId) => draftsByRoom[roomId] ?? '',
      setDraft: (roomId, text) => {
        adoptExternalChange()
        if (!messages[roomId]) throw new Error(t('A sala selecionada não existe.'))
        if (typeof text !== 'string' || text.length > 300) throw new Error(t('O rascunho deve ter até 300 caracteres.'))
        if (text.length === 0) delete draftsByRoom[roomId]
        else draftsByRoom[roomId] = text
        saveState()
      },
      listSaved: () => savedMessages.map((reference) => ({ ...reference })),
      isSaved: (messageId) => savedMessages.some((reference) => reference.messageId === messageId),
      toggleSaved: (messageId) => {
        adoptExternalChange()
        const message = Object.values(messages).flat().find((candidate) => candidate.id === messageId)
        const index = savedMessages.findIndex((reference) => reference.messageId === messageId)
        if (index >= 0) savedMessages.splice(index, 1)
        else {
          if (!message) throw new Error(t('Esta mensagem não existe nesta demonstração.'))
          if (savedMessages.length >= DEMO_LIMITS.savedMessages) throw new Error(t('A lista chegou ao limite de 2.500 mensagens salvas. Remova alguma para salvar outra.'))
          savedMessages.push({ messageId: message.id, roomId: message.roomId })
        }
        saveState()
        return index < 0
      },
      sendToRoom: (roomId, text, replyToMessageId) => {
        adoptExternalChange()
        if (!messages[roomId]) throw new Error(t('A sala selecionada não existe.'))
        if (messages[roomId].length >= DEMO_LIMITS.messagesPerRoom) throw new Error(t('Esta sala chegou ao limite de 500 mensagens da demonstração. Seu rascunho foi mantido; exporte os dados ou reinicie a demonstração para continuar.'))
        const replySource = replyToMessageId
          ? messages[roomId].find((candidate) => candidate.id === replyToMessageId)
          : undefined
        if (replyToMessageId && !replySource) {
          throw new Error(t('A mensagem original não está disponível nesta sala; escolha outra mensagem ou cancele a resposta.'))
        }
        const message = createMessage({
          id: createDemoId('demo-message'),
          roomId,
          profile: currentProfile,
          text,
          createdAt: new Date().toISOString(),
        })
        if (replySource && replySource.id !== message.id) message.replyToMessageId = replySource.id
        else if (replySource) throw new Error(t('Uma mensagem não pode responder a si mesma.'))
        messages[roomId].push(message)
        delete draftsByRoom[roomId]
        saveState()
        return { ...message, avatar: structuredClone(message.avatar) }
      },
      editInRoom: (roomId, messageId, text) => {
        adoptExternalChange()
        if (!messages[roomId]) throw new Error(t('A sala selecionada não existe.'))
        const message = messages[roomId].find((candidate) => candidate.id === messageId)
        if (!message) throw new Error(t('Esta mensagem não existe nesta sala.'))
        if (message.roomId !== roomId) throw new Error(t('A mensagem não pertence à sala selecionada.'))
        if (message.authorId !== currentProfile.id) throw new Error(t('Somente o perfil atual pode editar as próprias mensagens.'))
        const updated = editMessageText(message, text)
        Object.assign(message, updated)
        saveState()
        return { ...message, avatar: structuredClone(message.avatar), reactions: message.reactions.map((reaction) => ({ ...reaction })) }
      },
      removeFromRoom: (roomId, messageId) => {
        adoptExternalChange()
        if (!messages[roomId]) throw new Error(t('A sala selecionada não existe.'))
        const message = messages[roomId].find((candidate) => candidate.id === messageId)
        if (!message) throw new Error(t('Esta mensagem não existe nesta sala.'))
        if (message.roomId !== roomId) throw new Error(t('A mensagem não pertence à sala selecionada.'))
        if (message.authorId !== currentProfile.id) throw new Error(t('Somente o perfil atual pode remover as próprias mensagens.'))
        if (!message.deleted) {
          message.text = 'Esta mensagem foi removida pelo autor.'
          message.deleted = true
          saveState()
        }
        return { ...message, avatar: structuredClone(message.avatar), reactions: message.reactions.map((reaction) => ({ ...reaction })) }
      },
      toggleReaction: (messageId, emoji) => {
        adoptExternalChange()
        if (!messageReactionEmojis.includes(emoji)) throw new Error(t('Selecione uma reação disponível nesta demonstração.'))
        const message = Object.values(messages).flat().find((candidate) => candidate.id === messageId)
        if (!message) throw new Error(t('Esta mensagem não existe nesta demonstração.'))
        const current = message.reactions.find((reaction) => reaction.profileId === currentProfile.id)
        message.reactions = current?.emoji === emoji
          ? []
          : [{ profileId: currentProfile.id, emoji }]
        saveState()
        return { ...message, avatar: structuredClone(message.avatar), reactions: message.reactions.map((reaction) => ({ ...reaction })) }
      },
    },
    profile: {
      getCurrent: () => structuredClone(currentProfile),
      getProfile: (profileId) => {
        const profile = findProfile(profileId)
        return profile ? structuredClone(profile) : undefined
      },
      listCommunity: () => demoCommunityProfiles.filter((candidate) => candidate.id !== currentProfile.id).map((profile) => structuredClone(profile)),
      updateAvatar: (avatarId) => {
        adoptExternalChange()
        const avatar: Avatar | undefined = demoAvatars.find((candidate) => candidate.id === avatarId)
        if (!avatar) throw new Error(t('O avatar selecionado não existe.'))
        currentProfile = { ...currentProfile, avatar: structuredClone(avatar) }
        saveState()
        return structuredClone(currentProfile)
      },
    },
    connections: {
      listConnections: () => connections.map((connection) => ({ ...connection })),
      listForProfile: (profileId) => connections.filter((connection) => connection.fromProfileId === profileId || connection.toProfileId === profileId).map((connection) => ({ ...connection })),
      requestConnection: (toProfileId) => {
        adoptExternalChange()
        if (!findProfile(toProfileId)) throw new Error(t('O perfil de destino não existe na demonstração.'))
        if (toProfileId === currentProfile.id) throw new Error(t('Você já está vendo o seu perfil.'))
        if (hasPendingConnection(connections, currentProfile.id, toProfileId)) throw new Error(t('Este pedido demonstrativo já foi enviado.'))
        if (findConnectionBetween(connections, currentProfile.id, toProfileId)?.status === 'accepted') throw new Error(t('Vocês já são conexões.'))
        const connection = createConnection({
          // Random like message/report ids: a count-based id could repeat one from imported data,
          // and duplicate ids make the whole persisted state invalid on the next load.
          id: createDemoId('demo-connection'),
          fromProfileId: currentProfile.id,
          toProfileId,
          createdAt: new Date().toISOString(),
        })
        if (connections.length >= DEMO_LIMITS.connections) {
          // Cancelled invites are not shown anywhere; drop the oldest one to make room.
          const stale = connections.findIndex((candidate) => candidate.status === 'cancelled')
          if (stale < 0) throw new Error(t('A demonstração chegou ao limite de 200 convites. Exporte os dados ou reinicie para continuar.'))
          const [removed] = connections.splice(stale, 1)
          notifications = notifications.filter((notification) => notification.kind !== 'connection_invite' || notification.connectionId !== removed.id)
        }
        connections.push(connection)
        saveState()
        return { ...connection }
      },
      respondToInvite: (inviteId, recipientProfileId, decision) => {
        adoptExternalChange()
        const index = connections.findIndex((connection) => connection.id === inviteId)
        if (index < 0) throw new Error(t('Este convite não existe na demonstração.'))
        if (!findProfile(recipientProfileId)) throw new Error(t('O perfil destinatário não existe na demonstração.'))
        const updated = respondToConnection(connections[index], recipientProfileId, decision)
        connections[index] = updated
        saveState()
        return { ...updated }
      },
      cancelInvite: (inviteId, senderProfileId) => {
        adoptExternalChange()
        const index = connections.findIndex((connection) => connection.id === inviteId)
        if (index < 0) throw new Error(t('Este convite não existe na demonstração.'))
        const updated = cancelConnection(connections[index], senderProfileId)
        connections[index] = updated
        saveState()
        return { ...updated }
      },
    },
    reports: {
      hasReport: (targetType, targetId) => reports.some((report) => report.targetType === targetType && report.targetId === targetId),
      submit: (input) => {
        adoptExternalChange()
        if (reports.some((report) => report.targetType === input.targetType && report.targetId === input.targetId)) {
          throw new Error(t('Este item já foi sinalizado nesta demonstração.'))
        }
        if (input.targetType === 'profile') {
          if (!findProfile(input.targetId) || input.targetId === currentProfile.id) throw new Error(t('Este perfil não pode ser sinalizado na demonstração.'))
        } else if (!rooms.some((room) => messages[room.id]?.some((message) => message.id === input.targetId))) {
          throw new Error(t('Esta mensagem não existe na demonstração.'))
        }
        if (reports.length >= DEMO_LIMITS.reports) throw new Error(t('A demonstração chegou ao limite de registros de sinalização.'))
        const report = createDemoReport({ ...input, id: createDemoId('demo-report'), createdAt: new Date().toISOString() })
        reports.push(report)
        saveState()
        return { ...report }
      },
    },
    gamification: {
      getProgress: (profileId) => profileId === currentProfile.id ? { ...currentProfile.gamification, badges: [...currentProfile.gamification.badges] } : undefined,
    },
    events: {
      listEvents: (territoryId?: TerritoryId) => demoEvents
        .filter((event) => !territoryId || event.territoryId === territoryId)
        .map((event) => ({
          ...event,
          participantCount: event.participantCount + eventRegistrations.filter((registration) => registration.eventId === event.id).length,
        })),
      isRegistered: (eventId, profileId) => eventRegistrations.some((registration) => registration.eventId === eventId && registration.profileId === profileId),
      register: (eventId, profileId) => {
        adoptExternalChange()
        const event = demoEvents.find((candidate) => candidate.id === eventId)
        if (!event) throw new Error(t('Este encontro nao existe nesta demonstracao.'))
        if (profileId !== currentProfile.id) throw new Error(t('Somente o participante atual pode se inscrever nesta demonstracao.'))
        if (hasEventStarted(event, now())) throw new Error(t('Este encontro já começou e não aceita novas inscrições.'))
        if (eventRegistrations.some((registration) => registration.eventId === eventId && registration.profileId === profileId)) {
          throw new Error(t('A inscricao neste encontro ja esta ativa.'))
        }
        const registration = createEventRegistration(event, profileId)
        eventRegistrations.push(registration)
        recordEventNotification(eventId, 'registered')
        saveState()
        return { ...registration }
      },
      cancelRegistration: (eventId, profileId) => {
        adoptExternalChange()
        if (profileId !== currentProfile.id) throw new Error(t('Somente o participante atual pode cancelar esta inscricao.'))
        const index = eventRegistrations.findIndex((registration) => registration.eventId === eventId && registration.profileId === profileId)
        if (index < 0) throw new Error(t('Esta inscricao demonstrativa nao esta ativa.'))
        eventRegistrations.splice(index, 1)
        recordEventNotification(eventId, 'cancelled')
        saveState()
      },
    },
    notifications: {
      list: () => [...notifications].sort((first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt)).map((notification) => ({ ...notification })),
      unreadCount: () => notifications.filter((notification) => !notification.readAt).length,
      getPreferences: () => ({ ...notificationPreferences }),
      setPreference: (key, enabled) => {
        adoptExternalChange()
        notificationPreferences = { ...notificationPreferences, [key]: enabled }
        if (!enabled) notifications = notifications.filter((notification) => notificationPreferenceEnabled(notificationPreferences, notification.kind))
        saveState()
        return { ...notificationPreferences }
      },
      markAsRead: (notificationId) => {
        adoptExternalChange()
        const index = notifications.findIndex((notification) => notification.id === notificationId)
        if (index < 0) throw new Error(t('Esta notificacao demonstrativa nao existe.'))
        if (!notifications[index].readAt) {
          notifications[index] = markNotificationRead(notifications[index], new Date().toISOString())
          saveState()
        }
        return { ...notifications[index] }
      },
      markAllAsRead: () => {
        adoptExternalChange()
        const unread = notifications.filter((notification) => !notification.readAt).length
        if (unread === 0) return 0
        notifications = markNotificationsRead(notifications, new Date().toISOString())
        saveState()
        return unread
      },
    },
    safety: {
      listBlocked: () => [...blockedProfileIds],
      isBlocked: (profileId) => isBlocked(profileId),
      block: (profileId) => {
        adoptExternalChange()
        if (profileId === currentProfile.id || !demoCommunityProfiles.some((candidate) => candidate.id === profileId)) throw new Error(t('Este perfil não pode ser bloqueado.'))
        if (isBlocked(profileId)) return
        blockedProfileIds = [...blockedProfileIds, profileId]
        saveState()
      },
      unblock: (profileId) => {
        adoptExternalChange()
        if (!isBlocked(profileId)) return
        blockedProfileIds = blockedProfileIds.filter((id) => id !== profileId)
        saveState()
      },
      hasAcceptedRules: () => (rulesAcceptance?.version ?? 0) >= COMMUNITY_RULES_VERSION,
      acceptRules: () => {
        adoptExternalChange()
        rulesAcceptance = { version: COMMUNITY_RULES_VERSION, acceptedAt: new Date().toISOString() }
        saveState()
      },
      listFeedback: () => feedback.map((entry) => ({ ...entry })),
      sendFeedback: (kind, text) => {
        adoptExternalChange()
        const trimmed = typeof text === 'string' ? text.trim() : ''
        if (!['suggestion', 'problem', 'safety'].includes(kind)) throw new Error(t('Escolha o tipo de mensagem.'))
        if (!trimmed) throw new Error(t('Escreva o que você quer contar.'))
        if (trimmed.length > DEMO_LIMITS.feedbackText) throw new Error(t('O texto deve ter até {feedbackText} caracteres.', { feedbackText: DEMO_LIMITS.feedbackText }))
        if (feedback.length >= DEMO_LIMITS.feedback) throw new Error(t('A demonstração chegou ao limite de mensagens de feedback.'))
        const entry: FeedbackEntry = { id: createDemoId('demo-feedback'), kind, text: trimmed, createdAt: new Date().toISOString() }
        feedback.push(entry)
        saveState()
        return { ...entry }
      },
    },
    demoState: {
      getStatus: () => storage.getStatus(),
      getBackup: () => storage.getBackup(),
      exportData: () => createDemoExportDocument(currentState()),
      importData: (value) => {
        const { state } = validateDemoImportDocument(value)
        applyState(state)
        currentRoomId = undefined
        return saveState()
      },
      // Another tab changed the stored data: adopt it so this tab does not overwrite it later.
      // The event's value can be older than what is stored now (this tab may have adopted and
      // written since), so the current stored value is read instead of trusting the event.
      syncExternalChange: () => adoptExternalChange(),
      reset: () => {
        storage.reset()
        currentRoomId = undefined
        restoreInitialState()
        saveState()
        return storage.getStatus()
      },
    },
  }
}

function createInitialConnections(): Connection[] {
  return [
    { id: 'demo-invite-lia', fromProfileId: 'lia', toProfileId: demoProfile.id, status: 'pending', createdAt: '2026-10-24T10:35:00.000Z' },
    { id: 'demo-connection-caio', fromProfileId: demoProfile.id, toProfileId: 'caio', status: 'accepted', createdAt: '2026-10-23T14:20:00.000Z' },
  ]
}

function createInitialNotifications(connections: Connection[], preferences: NotificationPreferences): DemoNotification[] {
  return preferences.connectionInvites ? connections.flatMap((connection): DemoNotification[] => connection.status === 'pending' && connection.toProfileId === demoProfile.id
    ? [{ id: `invite-${connection.id}`, kind: 'connection_invite', connectionId: connection.id, profileId: connection.fromProfileId, createdAt: connection.createdAt }]
    : []) : []
}
