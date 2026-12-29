import { t } from '../i18n/index'
// OLIMPO-105: rules of use shown and accepted before the first conversation (Google Play requires
// accepting terms before posting content). This is a DRAFT for the demo: the final text depends on
// the owner's decisions D-01 (who may join, minimum age) and D-04 (moderation).
// Raising the version asks everyone to accept the new text again.
export const COMMUNITY_RULES_VERSION = 1

export const communityRulesTitle = t('Regras de uso do OLIMPO')

export const communityRulesIntro = t('Rascunho para a demonstração. Ao conversar, você concorda em seguir estas regras.')

export const communityRules: readonly string[] = [
  t('Trate as pessoas com respeito. Assédio, ameaças, intimidação e discurso de ódio são proibidos.'),
  t('Não publique conteúdo sexual, violento ou que explore ou coloque em risco crianças e adolescentes. Conteúdo de abuso infantil é denunciado às autoridades.'),
  t('Não publique golpes, spam, propaganda enganosa nem links maliciosos.'),
  t('Não compartilhe dados pessoais de outras pessoas, como telefone, endereço ou documentos, sem permissão.'),
  t('Não finja ser outra pessoa ou organização.'),
  t('Use “Sinalizar” para denunciar mensagens e perfis, e “Bloquear” para deixar de ver alguém.'),
  t('Quem descumprir as regras pode ter mensagens removidas e o acesso suspenso.'),
]

export const communityRulesDemoNote = t('Hoje as pessoas e conversas são fictícias e nada sai deste aparelho.')
