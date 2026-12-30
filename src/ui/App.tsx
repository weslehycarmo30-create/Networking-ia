import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type ErrorInfo, type FormEvent, type ReactNode } from 'react'
import { applySuggestionToDraft } from './draft-actions'
import { guide } from '../data/territories'
import { demoAvatars } from '../data/demo'
import { findConnectionBetween } from '../domain/rules'
import { searchRoomMessages, wrapResultIndex } from '../domain/text-search'
import type { Connection, Message, MessageReactionEmoji, Profile, ReportReason, ReportTargetType, TerritoryRoom } from '../domain/models'
import { createDemoServices } from '../services/demo'
import CommunityRules from './CommunityRules'
import SafetyCenter from './SafetyCenter'
import { backAction, navigateToTerritory, type NavigationState } from '../navigation/routes'
import ProfilePicker from './ProfilePicker'
import MemberDiscovery, { type MemberDiscoveryFilters } from './MemberDiscovery'
import ReportDialog from './ReportDialog'
import { focusAfterRulesAccepted, hasCoarsePointer } from './rules-focus'
import CommunityEvents from './CommunityEvents'
import ConversationSuggestions from './ConversationSuggestions'
import MessageReactionControls from './MessageReactionControls'
import NotificationCenter from './NotificationCenter'
import { DEMO_STORAGE_KEY, MAX_DEMO_IMPORT_BYTES, parseDemoImportText, type DemoImportSummary } from '../services/demo-storage'
import { changeLocale, getLocale, localeNames, locales, t, translateKnown, type Locale } from '../i18n/index'

const loadCity3D = () => import('../scenes/City3D')
const City3D = lazy(loadCity3D)
// The 3D scene stays on demand (D-08), but its ~230 kB download can start when the pointer or
// keyboard focus reaches "Explorar 3D", a moment before the click. A failed prefetch is ignored:
// the click loads it again and the existing scene fallback handles a real failure.
let city3DPrefetched = false
function prefetchCity3D() {
  if (city3DPrefetched) return
  city3DPrefetched = true
  loadCity3D().catch(() => { city3DPrefetched = false })
}
const plazaGuideSteps = [
  { title: t('Escolha um território'), text: t('Selecione um dos seis territórios no mapa ou nos cartões e use “Entrar na sala”. Perfis, mensagens e contagens são fictícios e locais.') },
  { title: t('Escolha a visualização'), text: t('O mapa 2D está pronto para explorar. Se quiser, use “Explorar 3D · opcional” e volte ao mapa 2D pelo mesmo controle de visualização.') },
  { title: t('Encontre outros caminhos'), text: t('“Descobrir membros” e “Encontros da comunidade” ficam nesta Praça. Meu perfil e Notificações ficam no cabeçalho.') },
]

class SceneBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(_error: Error, _info: ErrorInfo) { this.props.onFailure() }
  render() { return this.state.failed ? null : this.props.children }
}

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    if (!context) return false
    try { context.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* Capability was already established by context creation. */ }
    return true
  } catch { return false }
}

type SceneFailureReason = 'render-error' | 'context-lost' | 'performance'

const sceneFailureMessages: Record<SceneFailureReason, string> = {
  'render-error': t('A inicialização ou renderização 3D falhou. O mapa 2D continua disponível; você pode tentar o 3D novamente.'),
  'context-lost': t('O contexto WebGL foi perdido durante a cena. O mapa 2D continua disponível; você pode tentar o 3D novamente.'),
  performance: t('A cena 3D foi pausada após desempenho abaixo do limite. O mapa 2D continua disponível; tente novamente quando quiser.'),
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}

// OLIMPO-106: the opening messages of each room are stored in Portuguese; they are shown in the
// interface language. Messages people write are shown as written.
const messageText = (message: { id: string; text: string }) => message.id.includes('-seed-') ? translateKnown(message.text) : message.text

