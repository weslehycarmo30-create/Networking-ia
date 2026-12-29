import { searchCommunityMembers, listCommunityInterests } from '../domain/member-discovery'
import { findConnectionBetween } from '../domain/rules'
import type { Connection, Profile, TerritoryId, TerritoryRoom } from '../domain/models'
import { t } from '../i18n/index'

type Props = {
  profiles: Profile[]
  territories: TerritoryRoom[]
  currentProfileId: Profile['id']
  connections: Connection[]
  onBack: () => void
  backLabel: string
  onOpenProfile: (profileId: Profile['id']) => void
  onRequestConnection: (profileId: Profile['id']) => void
  onCancelInvite: (inviteId: Connection['id']) => void
  onRespondToInvite: (inviteId: Connection['id'], decision: 'accepted' | 'declined') => void
  filters: MemberDiscoveryFilters
  onFiltersChange: (filters: MemberDiscoveryFilters) => void
}

export type MemberDiscoveryFilters = { query: string; interest: string; territoryId: TerritoryId | '' }

export default function MemberDiscovery({ profiles, territories, currentProfileId, connections, onBack, backLabel, onOpenProfile, onRequestConnection, onCancelInvite, onRespondToInvite, filters, onFiltersChange }: Props) {
  const { query, interest, territoryId } = filters
  const results = searchCommunityMembers(profiles, { query, interest, territoryId })
  const interests = listCommunityInterests(profiles)
  const clearFilters = () => onFiltersChange({ query: '', interest: '', territoryId: '' })

  return <main className="discovery-page">
    <button className="back-link" onClick={onBack}><span aria-hidden="true">←</span> {backLabel}</button>
    <header className="discovery-heading">
      <div className="discovery-symbol" aria-hidden="true">☿</div>
      <div><div className="eyebrow">{t('ÁGORA DE HERMES · COMUNIDADE')}</div><h1>{t('Descobrir membros')}</h1><p>{t('Encontre pessoas fictícias por nome, apresentação ou interesse.')}</p></div>
    </header>
    <section className="discovery-filters" aria-label={t('Pesquisar e filtrar membros')}>
      <div className="discovery-search-field"><label htmlFor="member-search">{t('Pesquisar membros')}</label><input id="member-search" type="search" value={query} onChange={(event) => onFiltersChange({ ...filters, query: event.target.value })} placeholder={t('Nome, apresentação ou interesse')} /></div>
      <div className="discovery-interest-field"><label htmlFor="member-interest">{t('Filtrar por interesse')}</label><select id="member-interest" value={interest} onChange={(event) => onFiltersChange({ ...filters, interest: event.target.value })}><option value="">{t('Todos os interesses')}</option>{interests.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
      <div className="discovery-territory-field"><label htmlFor="member-territory">{t('Afinidade com território')}</label><select id="member-territory" aria-describedby="member-territory-hint" value={territoryId} onChange={(event) => onFiltersChange({ ...filters, territoryId: event.target.value as TerritoryId | '' })}><option value="">{t('Todos os territórios')}</option>{territories.map((territory) => <option key={territory.id} value={territory.id}>{territory.name}</option>)}</select><small className="discovery-filter-hint" id="member-territory-hint">{t('Afinidade temática, não presença atual na sala.')}</small></div>
      <button type="button" className="clear-discovery" onClick={clearFilters} disabled={!query && !interest && !territoryId}>{t('Limpar filtros')}</button>
    </section>
    <p className="discovery-result-count" role="status" aria-live="polite">{results.length === 1 ? t('1 membro encontrado') : t('{count} membros encontrados', { count: results.length })}</p>
    {results.length === 0 ? <div className="discovery-empty"><span className="empty-state-mark" aria-hidden="true">✧</span><b>{profiles.length === 0 ? t('Ainda não há perfis fictícios disponíveis') : t('Nenhum membro corresponde aos filtros')}</b><p>{profiles.length === 0 ? t('A comunidade demonstrativa está vazia nesta sessão.') : t('A busca e os filtros atuais não encontraram correspondências.')}</p>{profiles.length === 0 ? <button className="text-button" onClick={onBack}>{t('Voltar à Praça Central')}</button> : <button className="text-button" onClick={clearFilters}>{t('Limpar pesquisa e filtros')}</button>}</div> : <div className="member-results">{results.map((member) => {
      const connection = findConnectionBetween(connections, currentProfileId, member.id)
      const isOutgoing = connection?.status === 'pending' && connection.fromProfileId === currentProfileId
      const isIncoming = connection?.status === 'pending' && connection.toProfileId === currentProfileId
      const isConnected = connection?.status === 'accepted'
      const stateClass = isConnected ? 'connected' : isOutgoing ? 'outgoing' : isIncoming ? 'incoming' : connection?.status === 'declined' ? 'declined' : 'none'
      const stateLabel = isConnected ? t('Conectados · convite aceito') : isOutgoing ? t('Convite enviado · aguardando resposta') : isIncoming ? t('Convite recebido · aguardando sua resposta') : connection?.status === 'declined' ? t('Convite anterior recusado · sem conexão') : t('Sem convite · ainda não conectados')
      return <article className="member-result" key={member.id}>
        <div className="member-result-top"><span className="member-result-avatar" aria-hidden="true">{member.avatar.emoji}</span><div className="member-result-identity"><h2>{member.displayName}</h2><span>{member.handle}</span></div></div>
        <p className="member-result-bio">{member.bio}</p>
        <div className="member-tag-group"><span>{t('Interesses')}</span><ul className="member-result-interests" aria-label={t('Interesses de {displayName}', { displayName: member.displayName })}>{member.interests.map((item) => <li key={item}>{item}</li>)}</ul></div>
        <div className="member-tag-group affinity-group"><span>{t('Afinidades temáticas · não presença')}</span><ul className="member-result-affinities" aria-label={t('Afinidades temáticas, não presença em sala, de {displayName}', { displayName: member.displayName })}>{member.territoryAffinities.map((id) => { const territory = territories.find((item) => item.id === id); return territory ? <li key={id}>{territory.symbol} {territory.name}</li> : null })}</ul></div>
        <p className={`member-connection-state status-${stateClass}`}>{stateLabel}</p>
        <div className="member-result-actions"><button id={`member-profile-${member.id}`} className="member-profile-button" onClick={() => onOpenProfile(member.id)} aria-label={t('Ver perfil de {displayName}', { displayName: member.displayName })}>{t('Ver perfil')}</button>
          {isConnected ? <span className="connection-check">{t('✓ Conectados')}</span> : isOutgoing && connection ? <button className="network-cancel" onClick={() => onCancelInvite(connection.id)} aria-label={t('Cancelar convite para {displayName}', { displayName: member.displayName })}>{t('Cancelar convite')}</button> : isIncoming && connection ? <div className="member-invite-actions"><button className="network-accept" onClick={() => onRespondToInvite(connection.id, 'accepted')} aria-label={t('Aceitar convite de {displayName}', { displayName: member.displayName })}>{t('Aceitar convite')}</button><button className="network-decline" onClick={() => onRespondToInvite(connection.id, 'declined')} aria-label={t('Recusar convite de {displayName}', { displayName: member.displayName })}>{t('Recusar convite')}</button></div> : <button className="connect-button" onClick={() => onRequestConnection(member.id)} aria-label={`${connection?.status === 'declined' ? t('Enviar novo convite') : t('Enviar convite')} para ${member.displayName}`}>{connection?.status === 'declined' ? t('Enviar novo convite') : t('Enviar convite')}</button>}
        </div>
      </article>
    })}</div>}
    <p className="discovery-demo-note">{t('Perfis e convites são fictícios e usam o mesmo estado local de networking do OLIMPO. Afinidade temática não significa presença temporária em um território.')}</p>
  </main>
}
