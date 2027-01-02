// OLIMPO-113: the city of the pilot. Everything here comes from the server; the fictional people,
// counts, events and notifications of the demo are never loaded into these screens.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { territories } from '../data/territories'
import { demoAvatars } from '../data/demo'
import { t } from '../i18n/index'
import { AccountError } from '../services/account-errors'
import type { CommunityService, Member, Role, StaffService } from '../services/contracts'
import type { ReportTargetType } from '../domain/models'
import { createDrafts } from '../services/room-feed'
import { isStaff } from '../services/staff-rules'
import LocalePicker from './LocalePicker'
import PilotConfirm, { type Confirmation } from './PilotConfirm'
import PilotProfile from './PilotProfile'
import PilotReport from './PilotReport'
import PilotRoom from './PilotRoom'
import PilotStaff, { type StaffTab } from './PilotStaff'

export const avatarEmoji = (avatarId: string) => (demoAvatars.find((avatar) => avatar.id === avatarId) ?? demoAvatars[0]).emoji
export type ReportTarget = { targetType: ReportTargetType; targetId: string; label: string }
type Screen = { name: 'plaza' } | { name: 'staff'; tab: StaffTab } | { name: 'room'; roomId: string } | { name: 'profile'; memberId: string; back: Screen }

export default function PilotCity({ community, staff, memberId, role, accountPanel, onRecheck }: {
  community: CommunityService
  staff: StaffService
  memberId: string
  role: Role
  accountPanel: ReactNode
  onRecheck: () => Promise<void>
}) {
  const [drafts] = useState(() => createDrafts(window.localStorage, memberId))
  const [screen, setScreen] = useState<Screen>({ name: 'plaza' })
  const [blocked, setBlocked] = useState<Member[] | null>(null)
  const [reported, setReported] = useState<string[]>([])
  const [reporting, setReporting] = useState<ReportTarget | null>(null)
  const [confirming, setConfirming] = useState<Confirmation | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  /** Text for the person, and a look at the account when the answer suggests it changed. */
  const explain = useCallback((failure: unknown): string => {
    const known = failure instanceof AccountError ? failure : new AccountError('unknown')
    if (known.code === 'session-expired' || known.code === 'not-allowed') void onRecheck()
    return known.message
  }, [onRecheck])

  const loadOwnLists = useCallback(async () => {
    setError('')
    try {
      const [people, items] = await Promise.all([community.listBlocked(), community.listReported()])
      setBlocked(people)
      setReported(items)
    } catch (failure) { setError(explain(failure)) }
  }, [community, explain])
  useEffect(() => { void loadOwnLists() }, [loadOwnLists])

  const go = (next: Screen) => { setNotice(''); setScreen(next); window.scrollTo(0, 0) }
  const openProfile = (id: string) => { if (screen.name !== 'profile') go({ name: 'profile', memberId: id, back: screen }); else if (screen.memberId !== id) go({ ...screen, memberId: id }) }
  const back = useRef<() => boolean>(() => false)
  back.current = () => {
    // The same as its Cancel: it knows what is on its way to the server and what was typed.
    if (reporting || confirming) { document.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true })); return true }
    if (screen.name === 'plaza') return false
    go(screen.name === 'profile' ? screen.back : { name: 'plaza' })
    return true
  }
  useEffect(() => {
    const target = window as Window & { olimpoBack?: () => boolean }
    target.olimpoBack = () => back.current()
    return () => { delete target.olimpoBack }
  }, [])

  async function changeBlock(person: Member, block: boolean) {
    await (block ? community.block(person.id) : community.unblock(person.id))
    setBlocked((people) => [...(people ?? []).filter((item) => item.id !== person.id), ...(block ? [person] : [])])
    setNotice(block ? t('{displayName} foi bloqueado. As mensagens dessa pessoa não aparecem mais para você.', { displayName: person.displayName }) : t('{displayName} foi desbloqueado.', { displayName: person.displayName }))
  }

  const room = screen.name === 'room' ? territories.find((item) => item.id === screen.roomId) : undefined
  const own = screen.name === 'profile' && screen.memberId === memberId
  return <div className="app-shell pilot">
    <header className="topbar">
      <button className="wordmark" onClick={() => go({ name: 'plaza' })} aria-label={t('OLIMPO, início')}><span className="brand-mark">O</span><span>OLIMPO<small>{t('CIDADE DAS IDEIAS')}</small></span></button>
      <nav className="top-nav" aria-label={t('Navegação principal')}>
        <button type="button" className={screen.name === 'plaza' ? 'selected' : ''} aria-current={screen.name === 'plaza' ? 'page' : undefined} onClick={() => go({ name: 'plaza' })}>{t('Praça')}</button>
        {isStaff(role) && <button type="button" className={screen.name === 'staff' ? 'selected' : ''} aria-current={screen.name === 'staff' ? 'page' : undefined} onClick={() => go({ name: 'staff', tab: 'reports' })}>{t('Equipe')}</button>}
        <button type="button" className={own ? 'selected' : ''} aria-current={own ? 'page' : undefined} onClick={() => openProfile(memberId)}>{t('Perfil')}</button>
      </nav>
      <LocalePicker />
    </header>
    <p className="demo-storage-status"><span><b>{t('PILOTO')}</b> {t('· Pessoas e conversas reais. Ainda não estão no piloto: encontros, busca de membros, conexões, avisos, mensagens salvas e a cidade 3D.')}</span></p>
    <div role="status">{notice && <p className="pilot-notice">{notice}</p>}</div>

    {/* Without the list of blocked people, a room could show someone the person chose not to see. */}
    {blocked === null ? <main className="pilot-page">{error
      ? <><p className="pilot-error" role="alert">{error}</p><button type="button" className="primary-button" onClick={() => void loadOwnLists()}>{t('Tentar de novo')}</button></>
      : <p role="status">{t('Carregando…')}</p>}</main>
    : room ? <PilotRoom key={room.id} room={room} community={community} memberId={memberId} blocked={blocked} reported={reported} drafts={drafts} staff={isStaff(role)} explain={explain} onRecheck={onRecheck} onBack={() => go({ name: 'plaza' })} onOpenProfile={openProfile} onReport={setReporting} />
    : screen.name === 'profile' ? <PilotProfile key={screen.memberId} community={community} drafts={drafts} memberId={screen.memberId} own={own} blocked={blocked} reported={reported} explain={explain} accountPanel={accountPanel} onRecheck={onRecheck} onBack={() => go(screen.back)} onOpenProfile={openProfile} onChangeBlock={changeBlock} onReport={setReporting} />
    : screen.name === 'staff' && isStaff(role) ? <PilotStaff staff={staff} community={community} me={{ id: memberId, role }} tab={screen.tab} explain={explain} onTab={(tab) => go({ name: 'staff', tab })} onRecheck={onRecheck} onConfirm={setConfirming} onNotice={setNotice} onOpenProfile={openProfile} />
    : <main className="pilot-page">
      <h1>{t('Praça Central')}</h1>
      <p>{t('Escolha uma sala para conversar com os membros do piloto.')}</p>
      <div className="pilot-rooms">{territories.map((item) => <button type="button" key={item.id} style={{ '--territory': item.color } as CSSProperties} onClick={() => go({ name: 'room', roomId: item.id })}>
        <span aria-hidden="true">{item.symbol}</span><span><b>{item.name}</b><small>{item.domain}</small><span>{item.description}</span>{drafts.get(item.id) && <em>{t('Você tem um rascunho aqui')}</em>}</span>
      </button>)}</div>
    </main>}

    {confirming && <PilotConfirm request={confirming} explain={explain} onClose={() => setConfirming(null)} />}
    {reporting && <PilotReport target={reporting} community={community} drafts={drafts} explain={explain} onCancel={() => setReporting(null)} onDone={(already) => {
      setReported((items) => [...items, reporting.targetId])
      // The back button may have closed this one and another may be open.
      setReporting((open) => open === reporting ? null : open)
      setNotice(already ? t('Você já denunciou este item.') : t('Denúncia registrada para a equipe do piloto.'))
    }} />}
  </div>
}
