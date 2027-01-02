// OLIMPO-112: the way into the closed pilot (D-01, D-05): e-mail, then invite, then the city.
// Loaded only when the build has a server; the demo never downloads this file.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import LocalePicker from './LocalePicker'
import PilotCity from './PilotCity'
import { roleNames } from './PilotStaff'
import { LoadFailed, useReading } from './useReading'
import './pilot.css'
import { communityRules, COMMUNITY_RULES_VERSION, communityRulesTitle } from '../data/community-rules'
import { demoAvatars } from '../data/demo'
import { LOCALE_CHANGE_EVENT, t } from '../i18n/index'
import { AccountError } from '../services/account-errors'
import type { AccountService, AccountState } from '../services/contracts'
import { clearDrafts } from '../services/room-feed'
import { createSupabaseAccount } from '../services/supabase-account'
import { browserEnvironment, createSupabaseClient, SESSION_KEY } from '../services/supabase-client'
import { createSupabaseCommunity } from '../services/supabase-community'
import { createSupabaseStaff } from '../services/supabase-staff'
import type { ServerConfig } from '../services/server-config'

const messageOf = (error: unknown) => (error instanceof AccountError ? error : new AccountError('unknown')).message
// Put there by the Android app itself.
const isNative = () => (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() ?? false
const RESEND_SECONDS = 60
const sessionOwner = (value: string) => { try { return (JSON.parse(value) as { userId?: string } | null)?.userId } catch { return undefined } }

/** The invite form, only while the page reloads in another language: this tab's storage, emptied as soon as
    the page is back, because it has the code. */
const INVITE_FORM_KEY = 'olimpo:pilot-invite-form'
type InviteForm = { email: string; code: string; handle: string; displayName: string; avatarId: string; isAdult: boolean }
function readInviteForm(): InviteForm | null {
  try { return JSON.parse(window.sessionStorage.getItem(INVITE_FORM_KEY) ?? 'null') as InviteForm | null } catch { return null }
}

/** Runs one request at a time and keeps what went wrong. */
function useRequest() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await task() } catch (failure) { setError(messageOf(failure)) } finally { setBusy(false) }
  }
  return { busy, error, run }
}

const ErrorNote = ({ text }: { text: string }) => <div role="alert">{text && <p className="pilot-error">{text}</p>}</div>

function PrivacyDraft() {
  return <details className="pilot-details">
    <summary>{t('Privacidade (rascunho, pendente de revisão jurídica)')}</summary>
    <p>{t('O servidor guarda seu e-mail, seu nome, seu nome de usuário, seu avatar, a confirmação de idade e a data em que você aceitou as regras. Os outros membros veem só o nome, o nome de usuário e o avatar.')}</p>
    <p>{t('Ao excluir a conta, isso é apagado. Denúncias feitas por você ou sobre você ficam por 90 dias, sem ligação com o seu perfil. Se a conta estava suspensa, fica também por 90 dias um código que reconhece o e-mail, sem guardar o e-mail.')}</p>
  </details>
}

