// OLIMPO-102: a conversation suggestion put in the message field must be kept as the room's draft,
// like typed text. It was only put in the field: leaving the room or reloading lost it.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { createDemoServices } from '../src/services/demo'
import { applySuggestionToDraft } from '../src/ui/draft-actions'
import { installMemoryStorage } from './memory-storage'

beforeEach(() => { installMemoryStorage() })

const suggestion = 'Qual tarefa repetitiva você gostaria de automatizar com IA?'

describe('sugestão de conversa no rascunho', () => {
  it('substituir: o texto vira o rascunho gravado da sala', () => {
    const services = createDemoServices()
    const next = applySuggestionToDraft(services.messages, 'athena', '', suggestion, 'replace')
    assert.equal(next, suggestion)
    assert.equal(services.messages.getDraft('athena'), suggestion)
    assert.equal(createDemoServices().messages.getDraft('athena'), suggestion, 'continua ao recarregar')
  })

  it('acrescentar: junta ao que já foi digitado e grava tudo', () => {
    const services = createDemoServices()
    services.messages.setDraft('athena', 'Oi!')
    const next = applySuggestionToDraft(services.messages, 'athena', 'Oi!', suggestion, 'append')
    assert.equal(next, `Oi! ${suggestion}`)
    assert.equal(createDemoServices().messages.getDraft('athena'), `Oi! ${suggestion}`)
  })

  it('acrescentar depois de espaço não duplica o espaço', () => {
    const services = createDemoServices()
    assert.equal(applySuggestionToDraft(services.messages, 'athena', 'Oi! ', suggestion, 'append'), `Oi! ${suggestion}`)
  })

  it('acima de 300 caracteres: recusa e não muda o rascunho gravado', () => {
    const services = createDemoServices()
    const long = 'a'.repeat(290)
    services.messages.setDraft('athena', long)
    assert.equal(applySuggestionToDraft(services.messages, 'athena', long, suggestion, 'append'), undefined)
    assert.equal(services.messages.getDraft('athena'), long)
  })

  it('não mexe no rascunho de outra sala', () => {
    const services = createDemoServices()
    services.messages.setDraft('hermes', 'rascunho de Hermes')
    applySuggestionToDraft(services.messages, 'athena', '', suggestion, 'replace')
    assert.equal(services.messages.getDraft('hermes'), 'rascunho de Hermes')
  })
})
