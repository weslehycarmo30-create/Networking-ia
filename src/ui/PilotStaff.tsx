// OLIMPO-114: the screen of moderators and administrators. It hides what does not apply to the person
// (src/services/staff-rules.ts); the database refuses it anyway.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { territories } from '../data/territories'
import { getLocale, t } from '../i18n/index'
import { AccountError } from '../services/account-errors'
import type { CommunityService, Member, OpenInvite, Role, StaffAction, StaffMember, StaffReport, StaffService } from '../services/contracts'
import { canChangeRole, canSuspend, createInvite } from '../services/staff-rules'
import { STAFF_MEMBERS, STAFF_PAGE } from '../services/supabase-staff'
import type { Confirmation } from './PilotConfirm'
import { reasons } from './ReportDialog'

export const roleNames: Record<Role, string> = { participant: t('Participante'), moderator: t('Moderador'), admin: t('Administrador') }
export type StaffTab = 'reports' | 'members' | 'log' | 'invite'
const tabNames: Record<StaffTab, string> = { reports: t('Denúncias'), members: t('Membros'), log: t('Registro'), invite: t('Convite') }
const formatDate = (value: string) => new Intl.DateTimeFormat(getLocale(), { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
const roomName = (id: string) => territories.find((room) => room.id === id)?.name ?? id

/** `children` waits while a code is on the screen: cancelling it there would leave a dead code to be sent. */
function InviteForm({ staff, me, known, onCreated, explain, children }: { staff: StaffService; me: string; known: OpenInvite[] | null; onCreated: () => void; explain: (failure: unknown) => string; children: ReactNode }) {
  const [days, setDays] = useState(7)
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function create(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try { setCode(await createInvite(staff, me, days, known)); setCopied(false); onCreated() } catch (failure) {
      setError(explain(failure))
      if (failure instanceof AccountError && ['invite-lost', 'invite-unsure'].includes(failure.code)) onCreated()
    } finally { setBusy(false) }
  }
  // Without permission to copy, the code is still on the screen to be selected.
  const copy = () => { void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined) }
  if (code) return <section className="pilot-card" aria-labelledby="invite-ready">
    <h2 id="invite-ready">{t('Convite criado')}</h2>
    <p className="pilot-code">{code}</p>
    <p>{t('Copie agora: este código não aparece de novo. Ele vale para uma pessoa e vence em {days} dias. Mande só para quem você quer convidar.', { days })}</p>
    <div role="status">{copied && <p className="pilot-notice">{t('Código copiado.')}</p>}</div>
    <div className="pilot-actions"><button type="button" autoFocus onClick={copy}>{t('Copiar código')}</button><button type="button" onClick={() => setCode('')}>{t('Já guardei o código')}</button></div>
  </section>
  return <><form className="pilot-form" onSubmit={create}>
    <p>{t('O convite é sempre para participante. Para dar outra função, mude-a em Membros depois que a pessoa entrar.')}</p>
    <label htmlFor="invite-days">{t('Validade')}</label>
    <select id="invite-days" value={days} onChange={(event) => setDays(Number(event.target.value))}>{[3, 7, 30].map((value) => <option key={value} value={value}>{t('{days} dias', { days: value })}</option>)}</select>
    <div role="alert">{error && <p className="pilot-error">{error}</p>}</div>
    <div className="pilot-actions"><button type="submit" className="primary-button" disabled={busy}>{busy ? t('Criando…') : t('Criar convite')}</button></div>
  </form>{children}</>
}

export default function PilotStaff({ staff, community, me, tab, explain, onTab, onRecheck, onConfirm, onNotice, onOpenProfile }: {
  staff: StaffService
  community: CommunityService
  me: { id: string; role: Role }
  tab: StaffTab
  explain: (failure: unknown) => string
  onTab: (tab: StaffTab) => void
  onRecheck: () => Promise<void>
  onConfirm: (request: Confirmation) => void
  onNotice: (text: string) => void
  onOpenProfile: (memberId: string) => void
}) {
  const [reports, setReports] = useState<StaffReport[] | null>(null)
  const [members, setMembers] = useState<StaffMember[] | null>(null)
  const [actions, setActions] = useState<StaffAction[] | null>(null)
  const [invites, setInvites] = useState<OpenInvite[] | null>(null)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const latest = useRef(0)

  const load = useCallback(async () => {
    // Only the last reading counts: an older one could bring back what was just done.
    const turn = ++latest.current
    const show = <T,>(set: (value: T) => void) => (value: T) => { if (turn === latest.current) set(value) }
    setError('')
    try {
      if (tab === 'reports') await staff.listOpenReports().then(show(setReports))
      else if (tab === 'members') await staff.listMembers().then(show(setMembers))
      else if (tab === 'log') await staff.listActions().then(show(setActions))
      else await staff.listOpenInvites().then(show(setInvites))
    } catch (failure) { if (turn === latest.current) setError(explain(failure)) }
  }, [staff, tab, explain])
  useEffect(() => { void load(); return () => { latest.current += 1 } }, [load])
  // The role may have changed since the app was opened.
  useEffect(() => { void onRecheck() }, [tab, onRecheck])

  /** Runs after the person confirms. The lists are read again even when the server refuses. */
  const confirm = (request: Omit<Confirmation, 'run'>, task: () => Promise<void>, done: string) => onConfirm({ ...request, run: async () => {
    try { await task() } catch (failure) {
      if (failure instanceof AccountError && failure.code === 'not-allowed') { void onRecheck(); void load(); throw new AccountError('staff-refused') }
      throw failure
    }
    onNotice(done)
    await load()
  } })
  const suspend = (person: StaffMember) => person.suspended
    ? confirm({ title: t('Reativar {name}?', { name: person.displayName }), text: t('A pessoa volta a ler e escrever nas salas.'), action: t('Reativar') }, () => staff.setSuspended(person.id, false), t('{name} pode usar o piloto de novo.', { name: person.displayName }))
    : confirm({ title: t('Suspender {name}?', { name: person.displayName }), text: t('A pessoa deixa de ler e escrever no piloto na hora e é informada da suspensão. As mensagens dela continuam nas salas. Dá para reativar depois.'), action: t('Suspender') }, () => staff.setSuspended(person.id, true), t('A conta de {name} foi suspensa.', { name: person.displayName }))
  const changeRole = (person: StaffMember, role: Role) => confirm({
    title: t('Mudar a função de {name} para {role}?', { name: person.displayName, role: roleNames[role] }),
    text: role === 'admin' ? t('Administradores leem todas as denúncias, criam convites, suspendem qualquer pessoa e podem tirar a sua função.')
      : role === 'moderator' ? t('Moderadores leem todas as denúncias e o registro, removem mensagens e suspendem participantes.')
      : t('A pessoa deixa de ver as denúncias e o registro da equipe.'),
    action: t('Mudar função'),
  }, () => staff.setRole(person.id, role), t('Função de {name} alterada.', { name: person.displayName }))
  const close = (report: StaffReport, status: 'resolved' | 'dismissed') => confirm({
    title: status === 'resolved' ? t('Encerrar como resolvida?') : t('Encerrar como improcedente?'),
    text: status === 'resolved' ? t('Use quando a equipe já tomou a providência. A denúncia sai da lista e não pode ser reaberta.') : t('Use quando não houve quebra das regras. A denúncia sai da lista e não pode ser reaberta.'),
    action: t('Encerrar'),
  }, () => staff.closeReport(report.id, status), t('Denúncia encerrada.'))
  const cancelInvite = (invite: OpenInvite) => confirm({
    title: t('Cancelar este convite?'),
    text: t('Convite de {role}, criado em {date}. O código deixa de funcionar na hora, e isso não pode ser desfeito.', { role: roleNames[invite.role], date: formatDate(invite.createdAt) }),
    action: t('Cancelar convite'),
  }, () => staff.cancelInvite(invite.id), t('Convite cancelado.'))
  const removeMessage = (report: StaffReport) => confirm({
    title: t('Remover a mensagem de {name}?', { name: report.author?.displayName ?? '' }),
    text: t('Ela sai da sala para todos, e isso não pode ser desfeito. O texto removido fica no registro da equipe. A denúncia continua aberta até você encerrar.'),
    action: t('Remover mensagem'),
  }, () => community.removeMessage(report.targetId), t('Mensagem removida.'))

  const personLink = (person: Member | null) => person ? <button type="button" className="pilot-author" onClick={() => onOpenProfile(person.id)}>{person.displayName} @{person.handle}</button> : <span>{t('conta excluída')}</span>
  const suspendButton = (person: StaffMember) => canSuspend(me, person) && <button type="button" onClick={() => suspend(person)}>{person.suspended ? t('Reativar') : t('Suspender')}</button>
  const term = search.trim().toLocaleLowerCase()
  const found = (members ?? []).filter((person) => `${person.displayName} @${person.handle}`.toLocaleLowerCase().includes(term))
  const loading = tab === 'reports' ? !reports : tab === 'members' ? !members : tab === 'log' ? !actions : !invites

  const describe = (item: StaffAction) => {
    const name = item.person ? `${item.person.displayName} @${item.person.handle}` : t('conta excluída')
    switch (item.action) {
      case 'remove_message': return t('Removeu uma mensagem')
      case 'suspend': return t('Suspendeu {name}', { name })
      case 'reactivate': return t('Reativou {name}', { name })
      case 'set_role': return t('Mudou a função de {name} para {role}', { name, role: roleNames[item.detail as Role] ?? item.detail })
      case 'close_report': return item.detail === 'resolved' ? t('Encerrou uma denúncia como resolvida') : t('Encerrou uma denúncia como improcedente')
    }
  }

  return <main className="pilot-page pilot-staff">
    <h1>{t('Equipe')}</h1>
    <nav className="pilot-tabs" aria-label={t('Áreas da equipe')}>{(Object.keys(tabNames) as StaffTab[]).filter((item) => item !== 'invite' || me.role === 'admin').map((item) => <button type="button" key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => onTab(item)}>{tabNames[item]}</button>)}</nav>
    <div role="alert">{error && <p className="pilot-error">{error}</p>}</div>
    {error ? <button type="button" className="primary-button" onClick={() => void load()}>{t('Tentar de novo')}</button> : loading && <p role="status">{t('Carregando…')}</p>}

    {tab === 'reports' && reports && <>
      {/* After a failed reading the list may be old: it cannot say that there is nothing. */}
      {reports.length === 0 && !error && <p>{t('Nenhuma denúncia aberta.')}</p>}
      {reports.length === STAFF_PAGE && <p>{t('Aqui estão as {count} mais antigas. Ao encerrar algumas, aparecem as próximas.', { count: STAFF_PAGE })}</p>}
      {reports.map((report) => {
        const reason = reasons.find((item) => item.value === report.reason)?.label ?? report.reason
        return <article key={report.id} className="pilot-card">
          <h2>{reason}</h2>
          <p><time dateTime={report.createdAt}>{formatDate(report.createdAt)}</time> · {report.targetType === 'message' ? report.message && 'roomId' in report.message ? t('Mensagem em {name}', { name: roomName(report.message.roomId) }) : t('Mensagem') : t('Perfil')}</p>
          <p>{t('De:')} {personLink(report.author)}{report.author && ` · ${roleNames[report.author.role]}`}{report.author?.suspended && <b> · {t('conta suspensa')}</b>}</p>
          <p className="pilot-label">{t('Cópia do momento da denúncia')}</p>
          <blockquote className="pilot-copy">{report.content}</blockquote>
          {report.note && <><p className="pilot-label">{t('Observação de quem denunciou')}</p><blockquote className="pilot-copy">{report.note}</blockquote></>}
          <p>{t('Quem denunciou:')} {personLink(report.reporter)}</p>
          {report.message && report.message.state !== 'visible' && <p>{report.message.state === 'removed' ? t('A mensagem já foi removida da sala.') : t('A mensagem foi apagada junto com a conta.')}</p>}
          {!report.author && <p className="safety-note">{t('A conta denunciada foi excluída. Só resta encerrar a denúncia; a cópia some 90 dias depois da exclusão.')}</p>}
          <div className="pilot-actions">
            {report.message?.state === 'visible' && <button type="button" onClick={() => removeMessage(report)}>{t('Remover mensagem')}</button>}
            {report.author && suspendButton(report.author)}
            <button type="button" onClick={() => close(report, 'resolved')}>{t('Encerrar: resolvida')}</button>
            <button type="button" onClick={() => close(report, 'dismissed')}>{t('Encerrar: improcedente')}</button>
          </div>
        </article>
      })}
    </>}

    {tab === 'members' && members && <>
      <div className="pilot-form"><label htmlFor="staff-search">{t('Procurar por nome ou usuário')}</label><input id="staff-search" type="search" maxLength={40} value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      {members.length === STAFF_MEMBERS && <p>{t('Só as {count} entradas mais recentes aparecem aqui.', { count: STAFF_MEMBERS })}</p>}
      <p role="status">{t('Pessoas na lista: {count}', { count: found.length })}</p>
      <ul className="pilot-people">{found.map((person) => <li key={person.id}>
        <div>{personLink(person)}<small>{roleNames[person.role]}{person.id === me.id && ` · ${t('você')}`}{person.suspended && ` · ${t('conta suspensa')}`}</small></div>
        <div className="pilot-message-actions">
          {canChangeRole(me, person) && <select aria-label={t('Função de {name}', { name: person.displayName })} value={person.role} onChange={(event) => changeRole(person, event.target.value as Role)}>{(Object.keys(roleNames) as Role[]).map((role) => <option key={role} value={role}>{roleNames[role]}</option>)}</select>}
          {suspendButton(person)}
        </div>
      </li>)}</ul>
    </>}

    {tab === 'log' && actions && <>
      <p>{t('As {count} ações mais recentes. O que envolve uma conta excluída sai do registro.', { count: STAFF_PAGE })}</p>
      {actions.length === 0 && !error && <p>{t('Nenhuma ação registrada.')}</p>}
      <ul className="pilot-people">{actions.map((item) => <li key={item.id}><div>{describe(item)}{item.action === 'remove_message' && <blockquote className="pilot-copy">{item.detail}</blockquote>}<small><time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time> · {item.actor ? `${item.actor.displayName} @${item.actor.handle}` : t('conta excluída')}</small></div></li>)}</ul>
    </>}

    {tab === 'invite' && me.role === 'admin' && <InviteForm staff={staff} me={me.id} known={invites} explain={explain} onCreated={() => void load()}>
      {invites && <>
        <h2>{t('Convites ainda não usados')}</h2>
        {invites.length === 0 ? !error && <p>{t('Nenhum convite esperando uso.')}</p> : <ul className="pilot-people">{invites.map((invite) => <li key={invite.id}>
          <div>{t('Criado em {date}', { date: formatDate(invite.createdAt) })}<small>{roleNames[invite.role]} · {t('vence em {date}', { date: formatDate(invite.expiresAt) })}{invite.creator && ` · ${invite.creator.displayName} @${invite.creator.handle}`}</small></div>
          <div className="pilot-message-actions"><button type="button" onClick={() => cancelInvite(invite)}>{t('Cancelar convite')}</button></div>
        </li>)}</ul>}
      </>}
    </InviteForm>}
  </main>
}
