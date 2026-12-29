// OLIMPO-106: Play Store listing in the three languages, within Play's length limits, honest
// about being a demo, and legal drafts marked as unreviewed translations.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const listing = (locale: string, file: string) => read(`android/fastlane/metadata/android/${locale}/${file}`)
const locales = ['pt-BR', 'en-US', 'es-419']
const chars = (text: string) => [...text.trim()].length

describe('ficha da Play Store', () => {
  it('tem título, descrições e novidades nos três idiomas, dentro dos limites da Play', () => {
    for (const locale of locales) {
      assert.ok(chars(listing(locale, 'title.txt')) <= 30, `${locale} title`)
      assert.ok(chars(listing(locale, 'short_description.txt')) <= 80, `${locale} short`)
      const full = listing(locale, 'full_description.txt')
      assert.ok(chars(full) > 500 && chars(full) <= 4000, `${locale} full`)
      assert.ok(chars(listing(locale, 'changelogs/1.txt')) <= 500, `${locale} changelog`)
    }
  })

  it('diz que é uma demonstração com perfis fictícios e que denúncias ainda não chegam a ninguém', () => {
    const words: Record<string, RegExp[]> = {
      'pt-BR': [/DEMONSTRAÇÃO/, /fictícios/, /ninguém os recebe/],
      'en-US': [/DEMO/, /fictional/, /nobody receives them/],
      'es-419': [/DEMOSTRACIÓN/, /ficticios/, /nadie los recibe/],
    }
    for (const locale of locales) {
      for (const word of words[locale]) assert.match(listing(locale, 'full_description.txt'), word, locale)
      assert.match(listing(locale, 'short_description.txt'), /fict/i, locale)
    }
  })

  it('não traz e-mail, telefone nem endereço de contato inventado', () => {
    for (const locale of locales) {
      const text = locales.map(() => listing(locale, 'full_description.txt')).join(' ')
      assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.\w+|https?:\/\/|\+\d{2}/, locale)
    }
  })

  it('as imagens são geradas no GitHub com o idioma fixado e dados fictícios', () => {
    const script = read('scripts/store-assets.mjs')
    assert.match(script, /\?lang=\$\{language\.app\}/)
    for (const locale of locales) assert.match(script, new RegExp(`listing: '${locale}'`))
    const workflow = read('.github/workflows/store-assets.yml')
    assert.match(workflow, /node scripts\/store-assets\.mjs/)
    assert.doesNotMatch(workflow, /secrets\./)
    assert.equal(existsSync(new URL('android/fastlane/metadata/android/pt-BR/images', root)), false, 'images are an artifact, not committed')
  })
})

describe('textos legais traduzidos', () => {
  const drafts = ['docs/legal/en/PRIVACY-POLICY.md', 'docs/legal/en/CHILD-SAFETY.md', 'docs/legal/es/POLITICA-DE-PRIVACIDAD.md', 'docs/legal/es/SEGURIDAD-INFANTIL.md']

  it('estão marcados como rascunho e tradução sem revisão, e usam o mesmo arquivo de contato', () => {
    for (const path of drafts) {
      const text = read(path)
      assert.match(text.split('\n')[0], /DRAFT, TRANSLATION NOT REVIEWED|BORRADOR, TRADUCCIÓN SIN REVISAR/, path)
      assert.match(text, /\(\.\.\/CONTATO\.md\)/, path)
      assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[\w.]+/, path)
    }
  })
})
