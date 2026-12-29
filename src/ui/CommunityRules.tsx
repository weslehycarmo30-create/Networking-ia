// OLIMPO-105: rules of use. Shown before the first conversation (with the accept button) and on
// the profile page for reading again. Google Play requires accepting terms before posting.
import { communityRules, communityRulesDemoNote, communityRulesIntro, communityRulesTitle } from '../data/community-rules'
import { t } from '../i18n/index'

export default function CommunityRules({ headingId, onAccept }: { headingId: string; onAccept?: () => void }) {
  return <section className="community-rules" aria-labelledby={headingId}>
    <h3 id={headingId}>{communityRulesTitle}</h3>
    <p>{communityRulesIntro}</p>
    <ol>{communityRules.map((rule) => <li key={rule}>{rule}</li>)}</ol>
    <p className="community-rules-note">{communityRulesDemoNote}</p>
    {onAccept && <button type="button" className="community-rules-accept" onClick={onAccept}>{t('Li e aceito as regras')}</button>}
  </section>
}