function SignIn({ account, native, notice, onAccount }: { account: AccountService; native: boolean; notice: string; onAccount: (state: AccountState) => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  /** The e-mail came from an earlier request: the page was closed or reloaded, or the link opened elsewhere. */
  const [earlier, setEarlier] = useState(false)
  const emailInput = useRef<HTMLInputElement>(null)
  const [wait, setWait] = useState(0)
  const { busy, error, run } = useRequest()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (sent) heading.current?.focus() }, [sent])
  useEffect(() => {
    if (wait <= 0) return
    const timer = window.setTimeout(() => setWait(wait - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [wait])

  const request = () => run(async () => {
    await account.requestSignIn(email)
    setEarlier(false)
    setSent(true)
    setWait(RESEND_SECONDS)
  })
  const submitEmail = (event: FormEvent) => { event.preventDefault(); void request() }
  const submitCode = (event: FormEvent) => { event.preventDefault(); void run(async () => onAccount(await account.confirmCode(email, code))) }

  if (!sent) return <>
    <h1>{t('Entrar no piloto')}</h1>
    <p>{t('O piloto é fechado: só entra quem recebeu um convite e tem 18 anos ou mais. Não há senha: você recebe um e-mail para entrar.')}</p>
    {notice && !error && <p className="pilot-notice" role="status">{notice}</p>}
    <form onSubmit={submitEmail}>
      <label htmlFor="pilot-email">{t('Seu e-mail')}</label>
      <input id="pilot-email" ref={emailInput} type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      <ErrorNote text={error} />
      <button type="submit" className="primary-button" disabled={busy}>{busy ? t('Enviando…') : t('Receber e-mail de entrada')}</button>
      <div className="pilot-actions"><button type="button" disabled={busy} onClick={() => { if (emailInput.current?.reportValidity()) { setEarlier(true); setSent(true) } }}>{t('Já tenho um código')}</button></div>
    </form>
    <PrivacyDraft />
  </>
  return <>
    <h1 ref={heading} tabIndex={-1}>{t('Confira seu e-mail')}</h1>
    <p>{earlier ? t('Digite o código do e-mail mais recente que chegou em {email}.', { email }) : native ? t('Enviamos um e-mail para {email}. Digite aqui o código que está nele.', { email }) : t('Enviamos um e-mail para {email}. Abra o link neste mesmo navegador. Se o e-mail trouxer um código, você também pode digitá-lo aqui.', { email })}</p>
    <form onSubmit={submitCode}>
      <label htmlFor="pilot-code">{t('Código do e-mail')}</label>
      <input id="pilot-code" required inputMode="numeric" autoComplete="one-time-code" maxLength={12} value={code} onChange={(event) => setCode(event.target.value)} />
      <ErrorNote text={error} />
      <button type="submit" className="primary-button" disabled={busy || !code.trim()}>{busy ? t('Conferindo…') : t('Entrar com o código')}</button>
    </form>
    <div className="pilot-actions">
      <button type="button" disabled={busy || wait > 0} onClick={() => void request()}>{wait > 0 ? t('Enviar de novo em {seconds} s', { seconds: wait }) : t('Enviar de novo')}</button>
      <button type="button" disabled={busy} onClick={() => { setSent(false); setCode('') }}>{t('Usar outro e-mail')}</button>
    </div>
  </>
}

function Invite({ account, email, kept, onAccount, onSignOut }: { account: AccountService; email: string; kept: InviteForm | null; onAccount: (state: AccountState) => void; onSignOut: () => void }) {
  const [form, setForm] = useState({ code: kept?.code ?? '', handle: kept?.handle ?? '', displayName: kept?.displayName ?? '', avatarId: kept?.avatarId ?? demoAvatars[0].id })
  const [isAdult, setIsAdult] = useState(kept?.isAdult ?? false)
  // Never kept: the rules are about to appear in another language.
  const [acceptsRules, setAcceptsRules] = useState(false)
  useEffect(() => {
    const keep = () => { try { window.sessionStorage.setItem(INVITE_FORM_KEY, JSON.stringify({ email, ...form, isAdult } satisfies InviteForm)) } catch { /* Then it is typed again. */ } }
    window.addEventListener(LOCALE_CHANGE_EVENT, keep)
    return () => window.removeEventListener(LOCALE_CHANGE_EVENT, keep)
  }, [email, form, isAdult])
  const { busy, error, run } = useRequest()
  const field = (name: keyof typeof form) => ({ value: form[name], onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value }) })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => onAccount(await account.redeemInvite({ ...form, isAdult, rulesVersion: COMMUNITY_RULES_VERSION })))
  }
  return <>
    <h1>{t('Use seu convite')}</h1>
    <p>{t('Você entrou como {email}. Falta o código de convite e o seu perfil.', { email })}</p>
    <form onSubmit={submit}>
      <label htmlFor="pilot-invite">{t('Código de convite')}</label>
      <input id="pilot-invite" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} placeholder="XXXX-XXXX-XXXX-XXXX" {...field('code')} />
      <label htmlFor="pilot-name">{t('Nome que os membros veem')}</label>
      <input id="pilot-name" required minLength={2} maxLength={40} autoComplete="nickname" {...field('displayName')} />
      <label htmlFor="pilot-handle">{t('Nome de usuário')}</label>
      <input id="pilot-handle" required minLength={3} maxLength={31} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="pilot-handle-hint" {...field('handle')} />
      <small id="pilot-handle-hint">{t('De 3 a 30 letras sem acento, números, pontos ou sublinhados.')}</small>
      <fieldset className="pilot-avatars"><legend>{t('Seu avatar')}</legend>
        {demoAvatars.map((avatar) => <label key={avatar.id}><input type="radio" name="pilot-avatar" value={avatar.id} checked={form.avatarId === avatar.id} onChange={field('avatarId').onChange} /><span aria-hidden="true">{avatar.emoji}</span> {avatar.label}</label>)}
      </fieldset>
      <section className="pilot-rules" aria-labelledby="pilot-rules-title">
        <h2 id="pilot-rules-title">{communityRulesTitle}</h2>
        <p>{t('Rascunho para o piloto, sujeito a mudanças.')}</p>
        <ol>{communityRules.map((rule) => <li key={rule}>{rule}</li>)}</ol>
      </section>
      <PrivacyDraft />
      <label className="pilot-check"><input type="checkbox" required checked={isAdult} onChange={(event) => setIsAdult(event.target.checked)} />{t('Declaro que tenho 18 anos ou mais.')}</label>
      <label className="pilot-check"><input type="checkbox" required checked={acceptsRules} onChange={(event) => setAcceptsRules(event.target.checked)} />{t('Li e aceito as regras de uso.')}</label>
      <ErrorNote text={error} />
      <button type="submit" className="primary-button" disabled={busy}>{busy ? t('Conferindo…') : t('Entrar no OLIMPO')}</button>
    </form>
    <LeaveAccount account={account} onSignOut={onSignOut} />
  </>
}

