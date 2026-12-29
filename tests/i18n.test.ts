// OLIMPO-106: interface languages. Fails when a catalog misses a key, has a key the others
// lack, or a translation loses or adds a {variable}; also when code calls t() with a text that is
// not in the catalogs, or passes variables the text does not use.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, it } from 'node:test'
import ts from 'typescript'
import { catalogs, DEFAULT_LOCALE, detectLocale, getLocale, locales, matchLocale, setLocaleForTests, t } from '../src/i18n/index'

const srcDir = fileURLToPath(new URL('../src/', import.meta.url))
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
const sourceFiles = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name)
  return statSync(full).isDirectory() ? sourceFiles(full) : /\.tsx?$/.test(name) && !full.includes(`${join('src', 'i18n')}`) ? [full] : []
})

type Call = { file: string; key: string; vars?: string[] }
function translationCalls(): Call[] {
  const calls: Call[] = []
  for (const file of sourceFiles(srcDir)) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText(source) === 't' && node.arguments[0]) {
        const [first, second] = node.arguments
        const vars = second && ts.isObjectLiteralExpression(second) ? second.properties.map((property) => property.name?.getText(source) ?? '').sort() : undefined
        const keys = ts.isStringLiteral(first) ? [first.text] : ts.isConditionalExpression(first) ? [first.whenTrue, first.whenFalse].filter(ts.isStringLiteral).map((literal) => literal.text) : []
        for (const key of keys) calls.push({ file, key, vars })
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return calls
}

afterEach(() => setLocaleForTests(DEFAULT_LOCALE))

describe('catálogos de idioma', () => {
  const reference = Object.keys(catalogs['pt-BR']).sort()

  it('os três catálogos têm exatamente as mesmas chaves', () => {
    for (const locale of locales) assert.deepEqual(Object.keys(catalogs[locale]).sort(), reference, locale)
  })

  it('cada tradução tem as mesmas variáveis do texto original e não está vazia', () => {
    for (const locale of locales) {
      for (const [key, value] of Object.entries(catalogs[locale])) {
        assert.ok(value.trim().length > 0 || key.trim().length === 0, `${locale}: empty "${key}"`)
        assert.deepEqual(placeholders(value), placeholders(key), `${locale}: "${key}" → "${value}"`)
      }
    }
  })

  it('todo texto usado com t() no código existe nos catálogos', () => {
    const calls = translationCalls()
    assert.ok(calls.length > 400, `only ${calls.length} calls found`)
    const missing = [...new Set(calls.filter((call) => !(call.key in catalogs['pt-BR'])).map((call) => `${call.file.replace(srcDir, '')}: ${call.key}`))]
    assert.deepEqual(missing, [])
  })

  it('as variáveis passadas a t() são as que o texto usa', () => {
    const wrong = translationCalls().filter((call) => call.vars && JSON.stringify(call.vars) !== JSON.stringify(placeholders(call.key)))
      .map((call) => `${call.file.replace(srcDir, '')}: "${call.key}" gets {${call.vars?.join(', ')}}`)
    assert.deepEqual(wrong, [])
  })

  it('o catálogo em português repete a chave como texto', () => {
    for (const [key, value] of Object.entries(catalogs['pt-BR'])) assert.equal(value, key)
  })
})

describe('escolha do idioma', () => {
  it('fora do navegador (testes, build) a interface fica em português, mesmo numa máquina em inglês', () => {
    assert.equal(getLocale(), 'pt-BR')
    assert.equal(t('Praça Central'), 'Praça Central')
  })

  it('usa ?lang=, depois a escolha salva, depois o idioma do aparelho, e cai no português', () => {
    assert.equal(detectLocale({ query: 'es', stored: 'en', languages: ['pt-BR'] }), 'es')
    assert.equal(detectLocale({ stored: 'en', languages: ['es-MX'] }), 'en')
    assert.equal(detectLocale({ languages: ['fr-FR', 'es-AR', 'en-US'] }), 'es')
    assert.equal(detectLocale({ languages: ['en-GB'] }), 'en')
    assert.equal(detectLocale({ languages: ['pt-PT'] }), 'pt-BR')
    assert.equal(detectLocale({ languages: ['fr-FR', 'de'] }), 'pt-BR')
    assert.equal(detectLocale({ query: 'xx', stored: 'yy' }), 'pt-BR')
    assert.equal(matchLocale('EN-us'), 'en')
    assert.equal(matchLocale('esperanto'), undefined)
  })

  it('traduz e preenche variáveis no idioma escolhido', () => {
    setLocaleForTests('en')
    assert.equal(t('Praça Central'), 'Central Plaza')
    assert.equal(t('{count} mensagens salvas', { count: 3 }), '3 saved messages')
    setLocaleForTests('es')
    assert.equal(t('Passo {step} de {total}', { step: 1, total: 3 }), 'Paso 1 de 3')
    assert.equal(t('texto sem tradução'), 'texto sem tradução')
  })

  it('a escolha de idioma fica numa chave própria, fora dos dados da demonstração', () => {
    const index = readFileSync(join(srcDir, 'i18n', 'index.ts'), 'utf8')
    assert.match(index, /LOCALE_STORAGE_KEY = 'olimpo:locale'/)
    assert.doesNotMatch(index, /olimpo:demo-state/)
  })

  it('o seletor de idioma aparece no cabeçalho e o documento recebe o lang', () => {
    const app = readFileSync(join(srcDir, 'ui', 'App.tsx'), 'utf8')
    assert.match(app, /className="locale-picker"[\s\S]*?changeLocale\(event\.target\.value as Locale\)/)
    assert.match(readFileSync(join(srcDir, 'main.tsx'), 'utf8'), /applyDocumentLocale\(\)/)
  })
})
