import { useEffect, useRef, useState } from 'react'
import type { CommunityEvent, DemoNotification, NotificationPreferences, Profile } from '../domain/models'
import type { NotificationService } from '../services/contracts'
import type { DemoPersistenceStatus } from '../services/demo-storage'
import { t } from '../i18n/index'

type NotificationCenterProps = {
  service: NotificationService
  profiles: Profile[]
  events: CommunityEvent[]
  getPersistenceStatus: () => DemoPersistenceStatus
  onChange: () => void
  onFeedback: (message: string, tone?: 'success' | 'warning' | 'error') => void
  onOpenProfile: (profileId: Profile['id']) => void
  onOpenEvent: (eventId: CommunityEvent['id']) => void
}

function notificationTitle(notification: DemoNotification) {
  return notification.kind === 'connection_invite' ? t('Convite fictício de conexão') : t('Atualização local de inscrição')
}

export default function NotificationCenter({ service, profiles, events, getPersistenceStatus, onChange, onFeedback, onOpenProfile, onOpenEvent }: NotificationCenterProps) {
  const [open, setOpen] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const notifications = service.list()
  const unreadCount = service.unreadCount()
  const preferences = service.getPreferences()
  const unreadLabel = unreadCount === 1 ? t('não lida') : t('não lidas')

  function closePanel() {
    setOpen(false)
    window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
  }

  function togglePanel() {
    if (open) closePanel()
    else setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      closePanel()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [open])

  function setPreference(key: keyof NotificationPreferences, enabled: boolean) {
    try {
      service.setPreference(key, enabled)
      onChange()
      const category = key === 'connectionInvites' ? t('convites de conexão') : t('atividade de encontros')
      const action = enabled ? t('Avisos locais de {category} ativados', { category: category }) : t('Opt-out de {category} aplicado; avisos existentes foram removidos e novos avisos locais serão omitidos', { category: category })
      onFeedback(getPersistenceStatus().persistent ? t('{action} nesta demonstração.', { action: action }) : t('{action} apenas nesta sessão, pois o armazenamento local está indisponível.', { action: action }))
    } catch (error) {
      onFeedback(error instanceof Error ? error.message : t('Não foi possível atualizar esta preferência demonstrativa.'), 'error')
    }
  }

  // The per-item button unmounts once read and "Marcar todas" disables itself; move keyboard focus
  // to a control that remains (the item's destination, else the panel's close button).
  function keepFocusInPanel(trigger: HTMLElement | null) {
    const item = trigger?.closest('li')
    window.requestAnimationFrame(() => {
      if (trigger?.isConnected && !(trigger as HTMLButtonElement).disabled) return
      const target = item?.isConnected ? item.querySelector<HTMLElement>('.notification-destination') : null
      ;(target ?? closeRef.current)?.focus({ preventScroll: true })
    })
  }

  function markRead(notificationId: string, trigger?: HTMLElement) {
    try {
      service.markAsRead(notificationId)
      onChange()
      if (trigger) keepFocusInPanel(trigger)
      if (!getPersistenceStatus().persistent) onFeedback(t('Leitura mantida somente nesta sessão porque o armazenamento local está indisponível.'), 'warning')
    } catch (error) {
      onFeedback(error instanceof Error ? error.message : t('Não foi possível atualizar esta notificação demonstrativa.'), 'error')
    }
  }

  function markAllRead(trigger: HTMLElement) {
    try {
      const count = service.markAllAsRead()
      onChange()
      keepFocusInPanel(trigger)
      if (count > 0) onFeedback(count === 1 ? t('1 notificação demonstrativa marcada como lida.') : t('{count} notificações demonstrativas marcadas como lidas.', { count }))
    } catch (error) {
      onFeedback(error instanceof Error ? error.message : t('Não foi possível atualizar as notificações demonstrativas.'), 'error')
    }
  }

  function openDestination(notification: DemoNotification) {
    markRead(notification.id)
    if (notification.kind === 'connection_invite') {
      // Keep the panel mounted so returning from the related profile restores
      // the notification context and its focused destination control.
      onOpenProfile(notification.profileId)
    } else {
      setOpen(false)
      onOpenEvent(notification.eventId)
    }
  }

  function describe(notification: DemoNotification) {
    if (notification.kind === 'connection_invite') {
      const profile = profiles.find((item) => item.id === notification.profileId)
      return profile ? t('{displayName} enviou um convite de exemplo para o seu perfil.', { displayName: profile.displayName }) : t('Há um convite de conexão fictício nesta demonstração.')
    }
    const event = events.find((item) => item.id === notification.eventId)
    const eventTitle = event?.title ?? 'encontro demonstrativo'
    return notification.action === 'registered'
      ? t('Sua inscrição local em “{eventTitle}” foi atualizada.', { eventTitle: eventTitle })
      : t('O cancelamento local da inscrição em “{eventTitle}” foi atualizado.', { eventTitle: eventTitle })
  }

  return <div className="notification-center">
    <button ref={triggerRef} type="button" className="notification-trigger" aria-label={unreadCount ? t('Notificações demonstrativas, {count} {unread}', { count: unreadCount, unread: unreadLabel }) : t('Notificações demonstrativas')} aria-expanded={open} aria-controls={open ? 'notification-panel' : undefined} onClick={togglePanel}>
      <span aria-hidden="true">♢</span><span className="notification-trigger-label">{t('Notificações')}</span>{unreadCount > 0 && <><span className="notification-count" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span><span className="sr-only">{unreadCount} {unreadCount === 1 ? t('notificação não lida') : t('notificações não lidas')}</span></>}
    </button>
    {open && <section className="notification-panel" id="notification-panel" aria-label={t('Central de notificações demonstrativas')}>
      <div className="notification-panel-heading"><div><b>{t('Notificações')}</b><small>{unreadCount} {unreadLabel} · {t('{count} no total', { count: notifications.length })}</small></div><button type="button" ref={closeRef} className="notification-close" onClick={closePanel} aria-label={t('Fechar notificações')}>×</button></div>
      <p className="notification-local-notice">{t('Demonstração local: itens fictícios do estado deste navegador. Nenhum aviso chega de outros usuários ou servidores.')}</p>
      <button type="button" className="notification-settings-trigger" aria-expanded={preferencesOpen} aria-controls={preferencesOpen ? 'notification-preferences' : undefined} onClick={() => setPreferencesOpen((value) => !value)}>{preferencesOpen ? t('Ocultar preferências locais') : t('Preferências locais')}</button>
      {preferencesOpen && <fieldset className="notification-preferences" id="notification-preferences">
        <legend>{t('Avisos nesta demonstração')}</legend>
        <p>{t('Desativar uma categoria remove os avisos locais existentes dela e impede novos registros dessa categoria. Isso não altera comunicações reais.')}</p>
        <label><input type="checkbox" checked={preferences.connectionInvites} onChange={(event) => setPreference('connectionInvites', event.target.checked)} />{' '}{t('Convites fictícios de conexão')}</label>
        <label><input type="checkbox" checked={preferences.eventActivity} onChange={(event) => setPreference('eventActivity', event.target.checked)} />{' '}{t('Atividade local de encontros')}</label>
      </fieldset>}
      <button type="button" className="notification-read-all" onClick={(event) => markAllRead(event.currentTarget)} disabled={unreadCount === 0}>{t('Marcar todas como lidas')}</button>
      {notifications.length === 0 ? <div className="notification-empty"><div role="status"><span className="empty-state-mark" aria-hidden="true">✧</span><b>{t('Nenhuma notificação demonstrativa')}</b><p>{t('Nenhum aviso local foi gerado ainda. Um convite fictício ou uma inscrição em encontro pode criar avisos de exemplo aqui.')}</p></div>{events[0] && <button type="button" className="notification-destination" onClick={() => onOpenEvent(events[0].id)}>{t('Explorar encontros demonstrativos')}</button>}</div> : <ul className="notification-list">
        {notifications.map((notification) => {
          const relatedEvent = notification.kind === 'event_registration' ? events.find((event) => event.id === notification.eventId) : undefined
          const relatedProfile = notification.kind === 'connection_invite' ? profiles.find((profile) => profile.id === notification.profileId) : undefined
          const hasDestination = notification.kind === 'connection_invite' ? Boolean(relatedProfile) : Boolean(relatedEvent)
          return <li className={`notification-item ${notification.readAt ? 'read' : 'unread'}`} key={notification.id}>
            <div className="notification-item-heading"><b>{notificationTitle(notification)}</b><span className="notification-state">{notification.readAt ? t('Lida') : t('Não lida')}</span></div>
            <p>{describe(notification)}</p>
            {hasDestination && <button type="button" className="notification-destination" onClick={() => openDestination(notification)}>{notification.kind === 'connection_invite' ? t('Abrir perfil de {displayName}', { displayName: relatedProfile?.displayName ?? '' }) : t('Abrir encontro: {title}', { title: relatedEvent?.title ?? '' })}</button>}
            {!notification.readAt && <button type="button" className="notification-mark-read" onClick={(event) => markRead(notification.id, event.currentTarget)} aria-label={t('Marcar como lida: {value}', { value: describe(notification) })}>{t('Marcar como lida')}</button>}
          </li>
        })}
      </ul>}
    </section>}
  </div>
}
