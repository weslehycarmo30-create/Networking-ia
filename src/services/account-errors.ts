// OLIMPO-112: what can go wrong with the account, and how the app says it.
import { t } from '../i18n/index'

const messages = {
  offline: t('Sem conexão com o servidor. Confira a internet e tente de novo.'),
  'server-unavailable': t('O servidor não está respondendo agora. Tente de novo em alguns minutos.'),
  'session-expired': t('Sua sessão terminou. Entre de novo com seu e-mail.'),
  'link-invalid': t('Este link venceu, já foi usado ou não é o mais recente. Abra o e-mail mais novo que recebeu ou peça outro.'),
  'link-other-browser': t('Este link só funciona no navegador em que você pediu a entrada. Abra-o lá ou, se o e-mail trouxer um código, use "Já tenho um código". Se não, peça outro por aqui.'),
  'code-invalid': t('Código do e-mail inválido ou vencido. Confira ou peça outro.'),
  'email-refused': t('Não foi possível enviar para este e-mail. Confira o endereço ou fale com quem convidou você.'),
  'too-many': t('Muitos pedidos em pouco tempo. Espere um pouco e tente de novo.'),
  'email-limit': t('O servidor limitou o envio de e-mails. Veja se algum já chegou, também no spam. Se não, espere 1 minuto e tente de novo; se o aviso continuar, espere 1 hora.'),
  // Also the answer for a suspended e-mail: the server sends the same code on purpose.
  'invite-invalid': t('Convite inválido, vencido ou já usado. Confira o código ou fale com quem convidou você.'),
  'adults-only': t('O piloto é só para pessoas com 18 anos ou mais.'),
  'rules-required': t('É preciso aceitar as regras de uso para entrar.'),
  'already-member': t('Esta conta já entrou no piloto.'),
  'handle-taken': t('Este nome de usuário já está em uso. Escolha outro.'),
  'handle-invalid': t('O nome de usuário precisa ter de 3 a 30 letras minúsculas, números, pontos ou sublinhados, e começar e terminar com letra ou número.'),
  'name-invalid': t('O nome precisa ter de 2 a 40 caracteres.'),
  'last-admin': t('Você é a única pessoa administradora. Passe essa função a alguém antes de excluir a conta.'),
  'message-invalid': t('A mensagem precisa ter de 1 a 300 caracteres.'),
  'reply-gone': t('A mensagem que você está respondendo não existe mais. Cancele a resposta e envie de novo.'),
  'profile-invalid': t('Confira os limites: bio até 280 caracteres e até 8 interesses.'),
  'message-removed': t('Esta mensagem foi removida da sala, e por isso a edição não foi salva.'),
  'invite-lost': t('O convite foi criado, mas o código se perdeu com a conexão e não pode ser mostrado de novo. Ele está na lista abaixo: cancele-o e crie outro.'),
  'invite-unsure': t('Não deu para saber se o convite foi criado. Veja a lista de convites antes de criar outro.'),
  'report-invalid': t('Não é possível denunciar este item. Ele pode ter sido removido.'),
  'already-reported': t('Você já denunciou este item.'),
  'own-report': t('Quem denunciou não encerra a própria denúncia. Peça a outra pessoa da equipe.'),
  'staff-refused': t('O servidor recusou. Outra pessoa da equipe pode ter agido antes, ou sua função não permite isso. A lista foi atualizada.'),
  'not-allowed': t('Sua conta não tem permissão para isso.'),
  unknown: t('Não foi possível concluir. Tente de novo.'),
}
export type AccountErrorCode = keyof typeof messages

export class AccountError extends Error {
  readonly code: AccountErrorCode
  constructor(code: AccountErrorCode) {
    super(messages[code])
    this.name = 'AccountError'
    this.code = code
  }
}

const databaseCodes: Record<string, AccountErrorCode> = {
  OLIMPO_NOT_ALLOWED: 'not-allowed',
  OLIMPO_ADULTS_ONLY: 'adults-only',
  OLIMPO_RULES_REQUIRED: 'rules-required',
  OLIMPO_ALREADY_MEMBER: 'already-member',
  OLIMPO_INVALID_INVITE: 'invite-invalid',
  OLIMPO_LAST_ADMIN: 'last-admin',
  OLIMPO_TOO_FAST: 'too-many',
  OLIMPO_INVALID_REPORT: 'report-invalid',
  OLIMPO_OWN_REPORT: 'own-report',
}
const authCodes: Record<string, AccountErrorCode> = {
  otp_expired: 'link-invalid',
  flow_state_expired: 'link-invalid',
  flow_state_not_found: 'link-invalid',
  bad_code_verifier: 'link-other-browser',
  email_address_invalid: 'email-refused',
  email_address_not_authorized: 'email-refused',
  validation_failed: 'email-refused',
  signup_disabled: 'email-refused',
  over_email_send_rate_limit: 'email-limit',
  over_request_rate_limit: 'too-many',
}

/** Error of the sign-in part of the server (Supabase Auth). */
export const authError = (status: number, code = ''): AccountError =>
  new AccountError(authCodes[code] ?? (status === 429 ? 'too-many' : status >= 500 ? 'server-unavailable' : 'unknown'))

/** Error of the database part: our OLIMPO_ codes, or a rule of a table. */
export function databaseError(status: number, code = '', message = ''): AccountError {
  if (databaseCodes[message]) return new AccountError(databaseCodes[message])
  if (message.includes('profiles_handle_key')) return new AccountError('handle-taken')
  if (message.includes('profiles_handle_check')) return new AccountError('handle-invalid')
  if (message.includes('profiles_display_name_check')) return new AccountError('name-invalid')
  if (message.includes('messages_check')) return new AccountError('message-invalid')
  if (message.includes('messages_room_id_reply_to_fkey')) return new AccountError('reply-gone')
  if (/profiles_(bio|interests|territory_affinities)_check/.test(message)) return new AccountError('profile-invalid')
  if (message.includes('reports_reporter_id_target_type_target_id_key')) return new AccountError('already-reported')
  // A policy or a missing grant said no.
  if (code === '42501') return new AccountError('not-allowed')
  // The account was deleted on another device and this one still had its session.
  if (code === '23503') return new AccountError('session-expired')
  return new AccountError(status === 429 ? 'too-many' : status >= 500 ? 'server-unavailable' : 'unknown')
}
