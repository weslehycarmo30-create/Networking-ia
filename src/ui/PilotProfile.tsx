// OLIMPO-113: profiles of the pilot. The person edits their own; other people's can be blocked or reported.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { demoAvatars } from '../data/demo'
import { territories } from '../data/territories'
import type { TerritoryId } from '../domain/models'
import { t } from '../i18n/index'
import type { CommunityService, Member, MemberProfile } from '../services/contracts'
import type { createDrafts } from '../services/room-feed'
import { avatarEmoji, type ReportTarget } from './PilotCity'

const splitInterests = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean)

function EditProfile({ profile, community, drafts, explain, onSaved, onCancel }: { profile: MemberProfile; community: CommunityService; drafts: ReturnType<typeof createDrafts>; explain: (failure: unknown) => string; onSaved: (profile: MemberProfile) => void; onCancel: () => void }) {
  const saved = { displayName: profile.displayName, avatarId: profile.avatarId, bio: profile.bio, interests: profile.interests.join(', '), affinities: profile.affinities }
  const [kept] = useState(() => drafts.getForm<typeof saved>('profile'))
  const [form, show] = useState({ ...saved, ...kept })
  const setForm = (next: typeof saved) => { show(next); drafts.setForm('profile', next) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const changed = await community.updateProfile({ ...form, interests: splitInterests(form.interests) })
      drafts.setForm('profile', null)
      onSaved(changed)
    } catch (failure) { setError(explain(failure)); setBusy(false) }
  }
  const toggle = (id: TerritoryId) => setForm({ ...form, affinities: form.affinities.includes(id) ? form.affinities.filter((item) => item !== id) : [...form.affinities, id] })
  return <form className="pilot-form" onSubmit={save}>
    {kept && <p className="pilot-notice" role="status">{t('Recuperamos o que você ainda não tinha salvado. Cancelar volta ao que está no servidor.')}</p>}
    <label htmlFor="edit-name">{t('Nome que os membros veem')}</label>
    <input id="edit-name" required minLength={2} maxLength={40} value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} />
    <label htmlFor="edit-bio">{t('Bio, até 280 caracteres')}</label>
    <textarea id="edit-bio" rows={3} maxLength={280} value={form.bio} onChange={(event) => setForm({ ...form, bio: event.target.value })} />
    <label htmlFor="edit-interests">{t('Interesses, separados por vírgula (até 8)')}</label>
    <input id="edit-interests" maxLength={250} value={form.interests} onChange={(event) => setForm({ ...form, interests: event.target.value })} />
    <fieldset className="pilot-avatars"><legend>{t('Seu avatar')}</legend>{demoAvatars.map((avatar) => <label key={avatar.id}><input type="radio" name="edit-avatar" checked={form.avatarId === avatar.id} onChange={() => setForm({ ...form, avatarId: avatar.id })} /><span aria-hidden="true">{avatar.emoji}</span> {avatar.label}</label>)}</fieldset>
    <fieldset className="pilot-avatars"><legend>{t('Salas de que você mais gosta')}</legend>{territories.map((room) => <label key={room.id}><input type="checkbox" checked={form.affinities.includes(room.id as TerritoryId)} onChange={() => toggle(room.id as TerritoryId)} />{room.name}</label>)}</fieldset>
    <div role="alert">{error && <p className="pilot-error">{error}</p>}</div>
    <div className="pilot-actions"><button type="button" disabled={busy} onClick={() => { drafts.setForm('profile', null); onCancel() }}>{t('Cancelar')}</button><button type="submit" className="primary-button" disabled={busy}>{busy ? t('Salvando…') : t('Salvar perfil')}</button></div>
  </form>
}