/** Sign out and delete, for every signed-in state. */
function LeaveAccount({ account, onSignOut }: { account: AccountService; onSignOut: (notice?: string) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const { busy, error, run } = useRequest()
  const [kept, setKept] = useState(false)
  if (!confirming) return <div className="pilot-actions">
    <button type="button" disabled={busy} onClick={() => void run(async () => { await account.signOut(); onSignOut() })}>{t('Sair da conta')}</button>
    <button type="button" autoFocus={kept} className="pilot-danger" disabled={busy} onClick={() => setConfirming(true)}>{t('Excluir conta')}</button>
  </div>
  const confirm = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => { await account.deleteAccount(); onSignOut(t('Sua conta foi excluída.')) })
  }
  return <form className="pilot-delete" aria-labelledby="pilot-delete-title" onSubmit={confirm}>
    <h2 id="pilot-delete-title">{t('Excluir a conta de vez?')}</h2>
    <p>{t('Sua conta e seu perfil no servidor são apagados na hora, e isso não pode ser desfeito. Denúncias ficam por 90 dias, sem ligação com o seu perfil. Se a conta está suspensa, fica por 90 dias um código que reconhece o e-mail.')}</p>
    <p>{t('O que a demonstração guardou neste aparelho não muda.')}</p>
    <label className="pilot-check"><input type="checkbox" required autoFocus checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />{t('Entendo que não dá para desfazer.')}</label>
    <ErrorNote text={error} />
    <div className="pilot-actions">
      <button type="button" disabled={busy} onClick={() => { setConfirming(false); setUnderstood(false); setKept(true) }}>{t('Manter a conta')}</button>
      <button type="submit" className="pilot-danger" disabled={busy || !understood}>{busy ? t('Excluindo…') : t('Excluir a conta agora')}</button>
    </div>
  </form>
}

function EntryPage({ children }: { children: ReactNode }) {
  return <div className="app-shell pilot">
    <header className="topbar">
      <div className="wordmark"><span className="brand-mark">O</span><span>OLIMPO<small>{t('CIDADE DAS IDEIAS')}</small></span></div>
      <LocalePicker />
    </header>
    <main className="pilot-entry">{children}</main>
  </div>
}

