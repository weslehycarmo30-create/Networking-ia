import type { Profile } from '../domain/models'
import { t } from '../i18n/index'

export default function ProfilePicker({ profiles, selectedId, onSelect, label = t('Exploradores da comunidade') }: {
  profiles: Profile[]
  selectedId?: Profile['id']
  onSelect: (profile: Profile) => void
  label?: string
}) {
  return <div className="community-profiles" role="group" aria-label={label}>
    {profiles.map((profile) => <button className="community-profile" key={profile.id} aria-current={profile.id === selectedId ? 'true' : undefined} onClick={() => onSelect(profile)} aria-label={t('Ver perfil de {displayName}, {handle}', { displayName: profile.displayName, handle: profile.handle })}>
      <span className="person-avatar" aria-hidden="true">{profile.avatar.emoji}</span>
      <span className="community-profile-copy"><b>{profile.displayName}</b><small>{profile.handle}</small></span>
      <span className="community-profile-action" aria-hidden="true">{t('Ver perfil →')}</span>
    </button>)}
  </div>
}
