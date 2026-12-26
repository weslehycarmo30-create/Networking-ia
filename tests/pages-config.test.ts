// OLIMPO-094: the GitHub Pages build depends on a few values that must agree with each other.
// A wrong base path or share-image address publishes a blank page or a link without preview.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const siteUrl = 'https://weslehycarmo30-create.github.io/Networking-ia/'
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url))
const indexHtml = read('index.html').toString('utf8')
const meta = (attribute: 'name' | 'property', key: string) =>
  indexHtml.match(new RegExp(`<meta ${attribute}="${key}" content="([^"]*)"`))?.[1]

describe('configuração do GitHub Pages', () => {
  it('o build usa o mesmo caminho base do endereço publicado', () => {
    const config = read('vite.config.ts').toString('utf8')
    assert.match(config, /command === 'build' && mode !== 'android' \? '\/Networking-ia\/' : '\/'/)
    assert.equal(new URL(siteUrl).pathname, '/Networking-ia/')
  })

  it('metatags de compartilhamento apontam para o site publicado', () => {
    assert.equal(meta('property', 'og:url'), siteUrl)
    assert.equal(meta('property', 'og:image'), `${siteUrl}og-image.png`)
    assert.equal(meta('name', 'twitter:image'), `${siteUrl}og-image.png`)
    assert.equal(meta('name', 'twitter:card'), 'summary_large_image')
    assert.equal(meta('property', 'og:image:width'), '1200')
    assert.equal(meta('property', 'og:image:height'), '630')
  })

  it('a imagem de compartilhamento é um PNG 1200×630 e cabe na prévia de mensageiros', () => {
    const png = read('public/og-image.png')
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    assert.equal(png.readUInt32BE(16), 1200)
    assert.equal(png.readUInt32BE(20), 630)
    // WhatsApp drops previews whose image is larger than about 300 kB.
    assert.ok(png.length < 300 * 1024, `og-image.png tem ${png.length} bytes`)
  })

  it('o ícone existe e é referenciado por caminho que o build reescreve', () => {
    assert.match(read('public/favicon.svg').toString('utf8'), /^<svg /)
    assert.match(indexHtml, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg" \/>/)
  })
})