export default function PilotApp({ server }: { server: ServerConfig }) {
  const native = isNative()
  const [{ account, community, staff }] = useState(() => {
    const env = browserEnvironment(native ? undefined : `${window.location.origin}${window.location.pathname}`)
    const client = createSupabaseClient(server, env)
    return { account: createSupabaseAccount(client, env), community: createSupabaseCommunity(client), staff: createSupabaseStaff(client) }
  })
  const [state, setState] = useState<AccountState | 'loading'>('loading')
  const [notice, setNotice] = useState('')
  const [inviteForm] = useState(readInviteForm)
  useEffect(() => { try { window.sessionStorage.removeItem(INVITE_FORM_KEY) } catch { /* Nothing was kept. */ } }, [])

  // Changes when somebody comes in or leaves: an answer about the account of before no longer counts.
  const visit = useRef(0)

  const opening = useReading(useCallback(async () => {
    const turn = ++visit.current
    const show = (next: AccountState, message?: string) => () => { if (turn === visit.current) { setState(next); if (message) setNotice(message) } }
    try { return show(await account.load()) } catch (error) {
      // Somebody came in or left meanwhile: this answer no longer matters.
      if (turn !== visit.current) return () => undefined
      if (error instanceof AccountError && ['session-expired', 'link-invalid', 'link-other-browser'].includes(error.code)) return show({ status: 'signed-out' }, error.message)
      throw error
    }
  }, [account]), messageOf)
  const { reload } = opening
  useEffect(() => {
    // The e-mail link usually opens another tab; signing in or out there counts here too.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== SESSION_KEY) return
      // A renewed session is the same person: nothing to reload.
      if (event.oldValue && event.newValue && sessionOwner(event.oldValue) === sessionOwner(event.newValue)) return
      void reload()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [reload])

  /** While someone is using the city: only a real answer changes the screen, never a lost connection.
      false when there was no answer. */
  const recheck = useCallback(async () => {
    const turn = visit.current
    try {
      const next = await account.load()
      if (turn !== visit.current) return true
      if (next.status === 'signed-out') setNotice(new AccountError('session-expired').message)
      // The same person with the same role: nothing on the screen has to change.
      setState((now) => typeof now === 'object' && now.status === 'active' && next.status === 'active' && now.userId === next.userId && now.role === next.role ? now : next)
      return true
    } catch (error) {
      if (turn !== visit.current) return true
      if (!(error instanceof AccountError) || error.code !== 'session-expired') return false
      setNotice(error.message)
      setState({ status: 'signed-out' })
      return true
    }
  }, [account])

  // The person chose to leave, so what they typed leaves this device too. An ended session keeps it.
  const leave = (message = '') => { visit.current += 1; clearDrafts(window.localStorage); setNotice(message); setState({ status: 'signed-out' }) }
  const enter = (next: AccountState) => { visit.current += 1; setNotice(''); setState(next) }

  if (opening.error) return <EntryPage>
    <h1>{t('Não foi possível abrir sua conta')}</h1>
    <LoadFailed reading={opening} />
  </EntryPage>
  if (state === 'loading') return <EntryPage><p role="status">{t('Conferindo sua conta…')}</p></EntryPage>
  switch (state.status) {
    case 'signed-out': return <EntryPage><SignIn account={account} native={native} notice={notice} onAccount={enter} /></EntryPage>
    case 'needs-invite': return <EntryPage><Invite account={account} email={state.email} kept={inviteForm?.email === state.email ? inviteForm : null} onAccount={enter} onSignOut={leave} /></EntryPage>
    case 'suspended': return <EntryPage>
      <h1>{t('Conta suspensa')}</h1>
      <p>{t('A conta {email} foi suspensa pela moderação e não pode usar o piloto. Você ainda pode sair ou excluir a conta.', { email: state.email })}</p>
      <LeaveAccount account={account} onSignOut={leave} />
    </EntryPage>
    case 'active': return <PilotCity key={state.userId} community={community} staff={staff} memberId={state.userId} role={state.role} onRecheck={recheck} accountPanel={<section className="networking-panel pilot-account" aria-labelledby="pilot-account-title">
      <h2 id="pilot-account-title">{t('Sua conta do piloto')}</h2>
      <p>{state.email} · {roleNames[state.role]}</p>
      <LeaveAccount account={account} onSignOut={leave} />
    </section>} />
  }
}
