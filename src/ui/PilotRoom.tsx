// OLIMPO-113: a room of the pilot. Looks for changes every few seconds while the page is visible
// (docs/SERVIDOR.md says why not a permanent connection).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import type { MessageReactionEmoji, TerritoryRoom } from '../domain/models'
import { getLocale, t } from '../i18n/index'
import type { CommunityService, Member, RoomMessage } from '../services/contracts'
import { changesSince, FULL_RELOAD_MS, mergeChanges, nextPollDelay, type createDrafts } from '../services/room-feed'
import { avatarEmoji, type ReportTarget } from './PilotCity'

const PAGE = 50
const reactionOptions: { emoji: MessageReactionEmoji; label: string }[] = [
  { emoji: '👍', label: t('Gostei') },
  { emoji: '💡', label: t('Ideia') },
  { emoji: '❤️', label: t('Adorei') },
]
const today = () => new Date().toDateString()
const formatTime = (value: string) => {
  const date = new Date(value)
  return new Intl.DateTimeFormat(getLocale(), date.toDateString() === today() ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date)
}

export default function PilotRoom({ room, community, memberId, blocked, reported, drafts, explain, onRecheck, onBack, onOpenProfile, onReport }: {
  room: TerritoryRoom
  community: CommunityService
  memberId: string
  blocked: Member[]
  reported: string[]
  drafts: ReturnType<typeof createDrafts>
  explain: (failure: unknown) => string
  onRecheck: () => Promise<void>
  onBack: () => void
  onOpenProfile: (memberId: string) => void
  onReport: (target: ReportTarget) => void
}) {
  const [messages, setMessages] = useState<RoomMessage[] | null>(null)
  const [hasEarlier, setHasEarlier] = useState(false)
  const [connection, setConnection] = useState('')
  const [text, setText] = useState(() => drafts.get(room.id))
  const [replyToId, setReplyToId] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState<{ id: string; text: string } | null>(null)
  const current = useRef<RoomMessage[] | null>(null)
  const lastAttempt = useRef<{ id: string; text: string; replyToId: string | null } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const atEnd = useRef(true)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const show = (next: RoomMessage[]) => { current.current = next; setMessages(next) }

  /** One reading at a time, so an older answer never replaces a newer one. */
  const refresh = useCallback((full: boolean) => {
    const next = queue.current.catch(() => undefined).then(async () => {
      const shown = current.current
      const since = shown && !full ? changesSince(shown) : null
      if (shown && since) { show(mergeChanges(shown, await community.listChanges(room.id, since))); return }
      const limit = Math.min(Math.max(PAGE, shown?.length ?? 0), 500)
      const latest = await community.listMessages(room.id, { limit })
      show(latest)
      setHasEarlier(latest.length === limit)
    })
    queue.current = next
    return next
  }, [community, room.id])

  useEffect(() => {
    let stopped = false
    let timer = 0
    let failures = 0
    let lastFull = 0
    const tick = async () => {
      window.clearTimeout(timer)
      if (stopped || document.hidden) return
      // A full reading now and then also takes out messages of deleted accounts, and notices a suspension.
      const full = Date.now() - lastFull > FULL_RELOAD_MS
      try {
        await refresh(full)
        if (full) { if (lastFull) void onRecheck(); lastFull = Date.now() }
        failures = 0
        if (!stopped) setConnection('')
      } catch (failure) {
        failures += 1
        if (!stopped) setConnection(explain(failure))
      }
      window.clearTimeout(timer)
      if (!stopped) timer = window.setTimeout(() => void tick(), nextPollDelay(failures))
    }
    const now = () => void tick()
    now()
    document.addEventListener('visibilitychange', now)
    window.addEventListener('online', now)
    return () => { stopped = true; window.clearTimeout(timer); document.removeEventListener('visibilitychange', now); window.removeEventListener('online', now) }
  }, [refresh, explain, onRecheck])

  // Follows the conversation only when the person is already at the end of it.
  useLayoutEffect(() => { if (atEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight }, [messages])

  const blockedIds = new Set(blocked.map((person) => person.id))
  const visible = (messages ?? []).filter((message) => !blockedIds.has(message.author.id))
  const replySource = replyToId ? visible.find((message) => message.id === replyToId) : undefined
  const change = (value: string) => { setText(value); drafts.set(room.id, value) }

  async function loadEarlier() {
    const first = current.current?.[0]
    if (!first || busy) return
    setBusy(true)
    try {
      const earlier = await community.listMessages(room.id, { limit: PAGE, before: first.createdAt })
      atEnd.current = false
      const known = new Set(current.current?.map((message) => message.id))
      show([...earlier.filter((message) => !known.has(message.id)), ...(current.current ?? [])])
      setHasEarlier(earlier.length === PAGE)
    } catch (failure) { setConnection(explain(failure)) } finally { setBusy(false) }
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (busy || !text.trim()) return
    // The same text again after a failure is the same message: the first try may have arrived.
    const last = lastAttempt.current
    const attempt = last && last.text === text && last.replyToId === replyToId ? last : { id: crypto.randomUUID(), text, replyToId }
    lastAttempt.current = attempt
    setBusy(true)
    setError('')
    try {
      await community.sendMessage({ id: attempt.id, roomId: room.id, text: attempt.text, replyToId: attempt.replyToId })
      lastAttempt.current = null
      atEnd.current = true
      change('')
      setReplyToId(null)
      await refresh(false).catch(() => undefined)
    } catch (failure) { setError(explain(failure)) } finally {
      setBusy(false)
      input.current?.focus()
    }
  }

  async function act(messageId: string, task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setActionError(null)
    try {
      await task()
      await refresh(false).catch(() => undefined)
    } catch (failure) { setActionError({ id: messageId, text: explain(failure) }) } finally { setBusy(false) }
  }
  const saveEdit = (event: FormEvent) => {
    event.preventDefault()
    if (editing) void act(editing.id, async () => { await community.editMessage(editing.id, editing.text); setEditing(null) })
  }

  return <main className="room-page pilot-room">
    <button type="button" className="back-link room-back" onClick={onBack}><span aria-hidden="true">←</span> {t('Voltar à Praça Central')}</button>
    <section className="room-heading"><span className="room-icon" aria-hidden="true" style={{ '--territory': room.color } as CSSProperties}>{room.symbol}</span><div><div className="eyebrow">{room.domain}</div><h1>{room.name}</h1><p>{room.description}</p></div></section>
    <section className="chat-panel" aria-label={t('Conversa em {name}', { name: room.name })}>
      <div role="status">{connection && <p className="pilot-error">{connection} {messages && t('As mensagens abaixo podem estar desatualizadas.')}</p>}</div>
      <div className="message-list" ref={list} role="log" aria-label={t('Mensagens')} tabIndex={0} onScroll={(event) => { const box = event.currentTarget; atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60 }}>
        {messages === null && !connection && <p role="status">{t('Carregando…')}</p>}
        {hasEarlier && <button type="button" className="pilot-earlier" disabled={busy} onClick={() => void loadEarlier()}>{t('Carregar mensagens anteriores')}</button>}
        {messages !== null && visible.length === 0 && <p className="message-empty">{t('Ainda não há mensagens nesta sala. Escreva a primeira.')}</p>}
        {visible.map((message) => {
          const own = message.author.id === memberId
          const source = message.replyToId ? messages?.find((item) => item.id === message.replyToId) : undefined
          const mine = message.reactions.find((reaction) => reaction.memberId === memberId)?.emoji
          const name = message.author.displayName
          return <article key={message.id} className={`message ${own ? 'own-message' : ''} ${message.removed ? 'message-deleted' : ''}`}>
            <span className="message-avatar" aria-hidden="true">{avatarEmoji(message.author.avatarId)}</span>
            <div className="message-body">
              <div><b><button type="button" className="pilot-author" onClick={() => onOpenProfile(message.author.id)}>{name}</button>{own && <span className="message-you">{t('VOCÊ')}</span>}</b><time dateTime={message.createdAt}>{formatTime(message.createdAt)}{message.edited && !message.removed && ` · ${t('editada')}`}</time></div>
              {message.replyToId && <div className="message-reply-context">{source && !source.removed && !blockedIds.has(source.author.id)
                ? <><b>{t('Resposta a')} {source.author.displayName}</b><blockquote>{source.text.length > 120 ? `${source.text.slice(0, 120)}…` : source.text}</blockquote></>
                : <b>{t('Resposta a uma mensagem que não está visível')}</b>}</div>}
              {editing?.id === message.id && !message.removed
                ? <form className="message-edit-form" onSubmit={saveEdit}><label htmlFor={`edit-${message.id}`}>{t('Editar sua mensagem · até 300 caracteres')}</label><textarea id={`edit-${message.id}`} autoFocus maxLength={300} value={editing.text} onChange={(event) => setEditing({ ...editing, text: event.target.value })} /><div><button type="submit" disabled={busy || !editing.text.trim()}>{t('Salvar edição')}</button><button type="button" onClick={() => setEditing(null)}>{t('Cancelar')}</button></div></form>
                : <p>{message.removed ? t('Esta mensagem foi removida.') : message.text}</p>}
            </div>
            {!message.removed && <>
              <div className="message-reactions" role="group" aria-label={t('Reações à mensagem de {name}', { name })}>{reactionOptions.map(({ emoji, label }) => {
                const count = message.reactions.filter((reaction) => reaction.emoji === emoji && !blockedIds.has(reaction.memberId)).length
                return <button type="button" key={emoji} className={`message-reaction ${mine === emoji ? 'selected' : ''}`} aria-pressed={mine === emoji} aria-label={`${label}: ${count}`} disabled={busy} onClick={() => void act(message.id, () => community.react(message.id, mine === emoji ? null : emoji))}><span aria-hidden="true">{emoji}</span>{count > 0 && <span>{count}</span>}</button>
              })}</div>
              {removing === message.id
                ? <div className="pilot-message-actions" role="group" aria-label={t('Remover esta mensagem?')}><span>{t('Remover esta mensagem?')}</span><button type="button" autoFocus onClick={() => setRemoving(null)}>{t('Manter')}</button><button type="button" disabled={busy} onClick={() => void act(message.id, async () => { await community.removeMessage(message.id); setRemoving(null) })}>{t('Remover')}</button></div>
                : <div className="pilot-message-actions">
                  <button type="button" onClick={() => { setReplyToId(message.id); input.current?.focus() }}>{t('Responder')}</button>
                  {own ? <><button type="button" onClick={() => { setActionError(null); setEditing({ id: message.id, text: message.text }) }}>{t('Editar')}</button><button type="button" onClick={() => setRemoving(message.id)}>{t('Remover')}</button></>
                    : reported.includes(message.id) ? <span>{t('Denunciada')}</span>
                    : <button type="button" onClick={() => onReport({ targetType: 'message', targetId: message.id, label: t('mensagem de {name}', { name }) })}>{t('Denunciar')}</button>}
                </div>}
            </>}
            {actionError?.id === message.id && <p className="pilot-error" role="alert">{actionError.text}</p>}
          </article>
        })}
      </div>
      <form className="pilot-compose" onSubmit={send}>
        {replyToId && <div className="pilot-replying"><span>{replySource ? `${t('Resposta a')} ${replySource.author.displayName}: ${replySource.text.slice(0, 80)}` : t('Resposta a uma mensagem que não está visível')}</span><button type="button" onClick={() => setReplyToId(null)}>{t('Cancelar resposta')}</button></div>}
        <label htmlFor="pilot-message">{t('Sua mensagem')} <span>{text.length}/300</span></label>
        <textarea id="pilot-message" ref={input} rows={2} maxLength={300} value={text} readOnly={busy} onChange={(event) => change(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} />
        <div role="alert">{error && <p className="pilot-error">{error} {t('Seu texto continua aqui.')}</p>}</div>
        <button type="submit" className="primary-button" disabled={busy || !text.trim()}>{busy ? t('Enviando…') : t('Enviar')}</button>
      </form>
    </section>
  </main>
}
