// OLIMPO-105: blocked people, rules of use and in-app feedback, on the user's own profile.
// Everything stays on this device: nobody receives the feedback yet, and the text says so.
import { useState, type FormEvent } from 'react'
import type { FeedbackKind, Profile } from '../domain/models'
import type { SafetyService } from '../services/contracts'
import CommunityRules from './CommunityRules'
import { t } from '../i18n/index'

const feedbackKinds: { value: FeedbackKind; label: string }[] = [
  { value: 'safety', label: t('Segurança ou denúncia') },
  { value: 'problem', label: t('Problema no app') },
  { value: 'suggestion', label: t('Sugestão') },
]
const feedbackLimit = 1000

export default function SafetyCenter({ safety, findProfile, onChange, onOpenProfile }: {
  safety: SafetyService
  findProfile: (profileId: Profile['id']) => Profile | undefined
  onChange: (message: string) => void
  onOpenProfile: (profileId: Profile['id']) => void
}) {
  const [kind, setKind] = useState<FeedbackKind | ''>('')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const blocked = safety.listBlocked().flatMap((id) => { const person = findProfile(id); return person ? [person] : [] })
  const sent = safety.listFeedback()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!kind) return
    try {
      safety.sendFeedback(kind, text)
      setKind('')
      setText('')
      setError('')
      onChange(t('Mensagem guardada somente neste aparelho. Ninguém a recebe por enquanto.'))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Não foi possível guardar a mensagem.'))
    }
  }

  return <section className="networking-panel safety-center" aria-labelledby="safety-center-title">
    <h2 id="safety-center-title">{t('Segurança e regras')}</h2>

    <div className="network-group" aria-labelledby="blocked-title">
      <h3 id="blocked-title">{t('Pessoas bloqueadas')}{' '}<span>{blocked.length}</span></h3>
      <p className="safety-note">{t('Quem você bloqueia some das conversas, das listas de pessoas e da busca de membros. O bloqueio fica só neste aparelho.')}</p>
      {blocked.length === 0 && <p className="network-empty"><span className="empty-state-mark" aria-hidden="true">✧</span>{t('Você não bloqueou ninguém.')}</p>}
      {blocked.map((person) => <article className="network-row" key={person.id}>
        <button type="button" className="network-person" onClick={() => onOpenProfile(person.id)}><span aria-hidden="true">{person.avatar.emoji}</span><span><b>{person.displayName}</b><small>{person.handle}{' '}{t('· Bloqueado')}</small></span></button>
        <button type="button" className="network-cancel safety-unblock" onClick={() => { safety.unblock(person.id); onChange(t('{displayName} foi desbloqueado.', { displayName: person.displayName })) }} aria-label={`Desbloquear ${person.displayName}`}>{t('Desbloquear')}</button>
      </article>)}
    </div>

    <details className="network-group safety-rules">
      <summary>{t('Regras de uso')}{' '}{safety.hasAcceptedRules() ? t('· aceitas') : t('· ainda não aceitas')}</summary>
      <CommunityRules headingId="profile-rules-title" />
    </details>

    <form className="network-group safety-feedback" aria-labelledby="feedback-title" onSubmit={submit}>
      <h3 id="feedback-title">{t('Feedback e denúncia')}</h3>
      <p className="safety-warning" role="note" id="feedback-local-note"><b>{t('Hoje a mensagem fica só neste aparelho e ninguém a recebe.')}</b>{' '}{t('Ainda não há equipe de moderação nem servidor. Em caso de perigo, procure as autoridades (no Brasil, Disque 100 ou 190).')}</p>
      <label htmlFor="feedback-kind">{t('Assunto')}</label>
      <select id="feedback-kind" required value={kind} onChange={(event) => setKind(event.target.value as FeedbackKind | '')}>
        <option value="" disabled>{t('Selecione o assunto')}</option>
        {feedbackKinds.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select>
      <label htmlFor="feedback-text">{t('Mensagem')}{' '}<span>{t('até {count} caracteres', { count: feedbackLimit })}</span></label>
      <textarea id="feedback-text" rows={4} maxLength={feedbackLimit} value={text} aria-describedby="feedback-local-note" onChange={(event) => setText(event.target.value)} placeholder={t('Conte o que aconteceu, sem dados pessoais.')} />
      {error && <p className="demo-transfer-error" role="alert">{error}</p>}
      <button type="submit" className="safety-feedback-send" disabled={!kind || !text.trim()}>{t('Guardar neste aparelho')}</button>
      {sent.length > 0 && <p className="safety-note">{sent.length === 1 ? t('1 mensagem guardada') : t('{count} mensagens guardadas', { count: sent.length })}{' '}{t('neste aparelho, sem envio.')}</p>}
    </form>
  </section>
}