// `account` exists only in the pilot build (OLIMPO-112): the panel of the signed-in person's account.
export default function App({ account }: { account?: ReactNode }) {
  const [services] = useState(createDemoServices)
  const [, setRevision] = useState(0)
  useEffect(() => {
    // Fires only for changes made by other tabs of this browser.
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage || (event.key !== null && event.key !== DEMO_STORAGE_KEY)) return
      if (services.demoState.syncExternalChange(event.key === null ? null : event.newValue)) setRevision((revision) => revision + 1)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [services])
  const [nav, setNav] = useState<NavigationState>({ screen: 'landing' })
  const androidBack = useRef<() => boolean>(() => false)
  useEffect(() => {
    const target = window as Window & { olimpoBack?: () => boolean }
    target.olimpoBack = () => androidBack.current()
    return () => { delete target.olimpoBack }
  }, [])
  const [profileReturnTo, setProfileReturnTo] = useState<NavigationState>({ screen: 'city' })
  const [discoveryReturnTo, setDiscoveryReturnTo] = useState<NavigationState>({ screen: 'city' })
  const [discoveryFilters, setDiscoveryFilters] = useState<MemberDiscoveryFilters>({ query: '', interest: '', territoryId: '' })
  const [selectedProfileId, setSelectedProfileId] = useState('')
  const [view, setView] = useState<'2d' | '3d'>('2d')
  const [plazaGuideStep, setPlazaGuideStep] = useState<number | null>(null)
  const [plazaGuideCompleted, setPlazaGuideCompleted] = useState(() => {
    try { return window.sessionStorage.getItem('olimpo-plaza-guide-completed') === '1' } catch { return false }
  })
  const [showEvents, setShowEvents] = useState(false)
  const [focusEventId, setFocusEventId] = useState('')
  const pendingSavedMessageId = useRef<string | null>(null)
  const [mapSelectedId, setMapSelectedId] = useState('athena')
  // `webgl` tracks capability only; recoverable scene failures live separately below.
  const [webgl, setWebgl] = useState(true)
  const [sceneFailure, setSceneFailure] = useState<SceneFailureReason | null>(null)
  const [sceneAttempt, setSceneAttempt] = useState(0)
  const [draft, setDraft] = useState('')
  const [replyToMessageId, setReplyToMessageId] = useState<Message['id'] | null>(null)
  const [editingMessageId, setEditingMessageId] = useState<Message['id'] | null>(null)
  const [editingText, setEditingText] = useState('')
  const [messageSearchOpen, setMessageSearchOpen] = useState(false)
  const [messageSearchQuery, setMessageSearchQuery] = useState('')
  const [messageSearchResultIndex, setMessageSearchResultIndex] = useState(0)
  const [messageSearchAnnouncement, setMessageSearchAnnouncement] = useState('')
  const [highlightedSearchMessageId, setHighlightedSearchMessageId] = useState<Message['id'] | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string; tone: 'success' | 'warning' | 'error' } | null>(null)
  const [reportTarget, setReportTarget] = useState<{ targetType: ReportTargetType; targetId: string; itemLabel: string } | null>(null)
  const [importSelection, setImportSelection] = useState<{ fileName: string; payload: unknown; summary: DemoImportSummary } | null>(null)
  const [importError, setImportError] = useState('')
  const reportTrigger = useRef<HTMLButtonElement | null>(null)
  const importFileInput = useRef<HTMLInputElement | null>(null)
  const messageInput = useRef<HTMLInputElement | null>(null)
  const messageSearchInput = useRef<HTMLInputElement | null>(null)
  const messageSearchTrigger = useRef<HTMLButtonElement | null>(null)
  const replyTrigger = useRef<HTMLButtonElement | null>(null)
  const editTrigger = useRef<HTMLButtonElement | null>(null)
  const editInput = useRef<HTMLTextAreaElement | null>(null)
  const plazaGuideTrigger = useRef<HTMLButtonElement | null>(null)
  const view3DButton = useRef<HTMLButtonElement | null>(null)
  const webglRetryButton = useRef<HTMLButtonElement | null>(null)
  const sceneRetryButton = useRef<HTMLButtonElement | null>(null)
  const lastFocusedElement = useRef<Element | null>(null)
  useEffect(() => {
    const track = (event: FocusEvent) => { lastFocusedElement.current = event.target instanceof Element ? event.target : null }
    document.addEventListener('focusin', track)
    return () => document.removeEventListener('focusin', track)
  }, [])
  const profileFocusOrigin = useRef<HTMLElement | null>(null)
  const pendingRouteFocus = useRef<HTMLElement | null>(null)
  const pendingRouteFocusSelector = useRef<string | null>(null)
  const profileReturnFocusSelector = useRef<string | null>(null)
  const previousRouteKey = useRef('')
  const toastDismiss = useRef<HTMLButtonElement | null>(null)
  const toastOrigin = useRef<HTMLElement | null>(null)
  const toastSequence = useRef(0)

  const rooms = services.rooms.listRooms()
  const active = services.rooms.getRoom(nav.territoryId ?? '') ?? rooms[0]
  const mapSelected = services.rooms.getRoom(mapSelectedId) ?? rooms[0]
  const profile = services.profile.getCurrent()
  const communityProfiles = services.profile.listCommunity()
  // OLIMPO-105: blocked people leave the lists of people and the member search.
  const visibleCommunityProfiles = communityProfiles.filter((person) => !services.safety.isBlocked(person.id))
  const viewedIsBlocked = services.safety.isBlocked(nav.profileId ?? '')
  const viewedProfile = nav.profileId ? services.profile.getProfile(nav.profileId) ?? profile : profile
  const isOwnProfile = viewedProfile.id === profile.id
  const ownProfileIsCurrent = nav.screen === 'profile' && isOwnProfile
  const plazaIsCurrent = nav.screen === 'city' || nav.screen === 'room' || nav.screen === 'discover' || (nav.screen === 'profile' && !isOwnProfile)
  const avatar = profile.avatar.emoji
  const messages = services.messages.listByRoom(active.id)
  const messageSearchResults = searchRoomMessages(messages.map((message) => ({ ...message, text: messageText(message) })), messageSearchQuery)
  const replyTarget = replyToMessageId ? messages.find((message) => message.id === replyToMessageId) : undefined
  const savedReferences = services.messages.listSaved()
  const participants = services.participants.listByRoom(active.id)
  const allConnections = services.connections.listConnections()
  const profileConnections = services.connections.listForProfile(profile.id)
  const incomingInvites = profileConnections.filter((connection) => connection.status === 'pending' && connection.toProfileId === profile.id)
  const outgoingInvites = profileConnections.filter((connection) => connection.status === 'pending' && connection.fromProfileId === profile.id)
  const acceptedConnections = profileConnections.filter((connection) => connection.status === 'accepted')
  const viewedConnection = isOwnProfile ? undefined : findConnectionBetween(allConnections, profile.id, viewedProfile.id)
  const incomingOnViewedProfile = viewedConnection?.status === 'pending' && viewedConnection.toProfileId === profile.id
  const outgoingFromCurrentProfile = viewedConnection?.status === 'pending' && viewedConnection.fromProfileId === profile.id
  const viewedProgress = isOwnProfile ? services.gamification.getProgress(profile.id) : viewedProfile.gamification
  const persistenceStatus = services.demoState.getStatus()
  const simulatedPresences = rooms.reduce((total, room) => total + services.participants.listByRoom(room.id).length, 0)
  const routeKey = `${nav.screen}:${nav.territoryId ?? ''}:${nav.profileId ?? ''}`

  const refreshServices = () => setRevision((revision) => revision + 1)
  useLayoutEffect(() => {
    setDraft(services.messages.getDraft(active.id))
    setReplyToMessageId(null)
    setEditingMessageId(null)
    setEditingText('')
    setMessageSearchOpen(false)
    setMessageSearchQuery('')
    setMessageSearchResultIndex(0)
    setMessageSearchAnnouncement('')
    setHighlightedSearchMessageId(null)
  }, [active.id, nav.screen, services])

  useEffect(() => {
    if (!highlightedSearchMessageId || nav.screen !== 'room') return
    const target = document.getElementById(`message-${highlightedSearchMessageId}`)
    target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
  }, [highlightedSearchMessageId, nav.screen, messages.length])
  const goCity = () => {
    if (nav.screen === 'room') services.participants.leaveRoom(nav.territoryId ?? '')
    else services.participants.clearCurrentPresence()
    const available = hasWebGL()
    setWebgl(available)
    if (!available) setSceneFailure(null)
    setNav({ screen: 'city' })
  }
  const goRoom = (room: TerritoryRoom) => {
    services.participants.joinRoom(room.id)
    setMapSelectedId(room.id)
    setNav(navigateToTerritory(room))
  }
  const goSaved = () => {
    services.participants.clearCurrentPresence()
    setNav({ screen: 'saved' })
  }
  const openSavedMessage = (roomId: string, messageId: string) => {
    const room = services.rooms.getRoom(roomId)
    if (!room || !services.messages.listByRoom(roomId).some((message) => message.id === messageId)) return
    pendingSavedMessageId.current = messageId
    services.participants.joinRoom(roomId)
    setMapSelectedId(roomId)
    setNav(navigateToTerritory(room))
  }
  const goDiscovery = () => {
    setDiscoveryReturnTo(nav)
    services.participants.clearCurrentPresence()
    setNav({ screen: 'discover' })
  }
  const closeDiscovery = () => {
    pendingRouteFocus.current = null
    pendingRouteFocusSelector.current = discoveryReturnTo.screen === 'profile' ? '#profile-discovery-link' : discoveryReturnTo.screen === 'city' ? '#city-discovery-link' : discoveryReturnTo.screen === 'room' ? '.room-page > .room-back' : null
    setNav(discoveryReturnTo)
  }
  const openEvent = (eventId: string) => {
    goCity()
    setShowEvents(true)
    setFocusEventId(eventId)
  }
  const enterCity = () => {
    const available = hasWebGL()
    setWebgl(available)
    if (!available) setSceneFailure(null)
    if (!plazaGuideCompleted) setPlazaGuideStep(0)
    setNav({ screen: 'city' })
  }
  const closePlazaGuide = () => {
    setPlazaGuideStep(null)
    setPlazaGuideCompleted(true)
    try { window.sessionStorage.setItem('olimpo-plaza-guide-completed', '1') } catch { /* Session storage can be unavailable. */ }
    window.requestAnimationFrame(() => plazaGuideTrigger.current?.focus({ preventScroll: true }))
  }
  // A scene failure unmounts the 3D map; if keyboard focus was inside it (camera, territory or
  // profile controls), move it to the retry action instead of letting it fall to <body>.
  // On the error-boundary path React has already removed the scene when this runs, so a
  // last-focused element that is now detached while <body> holds focus counts as "in the scene".
  const failScene = (reason: SceneFailureReason) => {
    const active = document.activeElement
    const previous = lastFocusedElement.current
    const focusDropped = (!active || active === document.body) && previous !== null && !previous.isConnected
    const focusWasInScene = (active instanceof HTMLElement && Boolean(active.closest('.city-map-3d'))) || focusDropped
    setView('2d')
    setSceneFailure(reason)
    if (focusWasInScene) window.requestAnimationFrame(() => sceneRetryButton.current?.focus({ preventScroll: true }))
  }
  // The 3D toggle becomes disabled and the retry note mounts/unmounts with WebGL availability;
  // move keyboard focus to the control that remains usable instead of letting it fall to <body>.
  const retryWebGLCheck = () => {
    const available = hasWebGL()
    setWebgl(available)
    if (available) {
      setSceneFailure(null)
      window.requestAnimationFrame(() => view3DButton.current?.focus({ preventScroll: true }))
    }
  }
  const request3D = () => {
    const available = hasWebGL()
    setWebgl(available)
    if (!available) {
      setSceneFailure(null)
      setView('2d')
      window.requestAnimationFrame(() => webglRetryButton.current?.focus({ preventScroll: true }))
      return
    }
    // Clearing the failure unmounts the note that holds "Tentar 3D novamente"; keep focus on the view toggle.
    const retryHadFocus = document.activeElement === sceneRetryButton.current
    setSceneFailure(null)
    setSceneAttempt((attempt) => attempt + 1)
    setView('3d')
    if (retryHadFocus) window.requestAnimationFrame(() => view3DButton.current?.focus({ preventScroll: true }))
  }

  function openProfile(profileId: string, returnFocusSelector?: string) {
    if (nav.screen !== 'profile') {
      profileFocusOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setProfileReturnTo(nav)
      profileReturnFocusSelector.current = returnFocusSelector ?? (nav.screen === 'discover' ? '#member-profile-' + profileId : nav.screen === 'room' ? '#room-participant-' + profileId : '#nav-plaza')
    }
    setSelectedProfileId(profileId)
    setNav(profileId === profile.id ? { screen: 'profile' } : { screen: 'profile', profileId })
  }

  function closeProfile() {
    pendingRouteFocus.current = profileFocusOrigin.current
    pendingRouteFocusSelector.current = profileReturnFocusSelector.current
    profileReturnFocusSelector.current = null
    profileFocusOrigin.current = null
    if (profileReturnTo.screen === 'room' && profileReturnTo.territoryId) services.participants.joinRoom(profileReturnTo.territoryId)
    setNav(profileReturnTo)
    setSelectedProfileId('')
  }

  const profileReturnLabel = profileReturnTo.screen === 'discover'
    ? t('Voltar à Ágora de Hermes')
    : profileReturnTo.screen === 'room'
      ? t('Voltar à sala {name}', { name: services.rooms.getRoom(profileReturnTo.territoryId ?? '')?.name ?? '' })
      : profileReturnTo.screen === 'city' && showEvents
        ? t('Voltar aos encontros da comunidade')
      : t('Voltar à Praça Central')
  const discoveryReturnLabel = discoveryReturnTo.screen === 'profile'
    ? t('Voltar ao meu perfil demonstrativo')
    : t('Voltar à Praça Central')

  function showFeedback(message: string, tone: 'success' | 'warning' | 'error' = 'success') {
    if (!toast) toastOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setToast({ id: ++toastSequence.current, message, tone })
  }

  function dismissFeedback() {
    const origin = toastOrigin.current
    setToast(null)
    toastOrigin.current = null
    if (origin?.isConnected) window.requestAnimationFrame(() => origin.focus({ preventScroll: true }))
  }

  useEffect(() => {
    if (!toast || toast.tone === 'error') return
    const currentId = toast.id
    const duration = toast.tone === 'warning' ? 9000 : 7000
    const timer = window.setTimeout(() => {
      if (document.activeElement === toastDismiss.current) return
      setToast((current) => current?.id === currentId ? null : current)
    }, duration)
    return () => window.clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    if (!focusEventId || nav.screen !== 'city' || !showEvents) return
    const frame = window.requestAnimationFrame(() => {
      const eventCard = document.getElementById(`community-event-${focusEventId}`)
      if (eventCard) {
        eventCard.focus({ preventScroll: true })
        eventCard.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
      }
      setFocusEventId('')
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focusEventId, nav.screen, showEvents])
  useEffect(() => {
    if (!reportTarget && reportTrigger.current) {
      reportTrigger.current.focus()
      reportTrigger.current = null
    }
  }, [reportTarget])

  useEffect(() => {
    const previousRoute = previousRouteKey.current
    previousRouteKey.current = routeKey
    if (!previousRoute || previousRoute === routeKey || (nav.screen === 'city' && focusEventId)) return
    const frame = window.requestAnimationFrame(() => {
      const returnTarget = pendingRouteFocus.current
      const explicitTargetSelector = pendingRouteFocusSelector.current
      pendingRouteFocusSelector.current = null
      pendingRouteFocus.current = null
      if (returnTarget?.isConnected) {
        returnTarget.focus()
        return
      }
      const targetSelector = explicitTargetSelector
      const restoredControl = targetSelector ? document.querySelector<HTMLElement>(targetSelector) : null
      if (restoredControl) {
        restoredControl.focus({ preventScroll: true })
        return
      }
      const heading = document.querySelector<HTMLElement>('.app-shell main h1')
      if (heading) {
        heading.tabIndex = -1
        heading.focus()
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [routeKey])

  useEffect(() => {
    if (nav.screen !== 'room' || !pendingSavedMessageId.current) return
    const messageId = pendingSavedMessageId.current
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`message-${messageId}`)
      if (target) {
        target.focus({ preventScroll: true })
        target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
      }
      pendingSavedMessageId.current = null
    })
    return () => window.cancelAnimationFrame(frame)
  }, [routeKey, nav.screen, messages.length])

  function openReportDialog(targetType: ReportTargetType, targetId: string, itemLabel: string, trigger: HTMLButtonElement) {
    if (services.reports.hasReport(targetType, targetId)) {
      showFeedback(t('Este item já foi sinalizado nesta demonstração local.'), 'warning')
      return
    }
    reportTrigger.current = trigger
    setReportTarget({ targetType, targetId, itemLabel })
  }

  function blockPerson(profileId: string, displayName: string) {
    try {
      services.safety.block(profileId)
      refreshServices()
      showFeedback(t('{displayName} foi bloqueado neste aparelho. Mensagens e perfil somem das conversas e listas; desfaça em Meu perfil › Pessoas bloqueadas.', { displayName: displayName }))
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : t('Não foi possível bloquear este perfil.'), 'error')
    }
  }

  function unblockPerson(profileId: string, displayName: string) {
    services.safety.unblock(profileId)
    refreshServices()
    showFeedback(t('{displayName} foi desbloqueado.', { displayName: displayName }))
  }

  function acceptCommunityRules() {
    services.safety.acceptRules()
    refreshServices()
    showFeedback(t('Regras aceitas. Você já pode conversar.'))
    window.requestAnimationFrame(() => {
      if (focusAfterRulesAccepted(hasCoarsePointer()) === 'message') { messageInput.current?.focus(); return }
      const heading = document.querySelector<HTMLElement>('.room-heading h1')
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }) }
    })
  }

  function submitDemoReport(reason: ReportReason, note: string) {
    if (!reportTarget) return
    try {
      services.reports.submit({ ...reportTarget, reason, note })
      const persistence = services.demoState.getStatus()
      setReportTarget(null)
      refreshServices()
      showFeedback(persistence.persistent
        ? t('Registro demonstrativo salvo somente neste navegador. Não foi enviado nem recebido por moderadores; nenhuma ação real de moderação foi tomada.')
        : t('Registro demonstrativo mantido somente nesta sessão. Não foi enviado nem recebido por moderadores; nenhuma ação real de moderação foi tomada.'))
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : t('Não foi possível registrar esta simulação.'), 'error')
    }
  }

  function sendMessage(event: FormEvent) {
    event.preventDefault()
    try { services.messages.sendToRoom(active.id, draft, replyToMessageId ?? undefined); setDraft(''); setReplyToMessageId(null); refreshServices() }
    catch (error) { showFeedback(error instanceof Error ? error.message : t('Não foi possível enviar a mensagem.'), 'error') }
  }

  function beginMessageEdit(message: Message, trigger: HTMLButtonElement) {
    if (message.roomId !== active.id || message.authorId !== profile.id || message.deleted) return
    editTrigger.current = trigger
    setEditingMessageId(message.id)
    setEditingText(message.text)
    window.requestAnimationFrame(() => editInput.current?.focus({ preventScroll: true }))
  }

  function cancelMessageEdit() {
    setEditingMessageId(null)
    setEditingText('')
    window.requestAnimationFrame(() => editTrigger.current?.focus({ preventScroll: true }))
  }

  function saveMessageEdit(event: FormEvent, message: Message) {
    event.preventDefault()
    try {
      services.messages.editInRoom(active.id, message.id, editingText)
      setEditingMessageId(null)
      setEditingText('')
      refreshServices()
      showFeedback(services.demoState.getStatus().persistent
        ? t('Mensagem fictícia editada somente neste navegador.')
        : t('Mensagem fictícia editada somente nesta sessão local.'))
      window.requestAnimationFrame(() => document.getElementById(`message-${message.id}`)?.focus({ preventScroll: true }))
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : t('Não foi possível editar a mensagem.'), 'error')
    }
  }

  function removeOwnMessage(message: Message) {
    if (message.roomId !== active.id || message.authorId !== profile.id || message.deleted) return
    if (!window.confirm(t('Remover esta mensagem fictícia? Respostas, reações, salvos e denúncias serão preservados com uma indicação de mensagem removida.'))) return
    try {
      services.messages.removeFromRoom(active.id, message.id)
      if (editingMessageId === message.id) { setEditingMessageId(null); setEditingText('') }
      refreshServices()
      showFeedback(services.demoState.getStatus().persistent
        ? t('Mensagem marcada como removida neste navegador.')
        : t('Mensagem marcada como removida nesta sessão local.'))
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : t('Não foi possível remover a mensagem.'), 'error')
    }
  }

  function openMessageSearch() {
    setMessageSearchOpen(true)
    window.requestAnimationFrame(() => messageSearchInput.current?.focus({ preventScroll: true }))
  }

  function closeMessageSearch() {
    setMessageSearchOpen(false)
    setMessageSearchQuery('')
    setMessageSearchResultIndex(0)
    setMessageSearchAnnouncement('')
    setHighlightedSearchMessageId(null)
    window.requestAnimationFrame(() => messageSearchTrigger.current?.focus({ preventScroll: true }))
  }

  function clearMessageSearch() {
    setMessageSearchQuery('')
    setMessageSearchResultIndex(0)
    setMessageSearchAnnouncement(t('Busca limpa. O histórico e o rascunho foram mantidos.'))
    setHighlightedSearchMessageId(null)
    window.requestAnimationFrame(() => messageSearchInput.current?.focus({ preventScroll: true }))
  }

  function goToMessageSearchResult(index: number) {
    if (messageSearchResults.length === 0) {
      setMessageSearchAnnouncement(t('Nenhuma mensagem corresponde à busca nesta sala.'))
      setHighlightedSearchMessageId(null)
      return
    }
    const resultIndex = wrapResultIndex(index, messageSearchResults.length)
    const message = messageSearchResults[resultIndex]
    setMessageSearchResultIndex(resultIndex)
    setHighlightedSearchMessageId(message.id)
    setMessageSearchAnnouncement(t('Resultado {value} de {count} na sala {name}.', { value: resultIndex + 1, count: messageSearchResults.length, name: active.name }))
  }

  function submitMessageSearch(event: FormEvent) {
    event.preventDefault()
    goToMessageSearchResult(messageSearchResultIndex)
  }

  function beginMessageReply(message: Message, trigger: HTMLButtonElement) {
    if (!messages.some((candidate) => candidate.id === message.id && candidate.roomId === active.id)) return
    replyTrigger.current = trigger
    setReplyToMessageId(message.id)
    window.requestAnimationFrame(() => messageInput.current?.focus({ preventScroll: true }))
  }

  function cancelMessageReply() {
    setReplyToMessageId(null)
    window.requestAnimationFrame(() => {
      if (replyTrigger.current?.isConnected) replyTrigger.current.focus({ preventScroll: true })
      else messageInput.current?.focus({ preventScroll: true })
    })
  }

  function toggleMessageReaction(messageId: string, emoji: MessageReactionEmoji) {
    try {
      services.messages.toggleReaction(messageId, emoji)
      refreshServices()
      const persistence = services.demoState.getStatus()
      showFeedback(persistence.persistent
        ? t('Reação atualizada somente neste navegador; nenhuma mensagem foi enviada.')
        : t('Reação atualizada nesta sessão local; nenhuma mensagem foi enviada.'))
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : t('Não foi possível atualizar a reação.'), 'error')
    }
  }

  function toggleSavedMessage(messageId: string) {
    const trigger = document.activeElement
    try {
      const saved = services.messages.toggleSaved(messageId)
      refreshServices()
      const persistence = services.demoState.getStatus()
      showFeedback(saved
        ? persistence.persistent ? t('Mensagem salva neste navegador. Ela não é compartilhada com outras pessoas ou servidores.') : t('Mensagem salva nesta sessão; o armazenamento local está indisponível.')
        : t('Mensagem removida das salvas neste navegador.'))
      restoreFocusNear(trigger)
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : t('Não foi possível atualizar as mensagens salvas.'), 'error')
    }
  }

  function applyConversationSuggestion(suggestion: string, mode: 'replace' | 'append') {
    const nextDraft = applySuggestionToDraft(services.messages, active.id, draft, suggestion, mode)
    if (nextDraft === undefined) return false
    setDraft(nextDraft)
    window.requestAnimationFrame(() => messageInput.current?.focus({ preventScroll: true }))
    return true
  }

  function chooseAvatar(avatarId: string) {
    try { services.profile.updateAvatar(avatarId); refreshServices(); showFeedback(t('Avatar atualizado no seu perfil demonstrativo.')) }
    catch (error) { showFeedback(error instanceof Error ? error.message : t('Não foi possível atualizar o avatar.'), 'error') }
  }

  // Invite actions remove or replace the row/card that holds the activated button. When that button
  // leaves the DOM, keep keyboard focus nearby (first remaining action in the same group/card, else its heading)
  // instead of letting it fall to <body>. The toast's return target follows the new focus.
  function restoreFocusNear(trigger: Element | null) {
    if (!(trigger instanceof HTMLElement)) return
    const container = trigger.closest<HTMLElement>('.network-group, .member-result, .saved-group, .profile-page, .discovery-page, .saved-page')
    window.requestAnimationFrame(() => {
      if (trigger.isConnected) return
      const scope = container?.isConnected ? container : document.querySelector<HTMLElement>('.app-shell main')
      if (!scope) return
      const target = scope.querySelector<HTMLElement>('.network-actions button, .member-result-actions button, .network-cancel, .saved-message-actions button, .saved-remove-button')
        ?? scope.querySelector<HTMLElement>('h1, h2, h3')
      if (!target) return
      if (!target.matches('button')) target.tabIndex = -1
      target.focus({ preventScroll: true })
      if (toastOrigin.current === trigger) toastOrigin.current = target
    })
  }

  function requestConnection(toProfileId: string) {
    const trigger = document.activeElement
    try { services.connections.requestConnection(toProfileId); refreshServices(); showFeedback(t('Convite enviado. Ele aparece como pendente no seu networking.')); restoreFocusNear(trigger) }
    catch (error) { showFeedback(error instanceof Error ? error.message : t('Não foi possível enviar o convite.'), 'error') }
  }

  function respondToInvite(inviteId: string, recipientId: string, decision: 'accepted' | 'declined') {
    const trigger = document.activeElement
    try {
      services.connections.respondToInvite(inviteId, recipientId, decision)
      refreshServices()
      showFeedback(decision === 'accepted' ? t('Convite aceito. Agora vocês são conexões.') : t('Convite recusado. O estado foi atualizado na demonstração.'))
      restoreFocusNear(trigger)
    } catch (error) { showFeedback(error instanceof Error ? error.message : t('Não foi possível responder ao convite.'), 'error') }
  }

  function cancelInvite(inviteId: string, senderId: string) {
    const trigger = document.activeElement
    try { services.connections.cancelInvite(inviteId, senderId); refreshServices(); showFeedback(t('Convite pendente cancelado.')); restoreFocusNear(trigger) }
    catch (error) { showFeedback(error instanceof Error ? error.message : t('Não foi possível cancelar o convite.'), 'error') }
  }

  function resetDemonstration() {
    if (!window.confirm(t('Reiniciar a demonstração OLIMPO? Isso apaga somente o estado salvo por OLIMPO neste navegador, incluindo mensagens salvas, registros de denúncia demonstrativa e cópias de segurança, e restaura os dados iniciais.'))) return
    const status = services.demoState.reset()
    setDraft('')
    setImportSelection(null)
    setImportError('')
    setNav({ screen: 'city' })
    refreshServices()
    showFeedback(status.persistent ? t('Demonstração reiniciada com os dados fictícios iniciais.') : t('Demonstração reiniciada nesta sessão; o armazenamento do navegador está indisponível.'), status.persistent ? 'success' : 'warning')
  }

  function exportLocalData() {
    try {
      const document = services.demoState.exportData()
      const blob = new Blob([JSON.stringify(document, null, 2)], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = window.document.createElement('a')
      link.href = url
      link.download = `olimpo-demo-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      showFeedback(t('Arquivo JSON exportado para este dispositivo. Guarde-o com cuidado; ele pode conter dados da demonstração.'))
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : t('Não foi possível exportar os dados locais.'), 'error')
    }
  }

  function downloadBackup() {
    const backup = services.demoState.getBackup()
    if (backup === null) { showFeedback(t('Não há cópia de segurança disponível.'), 'warning'); return }
    const url = URL.createObjectURL(new Blob([backup], { type: 'application/json;charset=utf-8' }))
    const link = window.document.createElement('a')
    link.href = url
    link.download = `olimpo-copia-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    showFeedback(t('Cópia dos dados anteriores baixada para este dispositivo.'))
  }

  async function handleImportFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setImportSelection(null)
    setImportError('')
    try {
      if (file.size > MAX_DEMO_IMPORT_BYTES) throw new Error(t('O arquivo excede o limite de 5 MiB.'))
      const text = await file.text()
      const validated = parseDemoImportText(text)
      const payload: unknown = JSON.parse(text)
      setImportSelection({ fileName: file.name, payload, summary: validated.summary })
    } catch (error) {
      setImportError(error instanceof Error ? error.message : t('Não foi possível validar o arquivo. Os dados atuais foram preservados.'))
    } finally {
      input.value = ''
    }
  }

  function confirmImport() {
    if (!importSelection) return
    const accepted = window.confirm(t('Importar “{fileName}” e substituir todos os dados locais atuais? Revise a prévia antes de continuar.', { fileName: importSelection.fileName }))
    if (!accepted) return
    try {
      const status = services.demoState.importData(importSelection.payload)
      services.participants.clearCurrentPresence()
      setDraft(services.messages.getDraft(active.id))
      setImportSelection(null)
      setImportError('')
      setNav({ screen: 'city' })
      refreshServices()
      showFeedback(status.persistent
        ? t('Importação concluída e salva neste navegador.')
        : t('Importação aplicada somente nesta sessão. O armazenamento local falhou; os dados não estarão disponíveis após fechar a aba.'), status.persistent ? 'success' : 'warning')
    } catch (error) {
      setImportError(error instanceof Error ? error.message : t('A importação falhou; os dados atuais foram preservados.'))
    }
  }

  function cancelImportPreview() {
    setImportSelection(null)
    setImportError('')
  }

  function connectionPerson(connection: Connection, ownerId: string): Profile | undefined {
    const otherId = connection.fromProfileId === ownerId ? connection.toProfileId : connection.fromProfileId
    return services.profile.getProfile(otherId)
  }

  // OLIMPO-109: the Android app (MainActivity) calls window.olimpoBack() on the back button;
  // true means the page handled it. An open dialog closes first, as with Escape.
  androidBack.current = () => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (dialog) {
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      return true
    }
    const action = backAction(nav.screen)
    if (action === 'exit') return false
    if (action === 'landing') setNav({ screen: 'landing' })
    else if (action === 'city') goCity()
    else if (action === 'close-discovery') closeDiscovery()
    else closeProfile()
    return true
  }

  const mapEnterButton = <button className="map-enter" onClick={() => goRoom(mapSelected)}>{t('Entrar na sala')}{' '}<b>{mapSelected.name}</b><span aria-hidden="true">→</span></button>

  return <div className="app-shell">
    <header className="topbar">
      <button className="wordmark" onClick={goCity} aria-label={t('OLIMPO, início')}><span className="brand-mark">O</span><span>OLIMPO<small>{t('CIDADE DAS IDEIAS')}</small></span></button>
      {nav.screen !== 'landing' && nav.screen !== 'avatar' && <nav className="top-nav" aria-label={t('Navegação principal')}><button id="nav-plaza" type="button" onClick={goCity} className={plazaIsCurrent ? 'selected' : ''} aria-current={plazaIsCurrent ? 'page' : undefined} aria-label={t('Praça Central')}><span className="top-nav-label-full">{t('Praça Central')}</span><span className="top-nav-label-compact" aria-hidden="true">{t('Praça')}</span></button><button type="button" onClick={() => openProfile(profile.id)} className={ownProfileIsCurrent ? 'selected' : ''} aria-current={ownProfileIsCurrent ? 'page' : undefined} aria-label={t('Meu perfil')}><span className="top-nav-label-full">{t('Meu perfil')}</span><span className="top-nav-label-compact" aria-hidden="true">{t('Perfil')}</span></button></nav>}{nav.screen !== 'landing' && nav.screen !== 'avatar' && <NotificationCenter service={services.notifications} profiles={communityProfiles} events={services.events.listEvents()} getPersistenceStatus={services.demoState.getStatus} onChange={refreshServices} onFeedback={showFeedback} onOpenProfile={openProfile} onOpenEvent={openEvent} />}
      {nav.screen !== 'landing' && nav.screen !== 'avatar' && <button type="button" className={`saved-nav-button ${nav.screen === 'saved' ? 'selected' : ''}`} onClick={goSaved} aria-label={t('Mensagens salvas, {count}', { count: savedReferences.length })} aria-current={nav.screen === 'saved' ? 'page' : undefined}>✦ <span>{t('Salvas ·')}{' '}{savedReferences.length}</span></button>}
      {nav.screen !== 'landing' && nav.screen !== 'avatar' && <button type="button" className={`profile-chip ${ownProfileIsCurrent ? 'selected' : ''}`} onClick={() => openProfile(profile.id)} aria-label={t('Abrir meu perfil demonstrativo, {displayName}', { displayName: profile.displayName })} aria-current={ownProfileIsCurrent ? 'page' : undefined}><span aria-hidden="true">{avatar}</span><span className="profile-chip-name">{profile.displayName}</span></button>}
      <label className="locale-picker"><span className="sr-only">{getLocale() === 'en' ? 'Language' : `${t('Idioma')} · Language`}</span><span aria-hidden="true">🌐</span><select value={getLocale()} onChange={(event) => changeLocale(event.target.value as Locale)}>{locales.map((locale) => <option key={locale} value={locale} lang={locale} title={localeNames[locale]}>{locale.slice(0, 2).toUpperCase()}</option>)}</select></label>
    </header>
    <div className={`demo-storage-status ${persistenceStatus.persistent ? '' : 'memory-only'}`} role={persistenceStatus.message ? 'status' : undefined} aria-live={persistenceStatus.message ? 'polite' : undefined}>
      <span><b>{account ? t('PILOTO') : t('DEMONSTRAÇÃO')}</b>{' '}{account ? t('· Só a sua conta usa o servidor. As outras pessoas e as conversas ainda são fictícias.') : t('· Pessoas e conversas são fictícias.')}{' '}{persistenceStatus.persistent ? t('O que você fizer fica só neste navegador') : t('O que você fizer dura só esta sessão')}{account ? '.' : t('; nada é enviado a servidores.')}</span>
      {persistenceStatus.message && <small>{persistenceStatus.message}</small>}
    </div>

    {nav.screen === 'landing' && <main className="landing"><div className="landing-copy"><div className="eyebrow"><span />{' '}{t('MITOLOGIA GREGA · ESPARTA FUTURISTA')}</div><h1>{t('Ideias grandes')}<br />{t('precisam de uma')}<br /><em>{t('boa praça.')}</em></h1><p>{t('Uma ágora digital de mármore, bronze e tecnologia para quem cria, aprende e encontra pessoas. Explore territórios e descubra seu lugar no OLIMPO.')}</p><button className="primary-button" onClick={() => setNav({ screen: 'avatar' })}>{t('Explorar a demonstração')}{' '}<span aria-hidden="true">↗</span></button><div className="landing-note"><span className="avatar-stack" aria-hidden="true">🌿 🛠️ ✨</span><span><b>{t('Demonstração local · sem conta')}</b><br />{t('Personagens e atividade são fictícios.')}</span></div></div><div className="landing-art" role="img" aria-label={t('Ilustração da praça OLIMPO com templo de pedra, colunas de bronze e luz energética')}><div className="sun-ring"/><div className="art-stone art-stone-one"/><div className="art-stone art-stone-two"/><div className="art-plaza"><span>O</span></div><div className="art-column c1"/><div className="art-column c2"/><div className="art-column c3"/><div className="art-column c4"/><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-caption">{t('PRAÇA CENTRAL')}{' '}<span>·</span>{' '}{t('06 TERRITÓRIOS')}</div><div className="art-spark spark-one">✦</div><div className="art-spark spark-two">✧</div></div><div className="landing-footer">{t('EXPERIÊNCIA FICTÍCIA · SEM LOGIN OU CONEXÃO DE PRODUÇÃO')}{' '}<span>{t('2D + 3D · EXPLORAÇÃO LOCAL')}</span></div></main>}

    {nav.screen === 'avatar' && <main className="avatar-page"><div className="avatar-step"><button className="back-link avatar-back" onClick={() => setNav({ screen: 'landing' })}>{t('← Voltar à apresentação')}</button><div className="eyebrow"><span />{' '}{t('PERSONAGEM DA DEMONSTRAÇÃO')}</div><h1>{t('Escolha seu avatar')}</h1><p>{t('Escolha um personagem fictício para representar você nesta demonstração. Nenhuma conta será criada; você pode trocar o avatar depois.')}</p><div className="avatar-options" role="group" aria-label={t('Avatares demonstrativos')}>{demoAvatars.map((option) => <button key={option.id} className={`avatar-option ${profile.avatar.id === option.id ? 'selected' : ''}`} aria-pressed={profile.avatar.id === option.id} onClick={() => chooseAvatar(option.id)}><span aria-hidden="true">{option.emoji}</span><b>{option.label}</b>{profile.avatar.id === option.id && <small>{t('Selecionado')}</small>}</button>)}</div><div className="avatar-actions"><button className="primary-button" onClick={enterCity}>{t('Continuar para a Praça Central')}{' '}<span aria-hidden="true">→</span></button><span>{t('Perfis e conversas são fictícios · experiência local.')}</span></div></div></main>}

    {nav.screen === 'city' && <main className="city-page">
      <section className="city-heading"><div><div className="eyebrow"><span />{' '}{t('VOCÊ ESTÁ NA PRAÇA')}</div><h1>{t('Praça Central')}</h1><p>{t('Escolha um território no mapa ou nos cartões. Os números mostram participantes fictícios.')}</p></div><div className="city-actions"><button id="city-discovery-link" className="discovery-link" onClick={goDiscovery}><span aria-hidden="true">☿</span>{' '}{t('Descobrir membros · Ágora de Hermes')}</button><button className="events-link" aria-expanded={showEvents} aria-controls={showEvents ? 'community-events' : undefined} onClick={() => setShowEvents((value) => !value)}>{showEvents ? t('Ocultar encontros') : t('Encontros da comunidade')}</button><button type="button" ref={plazaGuideTrigger} className="plaza-guide-trigger" aria-expanded={plazaGuideStep !== null} aria-controls={plazaGuideStep !== null ? 'plaza-first-visit-guide' : undefined} onClick={() => plazaGuideStep === null ? setPlazaGuideStep(0) : closePlazaGuide()}>{plazaGuideStep === null ? t('Abrir guia da Praça') : t('Fechar guia da Praça')}</button></div><div className="view-switch" role="group" aria-label={t('Visualização da praça')}><button className={view === '2d' ? 'active' : ''} onClick={() => setView('2d')} aria-pressed={view === '2d'}><span aria-hidden="true">▦</span> <span>{t('Mapa 2D')}</span></button><button className={view === '3d' && webgl ? 'active' : ''} ref={view3DButton} onClick={request3D} onPointerEnter={webgl ? prefetchCity3D : undefined} onFocus={webgl ? prefetchCity3D : undefined} aria-pressed={view === '3d'} disabled={!webgl}><span aria-hidden="true">◇</span> <span>{t('Explorar 3D · opcional')}</span></button></div></section>
      {plazaGuideStep !== null && <section id="plaza-first-visit-guide" className="plaza-first-visit-guide" aria-labelledby="plaza-guide-title">
        <div className="plaza-guide-copy"><h2 id="plaza-guide-title">{t('Primeiros passos na Praça')}</h2><div aria-live="polite" aria-atomic="true"><span className="plaza-guide-progress">{t('Passo {step} de {total}', { step: plazaGuideStep + 1, total: plazaGuideSteps.length })}</span><h3>{plazaGuideSteps[plazaGuideStep].title}</h3><p>{plazaGuideSteps[plazaGuideStep].text}</p></div></div>
        <div className="plaza-guide-actions"><button type="button" onClick={closePlazaGuide}>{t('Dispensar')}</button><button type="button" disabled={plazaGuideStep === 0} onClick={() => setPlazaGuideStep(plazaGuideStep - 1)}>{t('Voltar')}</button><button type="button" className="plaza-guide-next" onClick={() => plazaGuideStep === plazaGuideSteps.length - 1 ? closePlazaGuide() : setPlazaGuideStep(plazaGuideStep + 1)}>{plazaGuideStep === plazaGuideSteps.length - 1 ? t('Concluir') : t('Próximo')}</button></div>
      </section>}
      {view === '3d' && webgl && <details className="city-3d-guide">
        <summary>{t('Como explorar a praça 3D')}</summary>
        <div className="city-3d-guide-content"><ul>
          <li><b>{t('Câmera:')}</b>{' '}{t('no desktop, use Tab para focar um controle direcional. Com ele focado, ←/→ giram e ↑/↓ inclinam; Enter ou Espaço ativam o botão focado.')}</li>
          <li><b>{t('Territórios:')}</b>{' '}{t('clique ou toque em um dos seis pontos na cena, ou escolha seu nome na lista HTML com Tab e Enter/Espaço. A seleção atualiza o destino de entrada.')}</li>
          <li><b>{t('Entrar:')}</b>{' '}{t('use “Entrar na sala” para abrir o território selecionado. Em celulares, use a lista HTML e esse mesmo botão; não é necessário controlar a câmera.')}</li>
        </ul></div>
      </details>}
      {!webgl && <div className="fallback-note" role="status"><span>{t('WebGL não foi disponibilizado nesta verificação. Pode estar bloqueado pelo navegador ou dispositivo; o mapa 2D continua funcional.')}</span><button type="button" ref={webglRetryButton} onClick={retryWebGLCheck}>{t('Verificar WebGL novamente')}</button></div>}{webgl && sceneFailure && view === '2d' && <div className="fallback-note" role="status"><span>{sceneFailureMessages[sceneFailure]}</span><button type="button" ref={sceneRetryButton} onClick={request3D}>{t('Tentar 3D novamente')}</button></div>}
      <div className="city-grid"><section className={`city-map ${view === '3d' ? 'city-map-3d' : ''}`} aria-label={view === '3d' ? t('Mapa tridimensional dos territórios') : t('Mapa 2D dos territórios')}>
        {view === '3d' && webgl && <div className="scene-territories" role="group" aria-label={t('Selecionar território no mapa 3D')}>{rooms.map((room) => { const count = services.participants.listByRoom(room.id).length; return <button key={room.id} className={room.id === mapSelected.id ? 'selected' : ''} aria-pressed={room.id === mapSelected.id} aria-label={t('Selecionar {name}; {count} participantes fictícios', { name: room.name, count: count })} onClick={() => setMapSelectedId(room.id)}>{room.symbol} <span>{room.name} · {count} demo</span></button> })}</div>}
        {view === '3d' && webgl && mapEnterButton}
        {view === '3d' && webgl ? <SceneBoundary key={sceneAttempt} onFailure={() => failScene('render-error')}><Suspense fallback={<div className="scene-loading" role="status">{t('Carregando visualização 3D…')}</div>}><City3D key={sceneAttempt} rooms={rooms} profiles={communityProfiles} avatar={profile.avatar} selectedProfileId={selectedProfileId} activeId={mapSelected.id} onSelect={(room) => setMapSelectedId(room.id)} onSelectProfile={(person) => openProfile(person.id)} onFailure={(reason) => failScene(reason)} /></Suspense></SceneBoundary> : <div className="map-orbit"><div className="map-center"><span className="sanctuary-symbol" aria-hidden="true">{guide.avatar.emoji}</span><b>{t('Santuário de Zeus')}</b><small>{t('Marco central da praça')}</small></div>{rooms.map((room, index) => { const count = services.participants.listByRoom(room.id).length; return <button key={room.id} className={`map-node node-${index + 1} ${room.id === mapSelected.id ? 'selected' : ''}`} onClick={() => setMapSelectedId(room.id)} aria-label={t('Selecionar {name}; {count} participantes fictícios', { name: room.name, count: count })} aria-pressed={room.id === mapSelected.id}><span>{room.symbol}</span><b>{room.name}</b><small>{room.domain}</small><small>{t('{count} na demo', { count })}</small></button> })}</div>}
        {!(view === '3d' && webgl) && mapEnterButton}
        <div className="map-legend"><span className="legend-dot" />{' '}{t('Praça Central')}{' '}<span>·</span> {rooms.length}{' '}{t('territórios')}</div>
      </section>
      <aside className="welcome-card"><div className="welcome-top"><div className="zeus-avatar">{guide.avatar.emoji}</div><span className="online-pill">{t('DEMO LOCAL')}</span></div><div className="eyebrow">{t('ANFITRIÃO DA PRAÇA')}</div><h2>{t('Bem-vindo ao')}<br />OLIMPO, {profile.displayName}.</h2><p>{t('Sou Zeus. Pense em mim como seu guia por aqui. Cada território apresenta um tema de conversa diferente.')}</p><div className="welcome-divider"/><div className="welcome-stat"><span>{t('Presenças simuladas')}</span><b>{simulatedPresences} <i>{t('na demo')}</i></b></div><button className="text-button" onClick={() => openProfile(profile.id)}>{t('Conheça seu perfil')}{' '}<span aria-hidden="true">→</span></button>{view === '2d' && <div className="plaza-community"><div className="sidebar-title">{t('Conheça a comunidade')}</div><ProfilePicker profiles={visibleCommunityProfiles} selectedId={selectedProfileId} onSelect={(person) => openProfile(person.id)} label={t('Abrir perfil de um participante')} /></div>}</aside></div>
      {showEvents && <CommunityEvents service={services.events} territories={rooms} organizers={communityProfiles} currentProfileId={profile.id} getPersistenceStatus={services.demoState.getStatus} onOpenProfile={openProfile} onRegistrationChange={refreshServices} onFeedback={showFeedback} />}<section className="territory-section"><div className="section-title"><div><div className="eyebrow">{t('ESCOLHA SEU CAMINHO')}</div><h2>{t('Seis lugares. Infinitas possibilidades.')}</h2></div><span className="section-count">0{rooms.length}{' '}{t('TERRITÓRIOS · PRESENÇA DEMONSTRATIVA')}</span></div><div className="territory-grid">{rooms.map((room, index) => { const people = services.participants.listByRoom(room.id); return <button className="territory-card" key={room.id} onClick={() => goRoom(room)} style={{ '--territory': room.color } as CSSProperties} aria-label={t('Entrar em {name}, território de {domain}. {count} participantes fictícios.', { name: room.name, domain: room.domain, count: people.length })}><span className="territory-number">0{index + 1}</span><span className="territory-symbol">{room.symbol}</span><span className="territory-domain">{room.domain}</span><b>{room.name}</b><span className="territory-description">{room.description}</span><span className="territory-bottom"><span className="people-avatars" aria-hidden="true">{people.slice(0, 3).map((person) => <i key={person.id}>{person.avatar.emoji}</i>)}</span><span className="territory-presence">{people.length}{' '}{t('na demonstração')}</span><span className="territory-entry">{t('Entrar')}{' '}<span className="card-arrow" aria-hidden="true">→</span></span></span></button> })}</div></section>
    </main>}

    {nav.screen === 'saved' && <main className="saved-page"><button className="back-link" onClick={goCity}><span aria-hidden="true">←</span>{' '}{t('Voltar à Praça Central')}</button><header className="saved-heading"><div className="eyebrow">{t('COLEÇÃO LOCAL')}</div><h1>{t('Mensagens salvas')}</h1><p>{t('Salvas ficam neste navegador e não são compartilhadas com outras pessoas ou servidores.')}</p><span>{savedReferences.length === 1 ? t('1 mensagem salva') : t('{count} mensagens salvas', { count: savedReferences.length })}</span></header>{savedReferences.length === 0 ? <section className="saved-empty" role="status"><span className="empty-state-mark" aria-hidden="true">✧</span><h2>{t('Nenhuma mensagem salva ainda')}</h2><p>{t('Em uma sala, use o botão “Salvar” junto às reações para guardar uma mensagem nesta lista.')}</p><button type="button" onClick={goCity}>{t('Explorar territórios')}</button></section> : <div className="saved-groups">{rooms.map((room) => { const roomReferences = savedReferences.filter((reference) => reference.roomId === room.id); return roomReferences.length ? <section className="saved-group" key={room.id} aria-labelledby={`saved-room-${room.id}`}><header><span aria-hidden="true">{room.symbol}</span><div><h2 id={`saved-room-${room.id}`}>{room.name}</h2><p>{room.domain} · {roomReferences.length === 1 ? t('1 mensagem') : t('{count} mensagens', { count: roomReferences.length })}</p></div></header>{roomReferences.map((reference) => { const message = services.messages.listByRoom(room.id).find((item) => item.id === reference.messageId); return <article className="saved-message-card" key={`${room.id}:${reference.messageId}`}>{message ? <><div className="saved-message-meta"><b>{message.authorName}</b><time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time></div><p>{message.deleted ? t('Esta mensagem foi removida pelo autor.') : messageText(message)}</p><div className="saved-message-actions"><button type="button" onClick={() => openSavedMessage(room.id, message.id)} aria-label={t('Abrir sala e localizar mensagem de {authorName}', { authorName: message.authorName })}>{t('Abrir sala e localizar mensagem')}</button><button type="button" className="saved-remove-button" onClick={() => toggleSavedMessage(message.id)} aria-label={t('Remover das salvas a mensagem de {authorName}', { authorName: message.authorName })}>{t('Remover das salvas')}</button></div></> : <><p className="saved-unavailable">{t('Esta mensagem não está mais disponível na sala. A referência pode ser removida da lista.')}</p><button type="button" className="saved-remove-button" onClick={() => toggleSavedMessage(reference.messageId)}>{t('Remover referência')}</button></>}</article>})}</section> : null})}</div>}</main>}
    {nav.screen === 'discover' && <MemberDiscovery profiles={visibleCommunityProfiles} territories={rooms} currentProfileId={profile.id} connections={allConnections} onBack={closeDiscovery} backLabel={discoveryReturnLabel} onOpenProfile={openProfile} onRequestConnection={requestConnection} onCancelInvite={(inviteId) => cancelInvite(inviteId, profile.id)} onRespondToInvite={(inviteId, decision) => respondToInvite(inviteId, profile.id, decision)} filters={discoveryFilters} onFiltersChange={setDiscoveryFilters} />}

      {nav.screen === 'room' && <main className="room-page"><button className="back-link room-back" onClick={goCity}><span aria-hidden="true">←</span>{' '}{t('Voltar à Praça Central')}</button><section className="room-heading"><span className="room-icon" aria-hidden="true" style={{ '--territory': active.color } as CSSProperties}>{active.symbol}</span><div><div className="eyebrow">{active.domain} <span>·</span>{' '}{t('TERRITÓRIO')}</div><h1>{active.name}</h1><p>{active.description}</p></div><span className="room-presence" aria-label={t('{count} perfis fictícios nesta sala', { count: participants.length })}><span aria-hidden="true">✦</span> {participants.length}{' '}{t('PERFIS FICTÍCIOS')}</span></section><div className="room-layout"><section className="chat-panel" aria-label={t('Conversa demonstrativa de {name}', { name: active.name })}><div className="chat-top"><div><b>{t('Sala de conversa')}</b><span>{t('Mensagens, reações e salvos ficam neste navegador; não há atividade de outras pessoas.')}</span></div><span className="chat-room-label">{active.name}<small>{active.domain}{' '}{t('· DEMONSTRAÇÃO')}</small></span><button ref={messageSearchTrigger} type="button" className="message-search-toggle" aria-expanded={messageSearchOpen} aria-controls={messageSearchOpen ? 'message-search-controls' : undefined} onClick={messageSearchOpen ? closeMessageSearch : openMessageSearch}>{messageSearchOpen ? t('Fechar busca') : t('Buscar no histórico')}</button></div>{messageSearchOpen && <form id="message-search-controls" className="message-search-controls" role="search" aria-label={t('Buscar mensagens da sala ') + active.name} onSubmit={submitMessageSearch}><label htmlFor="room-message-search">{t('Buscar mensagens nesta sala')}</label><div className="message-search-input-row"><input id="room-message-search" ref={messageSearchInput} type="search" value={messageSearchQuery} onChange={(event) => { setMessageSearchQuery(event.target.value); setMessageSearchResultIndex(0); setMessageSearchAnnouncement(""); setHighlightedSearchMessageId(null) }} placeholder={t('Digite uma palavra ou frase')} autoComplete="off" /><button type="button" onClick={clearMessageSearch} disabled={!messageSearchQuery}>{t('Limpar busca')}</button></div><div className="message-search-navigation"><span>{messageSearchResults.length === 1 ? t('1 resultado') : t('{count} resultados', { count: messageSearchResults.length })}</span><div><button type="button" onClick={() => goToMessageSearchResult(messageSearchResultIndex - 1)} disabled={messageSearchResults.length === 0} aria-label={t('Ir ao resultado anterior')}>{t('Anterior')}</button><button type="button" onClick={() => goToMessageSearchResult(messageSearchResultIndex + 1)} disabled={messageSearchResults.length === 0} aria-label={t('Ir ao próximo resultado')}>{t('Próximo')}</button></div></div><p className="message-search-local-note">{t('Pesquisa somente as mensagens fictícias desta sala, armazenadas localmente neste navegador ou sessão.')}</p><span className="sr-only" role="status" aria-live="polite">{messageSearchAnnouncement}</span></form>}<div className="message-list" aria-live="polite">{messages.length === 0 && <p className="message-empty"><span className="empty-state-mark" aria-hidden="true">✧</span>{t('Ainda não há mensagens nesta sala. Use o campo abaixo para iniciar a conversa fictícia local.')}</p>}{messages.map((message) => { const alreadyReported = services.reports.hasReport('message', message.id); const isOwnMessage = message.authorId === profile.id; const canManageMessage = isOwnMessage && !message.deleted; const replySource = message.replyToMessageId ? messages.find((candidate) => candidate.id === message.replyToMessageId) : undefined; return <article className={`message ${isOwnMessage ? 'own-message' : ''} ${message.deleted ? 'message-deleted' : ''} ${highlightedSearchMessageId === message.id ? 'message-search-current' : ''}`} key={message.id} id={`message-${message.id}`} tabIndex={-1}><span className="message-avatar" aria-hidden="true">{message.avatar.emoji}</span><div className="message-body"><div><b>{message.authorName}{isOwnMessage && <span className="message-you">{t('VOCÊ')}</span>}</b><time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time></div>{editingMessageId === message.id ? <form className="message-edit-form" onSubmit={(event) => saveMessageEdit(event, message)}><label htmlFor={`edit-message-${message.id}`}>{t('Editar sua mensagem · até 300 caracteres')}</label><textarea id={`edit-message-${message.id}`} ref={editInput} value={editingText} maxLength={300} onChange={(event) => setEditingText(event.target.value)} /><span>{editingText.length}{t('/300 · fica somente neste navegador ou sessão')}</span><div><button type="submit" disabled={!editingText.trim()}>{t('Salvar edição')}</button><button type="button" onClick={cancelMessageEdit}>{t('Cancelar')}</button></div></form> : <p>{message.deleted ? t('Esta mensagem foi removida pelo autor.') : messageText(message)}</p>}{(message.replyToMessageId || message.replyUnavailable) && <div className="message-reply-context">{replySource ? <><b>{t('Resposta a')}{' '}{replySource.authorName}</b>{replySource.deleted ? <p>{t('Mensagem original removida pelo autor.')}</p> : <blockquote>{messageText(replySource).length > 120 ? `${messageText(replySource).slice(0, 120)}…` : messageText(replySource)}</blockquote>}</> : <><b>{t('Resposta')}</b><p>{t('A mensagem original não está disponível nesta sala.')}</p></>}</div>}</div><MessageReactionControls message={message} onToggle={toggleMessageReaction} /><button type="button" className="message-reply-button" aria-label={t('Responder à mensagem de {authorName}: {text}', { authorName: message.authorName, text: message.deleted ? t('mensagem removida') : messageText(message).slice(0, 80) })} onClick={(event) => beginMessageReply(message, event.currentTarget)}>{t('Responder')}</button><button type="button" className={`message-save-button ${services.messages.isSaved(message.id) ? 'saved' : ''}`} aria-pressed={services.messages.isSaved(message.id)} aria-label={t(services.messages.isSaved(message.id) ? t('Remover das mensagens salvas: mensagem de {authorName}: {text}') : t('Salvar nas mensagens salvas: mensagem de {authorName}: {text}'), { authorName: message.authorName, text: message.deleted ? t('mensagem removida') : messageText(message).slice(0, 80) })} onClick={() => toggleSavedMessage(message.id)}>{services.messages.isSaved(message.id) ? t('★ Salva') : t('☆ Salvar')}</button>{canManageMessage && <><button type="button" className="message-edit-button" onClick={(event) => beginMessageEdit(message, event.currentTarget)}>{t('Editar minha mensagem')}</button><button type="button" className="message-delete-button" onClick={() => removeOwnMessage(message)}>{t('Remover minha mensagem')}</button></>}<button className="message-report-button" aria-disabled={alreadyReported} onClick={(event) => { if (!alreadyReported) openReportDialog('message', message.id, t('mensagem de {authorName}', { authorName: message.authorName }), event.currentTarget) }} aria-label={alreadyReported ? t('Mensagem de {authorName} já sinalizada nesta demonstração', { authorName: message.authorName }) : t('Sinalizar mensagem de {authorName}', { authorName: message.authorName })} >{alreadyReported ? t('Já sinalizada · demo local') : t('Sinalizar · demo local')}</button>{!isOwnMessage && communityProfiles.some((person) => person.id === message.authorId) && <button type="button" className="message-block-button" onClick={() => blockPerson(message.authorId, message.authorName)} aria-label={`Bloquear ${message.authorName}`}>{t('Bloquear')}</button>}</article> })}</div>{services.safety.hasAcceptedRules() ? <><ConversationSuggestions key={active.id} suggestions={active.suggestions} draft={draft} onApply={applyConversationSuggestion} /><form className="chat-compose" onSubmit={sendMessage}>{replyToMessageId && <div className="reply-composer-context" id="reply-composer-context" role="group" aria-label={t('Resposta selecionada')}><div><b>{replyTarget ? `Respondendo a ${replyTarget.authorName}` : t('Mensagem original indisponível')}</b><p>{replyTarget ? replyTarget.deleted ? t('Mensagem removida pelo autor.') : messageText(replyTarget).length > 140 ? `${messageText(replyTarget).slice(0, 140)}…` : messageText(replyTarget) : t('A referência não está mais disponível nesta sala. Cancele a resposta para enviar uma mensagem normal.')}</p></div><button type="button" onClick={cancelMessageReply}>{t('Cancelar resposta')}</button></div>}<label className="sr-only" htmlFor="message">{t('Escreva uma mensagem nesta demonstração local, até 300 caracteres')}</label><input id="message" ref={messageInput} aria-describedby={`message-local-note draft-local-note${replyToMessageId ? " reply-composer-context" : ""}`} value={draft} onChange={(event) => { const next = event.target.value; services.messages.setDraft(active.id, next); setDraft(next) }} placeholder={t('Escreva uma mensagem…')} maxLength={300}/><span className="local-only" id="message-local-note">{t('DEMO LOCAL ·')}{' '}{draft.length}/300</span><span className="draft-local-note" id="draft-local-note">{draft.length ? persistenceStatus.persistent ? t('Rascunho local salvo neste navegador · ainda não enviado') : t('Rascunho local desta sessão · ainda não enviado') : t('A digitação fica como rascunho local e não é enviada automaticamente.')}</span><button className="send-button" aria-label={t('Enviar mensagem demonstrativa')} disabled={!draft.trim()}>↑</button></form></> : <CommunityRules headingId="room-rules-title" onAccept={acceptCommunityRules} />}</section><aside className="room-sidebar"><div className="sidebar-card"><div className="sidebar-title">{t('Perfis nesta sala')}{' '}<span>{participants.length} demo</span></div><p className="presence-demo-note">{t('Lista fictícia desta sessão; não indica pessoas conectadas agora.')}</p>{participants.length === 0 && <p className="participant-empty" role="status"><span className="empty-state-mark" aria-hidden="true">✧</span>{t('Nenhum perfil fictício está listado. Volte à Praça Central para explorar outros territórios.')}</p>}{participants.map((person) => <button id={'room-participant-' + person.profileId} type="button" className="person-row participant-button" key={person.id} onClick={() => openProfile(person.profileId)} aria-label={t('Abrir perfil demonstrativo de {displayName}', { displayName: person.displayName })}><span className="person-avatar" aria-hidden="true">{person.avatar.emoji}</span><span><b>{person.displayName}</b><small>{person.role}</small></span><span className="participant-open">{t('Perfil →')}</span></button>)}</div><div className="sidebar-card room-about"><div className="sidebar-title">{t('Tema do território')}</div><p>{active.description}</p><span className="demo-badge">{t('✦ Atividade e perfis fictícios')}</span></div></aside></div></main>}

    {nav.screen === 'profile' && <main className="profile-page"><button className="back-link" onClick={closeProfile}><span aria-hidden="true">←</span> {profileReturnLabel}</button><div className="profile-card"><div className="profile-cover"><span>✦</span><span>{t('OLIMPO ·')}{' '}{isOwnProfile ? 'EXPLORADOR' : 'COMUNIDADE'}</span></div><div className="profile-details"><div className="profile-avatar-large" aria-label={t('Avatar: {label}', { label: viewedProfile.avatar.label })}>{viewedProfile.avatar.emoji}</div><div className="eyebrow">{isOwnProfile ? t('MEU PERFIL DEMONSTRATIVO') : t('PERFIL DA COMUNIDADE')}</div><h1>{viewedProfile.displayName}</h1><span className="handle">{viewedProfile.handle}</span><p>{viewedProfile.bio}</p><p className="profile-demo-context">{t('Perfil fictício de demonstração. Interesses, afinidades e progresso são exemplos locais.')}</p><div className="profile-interests"><span>{t('INTERESSES')}</span><div>{viewedProfile.interests.map((interest) => <i key={interest}>{interest}</i>)}</div></div><div className="profile-affinities"><span>{t('AFINIDADES TEMÁTICAS')}</span><p>{t('Temas de interesse, não presença atual em salas.')}</p><ul>{viewedProfile.territoryAffinities.map((territoryId) => { const territory = rooms.find((room) => room.id === territoryId); return territory ? <li key={territoryId}><span aria-hidden="true">{territory.symbol}</span> {territory.name}</li> : null })}</ul></div><div className="profile-gamification"><b>{t('Nível')}{' '}{viewedProgress?.level ?? 1}</b><span>{t('{points} pontos', { points: viewedProgress?.points ?? 0 })}</span>{viewedProgress?.badges.map((badge) => <i key={badge}>{badge}</i>)}</div>
        {isOwnProfile && account}
        {isOwnProfile && <><div className="profile-avatar-picker"><b>{t('Seu avatar')}</b><div className="avatar-options compact" role="group" aria-label={t('Trocar avatar')}>{demoAvatars.map((option) => <button key={option.id} className={`avatar-option ${profile.avatar.id === option.id ? 'selected' : ''}`} aria-label={option.label} aria-pressed={profile.avatar.id === option.id} onClick={() => chooseAvatar(option.id)}><span>{option.emoji}</span></button>)}</div></div><section className="networking-panel"><h2>{t('Networking demonstrativo')}</h2><p className="networking-demo-note">{t('Convites e conexões são simulados com perfis fictícios e ficam somente neste navegador. Não há contato com pessoas reais.')}</p><section className="demo-transfer" aria-labelledby="demo-transfer-title"><h3 id="demo-transfer-title">{t('Transferir dados locais')}</h3><p>{t('O arquivo fica no seu dispositivo e pode conter mensagens e outros dados fictícios da demonstração. Guarde-o com cuidado; não há criptografia nem envio para servidores.')}</p><div className="demo-transfer-actions"><button type="button" onClick={exportLocalData}>{t('Exportar dados locais')}</button>{services.demoState.getBackup() !== null && <button type="button" onClick={downloadBackup}>{t('Baixar cópia dos dados anteriores')}</button>}<button type="button" onClick={() => { setImportError(''); setImportSelection(null); importFileInput.current?.click() }}>{t('Importar dados locais')}</button><input ref={importFileInput} className="sr-only" type="file" accept="application/json,.json" aria-label={t('Selecionar arquivo JSON de dados OLIMPO')} tabIndex={-1} aria-hidden="true" onChange={handleImportFileChange} /></div>{importError && <p className="demo-transfer-error" role="alert">{importError}</p>}{importSelection && <section className="demo-import-preview" aria-labelledby="demo-import-preview-title" role="status" aria-live="polite"><h4 id="demo-import-preview-title">{t('Prévia do arquivo')}</h4><p><b>{t('Arquivo:')}</b> {importSelection.fileName}<br/><b>{t('Schema recebido:')}</b> {importSelection.summary.sourceSchemaVersion}<br/><b>{t('Avatar:')}</b> {importSelection.summary.avatarLabel}</p><dl><div><dt>{t('Mensagens')}</dt><dd>{importSelection.summary.messages}</dd></div><div><dt>{t('Rascunhos')}</dt><dd>{importSelection.summary.drafts}</dd></div><div><dt>{t('Salvas')}</dt><dd>{importSelection.summary.savedMessages}</dd></div><div><dt>{t('Conexões/convites')}</dt><dd>{importSelection.summary.connections}</dd></div><div><dt>{t('Denúncias demo')}</dt><dd>{importSelection.summary.reports}</dd></div><div><dt>{t('Inscrições')}</dt><dd>{importSelection.summary.eventRegistrations}</dd></div><div><dt>{t('Notificações')}</dt><dd>{importSelection.summary.notifications}</dd></div></dl><p className="demo-import-replace-note">{t('Ao confirmar, esses dados substituirão o estado demonstrativo local atual. A confirmação não envia o arquivo.')}</p><div className="demo-transfer-actions"><button type="button" className="demo-import-confirm" onClick={confirmImport}>{t('Importar e substituir dados atuais')}</button><button type="button" className="demo-import-cancel" onClick={cancelImportPreview}>{t('Cancelar')}</button></div></section>}</section><button type="button" id="profile-discovery-link" className="network-empty-action" onClick={goDiscovery}>{t('Descobrir membros na Ágora')}</button><button className="reset-demo-button" onClick={resetDemonstration}>{t('Reiniciar demonstração')}</button>
          <div className="network-group"><h3>{t('Convites recebidos')}{' '}<span>{incomingInvites.length}</span></h3>{incomingInvites.length === 0 && <p className="network-empty"><span className="empty-state-mark" aria-hidden="true">✧</span>{t('Nenhum convite recebido. Convites fictícios enviados a este perfil aparecem aqui.')}</p>}{incomingInvites.map((invite) => { const person = connectionPerson(invite, profile.id); return person && <article className="network-row" key={invite.id}><button className="network-person" onClick={() => openProfile(person.id)}><span aria-hidden="true">{person.avatar.emoji}</span><span><b>{person.displayName}</b><small>{person.handle}</small></span></button><div className="network-actions"><button className="network-accept" onClick={() => respondToInvite(invite.id, profile.id, 'accepted')} aria-label={t('Aceitar convite de {displayName}', { displayName: person.displayName })}>{t('Aceitar')}</button><button className="network-decline" onClick={() => respondToInvite(invite.id, profile.id, 'declined')} aria-label={t('Recusar convite de {displayName}', { displayName: person.displayName })}>{t('Recusar')}</button></div></article> })}</div>
          <div className="network-group"><h3>{t('Convites enviados')}{' '}<span>{outgoingInvites.length}</span></h3>{outgoingInvites.length === 0 && <p className="network-empty"><span className="empty-state-mark" aria-hidden="true">✧</span>{t('Nenhum convite enviado. Convide um perfil fictício para acompanhar a resposta aqui.')}</p>}{outgoingInvites.map((invite) => { const person = connectionPerson(invite, profile.id); return person && <article className="network-row" key={invite.id}><button className="network-person" onClick={() => openProfile(person.id)}><span aria-hidden="true">{person.avatar.emoji}</span><span><b>{person.displayName}</b><small>{person.handle}{' '}{t('· Aguardando resposta')}</small></span></button><button className="network-cancel" onClick={() => cancelInvite(invite.id, profile.id)} aria-label={t('Cancelar convite para {displayName}', { displayName: person.displayName })}>{t('Cancelar convite')}</button></article> })}</div>
          <div className="network-group"><h3>{t('Conexões aceitas')}{' '}<span>{acceptedConnections.length}</span></h3>{acceptedConnections.length === 0 && <p className="network-empty"><span className="empty-state-mark" aria-hidden="true">✧</span>{t('Quando um convite fictício for aceito, a conexão aparecerá aqui.')}</p>}{acceptedConnections.map((connection) => { const person = connectionPerson(connection, profile.id); return person && <button className="network-person accepted-person" key={connection.id} onClick={() => openProfile(person.id)}><span aria-hidden="true">{person.avatar.emoji}</span><span><b>{person.displayName}</b><small>{person.handle}{' '}{t('· Conexão aceita')}</small></span><span className="connection-check">{t('✓ Conectados')}</span></button> })}</div>
        </section><SafetyCenter safety={services.safety} findProfile={(id) => services.profile.getProfile(id)} onOpenProfile={openProfile} onChange={(message) => { refreshServices(); showFeedback(message) }} /></>}
        {!isOwnProfile && <section className="networking-panel profile-connection-panel"><button className="profile-report-button" aria-disabled={services.reports.hasReport('profile', viewedProfile.id)} onClick={(event) => { if (!services.reports.hasReport('profile', viewedProfile.id)) openReportDialog('profile', viewedProfile.id, t('perfil de {displayName}', { displayName: viewedProfile.displayName }), event.currentTarget) }}>{services.reports.hasReport('profile', viewedProfile.id) ? t('Perfil já sinalizado nesta demonstração') : t('Sinalizar este perfil')}</button>{viewedIsBlocked ? <button type="button" className="block-person-button" onClick={() => unblockPerson(viewedProfile.id, viewedProfile.displayName)}>{t('Desbloquear')}</button> : <button type="button" className="block-person-button" onClick={() => blockPerson(viewedProfile.id, viewedProfile.displayName)}>{t('Bloquear esta pessoa')}</button>}{viewedIsBlocked && <p className="blocked-profile-note" role="note">{t('Você bloqueou este perfil neste aparelho. As mensagens dele não aparecem nas salas, e ele não aparece nas listas de pessoas.')}</p>}<h2>{t('Estado da conexão')}</h2><p className="profile-networking-note">{t('Estado local desta demonstração; nenhuma conexão real será criada.')}</p><div className={`connection-state ${viewedConnection?.status === 'accepted' ? 'connected' : incomingOnViewedProfile ? 'incoming' : outgoingFromCurrentProfile ? 'outgoing' : viewedConnection?.status === 'declined' ? 'declined' : 'none'}`}>{viewedConnection?.status === 'accepted' ? t('Conectados · convite aceito') : incomingOnViewedProfile ? t('Convite recebido de {displayName} · aguardando sua resposta.', { displayName: viewedProfile.displayName }) : outgoingFromCurrentProfile ? t('Convite enviado · aguardando resposta.') : viewedConnection?.status === 'declined' ? t('Convite anterior recusado · você pode enviar outro.') : t('Sem convite · ainda não conectados.')}</div>
          {viewedConnection?.status === 'accepted' && <span className="connection-check">{t('✓ Conectados')}</span>}
          {incomingOnViewedProfile && <div className="network-actions"><button className="network-accept" onClick={() => respondToInvite(viewedConnection.id, profile.id, 'accepted')}>{t('Aceitar convite')}</button><button className="network-decline" onClick={() => respondToInvite(viewedConnection.id, profile.id, 'declined')}>{t('Recusar convite')}</button></div>}
          {outgoingFromCurrentProfile && <><div className="network-actions"><button className="network-cancel" onClick={() => cancelInvite(viewedConnection.id, profile.id)}>{t('Cancelar convite')}</button></div><div className="recipient-preview"><b>{t('Simulação de resposta do perfil fictício')}</b><p>{t('Escolha uma resposta para demonstrar o fluxo local. Nada é enviado a uma pessoa real.')}</p><div className="network-actions"><button className="network-accept" onClick={() => respondToInvite(viewedConnection.id, viewedProfile.id, 'accepted')}>{t('Simular aceite')}</button><button className="network-decline" onClick={() => respondToInvite(viewedConnection.id, viewedProfile.id, 'declined')}>{t('Simular recusa')}</button></div></div></>}
          {(!viewedConnection || viewedConnection.status === 'declined') && <button className="primary-button connect-button" onClick={() => requestConnection(viewedProfile.id)}>{t('＋ Enviar convite de conexão')}</button>}
        </section>}
      </div></div></main>}

    {reportTarget && <ReportDialog itemLabel={reportTarget.itemLabel} onCancel={() => setReportTarget(null)} onSubmit={submitDemoReport} />}
    {toast && <div className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} aria-atomic="true"><span className="toast-kind">{toast.tone === 'error' ? t('Erro') : toast.tone === 'warning' ? t('Aviso') : t('Concluído')}</span><span className="toast-message">{toast.message}</span><button ref={toastDismiss} type="button" onBlur={() => { const id = toast.id; window.setTimeout(() => setToast((current) => current?.id === id && current.tone !== 'error' ? null : current), 3000) }} onClick={dismissFeedback} aria-label={t('Dispensar mensagem')}>×</button></div>}
    <footer className="site-footer"><span>OLIMPO <i>·</i>{' '}{t('UMA CIDADE EM CONSTRUÇÃO')}</span><span>{t('FEITO PARA IDEIAS, TRABALHO E CONEXÕES')}</span></footer>
  </div>
}
