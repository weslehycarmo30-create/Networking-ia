import type { Profile, TerritoryRoom } from '../domain/models'
import { t } from '../i18n/index'

export type Territory = TerritoryRoom

export const territories: Territory[] = [
  { id: 'athena', name: t('Templo de Atena'), domain: 'IA', symbol: '⌘', description: t('Inteligência artificial, ideias e ferramentas para o futuro.'), people: 18, color: '#70d8d0', position: [-3.4, 0, -2.2], suggestions: [t('Qual tarefa repetitiva você gostaria de automatizar com IA?'), t('Como você avalia se uma resposta de IA é confiável?')] },
  { id: 'hephaestus', name: t('Forja de Hefesto'), domain: t('Dev & SaaS'), symbol: '⚒', description: t('Construtores compartilhando código, produtos e aprendizados.'), people: 12, color: '#e7a866', position: [0, 0, -3.4], suggestions: [t('Que parte do seu produto você está tentando simplificar?'), t('Qual decisão técnica recente vale compartilhar?')] },
  { id: 'hermes', name: t('Ágora de Hermes'), domain: t('Networking'), symbol: '✳', description: t('Encontre pessoas com interesses e jornadas que se conectam.'), people: 24, color: '#86b9ff', position: [3.4, 0, -2.2], suggestions: [t('Que tipo de parceria ou troca você procura hoje?'), t('Qual habilidade você pode compartilhar com a comunidade?')] },
  { id: 'delphi', name: t('Oráculo de Delfos'), domain: t('Dúvidas'), symbol: '◉', description: t('Pergunte sem cerimônia. A comunidade pensa junto.'), people: 9, color: '#c4a7ff', position: [-3.4, 0, 2.2], suggestions: [t('Em que etapa você ficou bloqueado?'), t('O que você já tentou e que resultado obteve?')] },
  { id: 'dionysus', name: t('Jardins de Dionísio'), domain: t('Conversa Livre'), symbol: '❋', description: t('Uma pausa leve para conversas, descobertas e boas histórias.'), people: 15, color: '#f28fa5', position: [0, 0, 3.4], suggestions: [t('Que filme, música ou livro você recomenda?'), t('Qual descoberta recente melhorou sua semana?')] },
  { id: 'ares', name: t('Arena de Ares'), domain: t('Lazer'), symbol: '⚡', description: t('Jogos, desafios e diversão entre uma tarefa e outra.'), people: 7, color: '#ff8176', position: [3.4, 0, 2.2], suggestions: [t('Qual jogo você recomenda para uma pausa rápida?'), t('Que desafio leve podemos fazer em poucos minutos?')] },
]

export const guide: Profile & { role: string } = {
  id: 'zeus-guide', displayName: 'Zeus', handle: '@zeus.guia', role: t('Anfitrião da Praça Central'),
  avatar: { id: 'guide', label: t('Guia'), emoji: '⚡' }, bio: t('Anfitrião da praça.'), interests: [], territoryAffinities: ['hermes'],
  gamification: { level: 1, points: 0, badges: [] },
}
