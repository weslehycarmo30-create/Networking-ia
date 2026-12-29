import type { Message, MessageReactionEmoji } from '../domain/models'
import { t } from '../i18n/index'

type MessageReactionControlsProps = {
  message: Message
  onToggle: (messageId: Message['id'], emoji: MessageReactionEmoji) => void
}

const options: { emoji: MessageReactionEmoji; label: string }[] = [
  { emoji: '👍', label: t('Gostei') },
  { emoji: '💡', label: t('Ideia') },
  { emoji: '❤️', label: t('Adorei') },
]

export default function MessageReactionControls({ message, onToggle }: MessageReactionControlsProps) {
  const selected = message.reactions[0]?.emoji
  const selectedLabel = options.find((option) => option.emoji === selected)?.label

  return <div className="message-reactions" role="group" aria-label={t('Reações locais à mensagem de {authorName}', { authorName: message.authorName })}>
    {options.map((option) => {
      const isSelected = selected === option.emoji
      const action = isSelected ? t('Remover sua reação') : selected ? t('Trocar sua reação para') : t('Reagir com')
      return <button
        type="button"
        className={`message-reaction ${isSelected ? 'selected' : ''}`}
        key={option.emoji}
        aria-pressed={isSelected}
        aria-label={t('{action} {label}, na mensagem de {authorName}', { action: action, label: option.label, authorName: message.authorName })}
        onClick={() => onToggle(message.id, option.emoji)}
      ><span aria-hidden="true">{option.emoji}</span><span>{option.label}</span>{isSelected && <span className="message-reaction-count" aria-label={t('1 reação, sua')}>1</span>}</button>
    })}
    <span className="message-reaction-context">{selectedLabel ? t('Sua reação: {selectedLabel}.', { selectedLabel: selectedLabel }) : t('Nenhuma reação sua.')}{' '}{t('Reações desta demonstração local.')}</span>
  </div>
}