export default function PilotProfile({ community, drafts, memberId, own, blocked, reported, explain, accountPanel, onRecheck, onBack, onOpenProfile, onChangeBlock, onReport }: {
  community: CommunityService
  drafts: ReturnType<typeof createDrafts>
  memberId: string
  own: boolean
  blocked: Member[]
  reported: string[]
  explain: (failure: unknown) => string
  accountPanel: ReactNode
  onRecheck: () => Promise<void>
  onBack: () => void
  onOpenProfile: (memberId: string) => void
  onChangeBlock: (person: Member, block: boolean) => Promise<void>
  onReport: (target: ReportTarget) => void
}) {
  const [profile, setProfile] = useState<MemberProfile | 'loading' | 'gone' | 'failed'>('loading')
  const [editing, setEditing] = useState(() => own && !!drafts.getForm('profile'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    setProfile('loading')
    try {
      const found = await community.getProfile(memberId)
      // To a suspended person the server shows nobody, not an error.
      if (!found) void onRecheck()
      setProfile(found ?? 'gone')
    } catch (failure) { setError(explain(failure)); setProfile('failed') }
  }, [community, memberId, explain, onRecheck])
  useEffect(() => { void load() }, [load])

  async function changeBlock(person: Member, block: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await onChangeBlock(person, block) } catch (failure) { setError(explain(failure)) } finally { setBusy(false) }
  }
  const isBlocked = blocked.some((person) => person.id === memberId)

  return <main className="pilot-page">
    <button type="button" className="back-link room-back" onClick={onBack}><span aria-hidden="true">←</span> {t('Voltar')}</button>
    <div role="alert">{error && <p className="pilot-error">{error}</p>}</div>
    {profile === 'loading' ? <p role="status">{t('Carregando…')}</p>
      : profile === 'failed' ? <button type="button" className="primary-button" onClick={() => void load()}>{t('Tentar de novo')}</button>
      : profile === 'gone' ? <p>{t('Este perfil não existe mais.')}</p>
      : editing ? <><h1>{t('Editar perfil')}</h1><EditProfile profile={profile} community={community} drafts={drafts} explain={explain} onCancel={() => setEditing(false)} onSaved={(saved) => { setProfile(saved); setEditing(false) }} /></>
      : <>
        <div className="pilot-person"><span aria-hidden="true">{avatarEmoji(profile.avatarId)}</span><div><h1>{profile.displayName}</h1><p>@{profile.handle}</p></div></div>
        {profile.bio && <p className="pilot-bio">{profile.bio}</p>}
        {profile.interests.length > 0 && <><h2>{t('Interesses')}</h2><ul className="pilot-tags">{profile.interests.map((item) => <li key={item}>{item}</li>)}</ul></>}
        {profile.affinities.length > 0 && <><h2>{t('Salas preferidas')}</h2><ul className="pilot-tags">{territories.filter((room) => profile.affinities.includes(room.id as TerritoryId)).map((room) => <li key={room.id}>{room.name}</li>)}</ul></>}
        <div className="pilot-actions">{own ? <button type="button" onClick={() => setEditing(true)}>{t('Editar perfil')}</button> : <>
          <button type="button" disabled={busy} onClick={() => void changeBlock(profile, !isBlocked)}>{isBlocked ? t('Desbloquear') : t('Bloquear')}</button>
          <button type="button" disabled={reported.includes(profile.id)} onClick={() => onReport({ targetType: 'profile', targetId: profile.id, label: t('perfil de {name}', { name: profile.displayName }) })}>{reported.includes(profile.id) ? t('Perfil já denunciado') : t('Denunciar perfil')}</button>
        </>}</div>
        {!own && <p className="safety-note">{t('Ao bloquear, você deixa de ver as mensagens e reações dessa pessoa. Ela não é avisada e ainda pode ver o que você escreve nas salas.')}</p>}
      </>}
    {own && <>
      <section className="networking-panel pilot-account" aria-labelledby="pilot-blocked-title"><h2 id="pilot-blocked-title">{t('Pessoas bloqueadas')}</h2>
        {blocked.length === 0 ? <p>{t('Você não bloqueou ninguém.')}</p> : <ul className="pilot-blocked">{blocked.map((person) => <li key={person.id}><button type="button" className="pilot-author" onClick={() => onOpenProfile(person.id)}>{person.displayName} @{person.handle}</button><button type="button" disabled={busy} aria-label={t('Desbloquear {name}', { name: person.displayName })} onClick={() => void changeBlock(person, false)}>{t('Desbloquear')}</button></li>)}</ul>}
      </section>
      {accountPanel}
    </>}
  </main>
}
