import type { Avatar, Message, Profile, Presence, TerritoryRoom } from '../domain/models'
import { guide, territories } from './territories'
import { t } from '../i18n/index'

export const demoAvatars: Avatar[] = [
  { id: 'explorer', label: t('Explorador'), emoji: '🧭' },
  { id: 'botanist', label: t('Botânico'), emoji: '🌿' },
  { id: 'builder', label: t('Construtor'), emoji: '🛠️' },
  { id: 'creative', label: t('Criativo'), emoji: '✨' },
  { id: 'observer', label: t('Observador'), emoji: '🌙' },
  { id: 'solar', label: t('Solar'), emoji: '☀️' },
]

export const demoProfile: Profile = {
  id: 'demo-alex', displayName: 'Alex', handle: '@alex.explora', avatar: demoAvatars[0],
  bio: t('Construindo ideias, um passo de cada vez.'),
  interests: [t('Inteligência artificial'), t('Produtos digitais'), t('Novas conexões')],
  territoryAffinities: ['athena', 'hephaestus', 'hermes'],
  gamification: { level: 1, points: 30, badges: [t('Primeiros passos')] },
}

export const demoGuide = guide
export const demoTerritories: TerritoryRoom[] = territories

type MessageSeed = Pick<Message, 'id' | 'authorId' | 'authorName' | 'avatar' | 'createdAt' | 'text'>
const seedAvatar = (avatar: Avatar): Avatar => ({ ...avatar })
const communityAvatars = [
  { id: 'lia', label: 'Lia', emoji: '🌿' },
  { id: 'caio', label: 'Caio', emoji: '🛠️' },
  { id: 'nina', label: 'Nina', emoji: '🌙' },
]
export const demoCommunityProfiles: Profile[] = [
  { id: 'lia', displayName: 'Lia', handle: '@lia.cria', avatar: communityAvatars[0], bio: t('Designer de produto, colecionadora de boas perguntas e ideias simples.'), interests: [t('Design de produto'), t('Comunidades'), t('Acessibilidade')], territoryAffinities: ['hermes', 'delphi', 'dionysus'], gamification: { level: 2, points: 85, badges: ['Boas-vindas', t('Boa conversa')] } },
  { id: 'caio', displayName: 'Caio', handle: '@caio.construi', avatar: communityAvatars[1], bio: t('Construindo produtos digitais e compartilhando o que aprende.'), interests: [t('Desenvolvimento'), 'SaaS', t('Inteligência artificial')], territoryAffinities: ['hephaestus', 'athena'], gamification: { level: 3, points: 140, badges: [t('Construtor')] } },
  { id: 'nina', displayName: 'Nina', handle: '@nina.descobre', avatar: communityAvatars[2], bio: t('Exploradora de ideias, histórias e novas conexões.'), interests: [t('Pesquisa'), t('Educação'), t('Criatividade')], territoryAffinities: ['delphi', 'dionysus', 'athena'], gamification: { level: 1, points: 45, badges: [t('Primeiros passos')] } },
  guide,
]
const seedTexts = [
  ['Oi, pessoal! Cheguei agora. O que estão criando por aqui?', 'Bem-vinda! Estou explorando ideias para meu próximo projeto.', 'Que legal. Depois compartilha o que encontrar!'],
  ['Olá! Em que vocês estão trabalhando nesta semana?', 'Estou experimentando uma ideia nova e aprendendo bastante.', 'Adoro trocar aprendizados por aqui!'],
  ['Oi, comunidade! Que bom encontrar vocês.', 'Tem muita coisa interessante acontecendo nesta sala.', 'Vim para ouvir ideias e compartilhar também!'],
  ['Olá! Alguém quer pensar junto sobre uma ideia?', 'Claro! Pode contar um pouco mais.', 'Vamos construir essa conversa juntos.'],
  ['Oi, pessoal! Como está sendo a semana?', 'Por aqui cheia de boas descobertas.', 'Que bom! Conta mais quando quiser.'],
  ['Cheguei para uma pausa e uma conversa leve.', 'Bem-vinda! Qual assunto está animando vocês?', 'Sempre cabe uma boa história por aqui.'],
]

export const messageSeeds: Record<string, MessageSeed[]> = Object.fromEntries(territories.map((room, index) => [room.id, seedTexts[index].map((text, messageIndex) => ({
  id: `seed-${messageIndex + 1}`,
  authorId: communityAvatars[messageIndex].id,
  authorName: communityAvatars[messageIndex].label,
  avatar: seedAvatar(communityAvatars[messageIndex]),
  createdAt: `2026-10-24T10:${42 + messageIndex * 2}:00.000Z`,
  text,
}))]))

type PresenceSeed = Omit<Presence, 'roomId'>
export const presenceSeeds: Record<string, PresenceSeed[]> = Object.fromEntries(territories.map((room) => [room.id, [
  { profileId: 'lia', displayName: 'Lia', avatar: seedAvatar(communityAvatars[0]), role: t('Design & produto'), status: 'online' as const },
  { profileId: 'caio', displayName: 'Caio', avatar: seedAvatar(communityAvatars[1]), role: t('Desenvolvimento'), status: 'online' as const },
  { profileId: 'nina', displayName: 'Nina', avatar: seedAvatar(communityAvatars[2]), role: t('Exploradora'), status: 'online' as const },
].map((person) => ({ ...person, id: `presence-${room.id}-${person.profileId}` }))]))
