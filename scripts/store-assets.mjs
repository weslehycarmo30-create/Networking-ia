// OLIMPO-106: Play Store images in the three listing languages, from the built site, with the
// demo's fictional data. Runs in GitHub Actions (.github/workflows/store-assets.yml) with the
// runner's Chrome; needs no npm package. Usage:
//   node scripts/store-assets.mjs --base http://127.0.0.1:4173/Networking-ia/ --out store-assets
// Output follows fastlane's layout: <out>/<listing locale>/images/{icon.png, featureGraphic.png,
// phoneScreenshots/N.png}.
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ptBR } from '../src/i18n/pt-BR.ts'
import { en } from '../src/i18n/en.ts'
import { es } from '../src/i18n/es.ts'

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback }
const base = arg('base', 'http://127.0.0.1:4173/Networking-ia/')
const out = arg('out', 'store-assets')
const chrome = process.env.CHROME_PATH || 'google-chrome'
// App language → Play listing language (same codes as android/fastlane/metadata/android).
const languages = [
  { app: 'pt-BR', listing: 'pt-BR', catalog: ptBR, tagline: 'Uma praça digital para ideias e networking', note: 'Demonstração · perfis fictícios' },
  { app: 'en', listing: 'en-US', catalog: en, tagline: 'A digital plaza for ideas and networking', note: 'Demo · fictional profiles' },
  { app: 'es', listing: 'es-419', catalog: es, tagline: 'Una plaza digital para ideas y networking', note: 'Demo · perfiles ficticios' },
]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function startChrome() {
  const profile = await mkdtemp(join(tmpdir(), 'olimpo-chrome-'))
  const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
  for (let i = 0; i < 50; i += 1) {
    try { const version = await (await fetch('http://127.0.0.1:9333/json/version')).json(); return { proc, ws: version.webSocketDebuggerUrl } } catch { await sleep(200) }
  }
  proc.kill(); throw new Error('Chrome did not start')
}

function connect(url) {
  const socket = new WebSocket(url)
  let id = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) { const { resolve, reject } = pending.get(message.id); pending.delete(message.id); message.error ? reject(new Error(message.error.message)) : resolve(message.result) }
  })
  const ready = new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject) })
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { id += 1; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params, sessionId })) })
  return { ready, send, close: () => socket.close() }
}

async function newPage(cdp, width, height, scale) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext')
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const page = (method, params) => cdp.send(method, params, sessionId)
  await page('Page.enable')
  await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 700 })
  return { page, close: () => cdp.send('Target.disposeBrowserContext', { browserContextId }) }
}

async function evaluate(page, expression) {
  const result = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  return result.result.value
}

async function shot(page, file) {
  // No focus ring or passing notice in the store image.
  await page('Runtime.evaluate', { expression: "document.activeElement?.blur(); if (!document.getElementById('store-shot-style')) document.head.insertAdjacentHTML('beforeend', '<style id=store-shot-style>.toast{visibility:hidden!important}</style>')" })
  await sleep(200)
  const { data } = await page('Page.captureScreenshot', { format: 'png' })
  await writeFile(file, Buffer.from(data, 'base64'))
  console.log('wrote', file)
}

// Clicks the first button whose text or label contains the translation of a Portuguese key.
const clickExpr = (text) => `(async () => {
  const want = ${JSON.stringify(text)}
  for (let i = 0; i < 40; i += 1) {
    const button = [...document.querySelectorAll('button')].find((b) => (b.textContent + ' ' + (b.getAttribute('aria-label') || '')).includes(want))
    if (button) { button.scrollIntoView({ block: 'center' }); button.click(); await new Promise((r) => setTimeout(r, 400)); return true }
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error('button not found: ' + want + ' | on screen: ' + [...document.querySelectorAll('button')].slice(0, 12).map((b) => b.textContent.trim().slice(0, 30)).join(' / '))
})()`

async function phoneScreenshots(cdp, language, dir) {
  const tr = (key) => language.catalog[key] ?? key
  // 1080 × 1920 (9:16), inside the Play limits for phone screenshots.
  const { page, close } = await newPage(cdp, 360, 640, 3)
  const go = async (url) => { await page('Page.navigate', { url }); await sleep(1500) }
  await go(`${base}?lang=${language.app}`)
  await shot(page, join(dir, '1.png'))
  await evaluate(page, clickExpr(tr('Explorar a demonstração')))
  await evaluate(page, clickExpr(tr('Continuar para a Praça Central')))
  await evaluate(page, clickExpr(tr('Dispensar')))
  await evaluate(page, 'window.scrollTo(0, 0)')
  await shot(page, join(dir, '2.png'))
  await evaluate(page, clickExpr(tr('Entrar em {name}, território de {domain}. {count} participantes fictícios.').split('{name}')[0] + tr('Templo de Atena')))
  await evaluate(page, clickExpr(tr('Li e aceito as regras')))
  await evaluate(page, `document.querySelector('.message-list')?.scrollIntoView({ block: 'start' })`)
  await shot(page, join(dir, '3.png'))
  await evaluate(page, clickExpr(tr('Voltar à Praça Central')))
  await evaluate(page, clickExpr(tr('Descobrir membros · Ágora de Hermes')))
  await evaluate(page, 'window.scrollTo(0, 0)')
  await shot(page, join(dir, '4.png'))
  await evaluate(page, clickExpr(tr('Meu perfil')))
  await evaluate(page, `document.querySelector('.safety-center')?.scrollIntoView({ block: 'start' })`)
  await shot(page, join(dir, '5.png'))
  await close()
}

const brandPage = (body, width, height) => `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;overflow:hidden;background:#101820;font-family:Arial,Helvetica,sans-serif">${body}</body></html>`)}`
const mark = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 108 108"><circle cx="54" cy="54" r="24" fill="none" stroke="#C1935E" stroke-width="3.4"/><ellipse cx="54" cy="55" rx="9.5" ry="12.5" fill="none" stroke="#E2B77E" stroke-width="4.6"/></svg>`

async function brandImages(cdp, language, dir) {
  const feature = await newPage(cdp, 1024, 500, 1)
  await feature.page('Page.navigate', { url: brandPage(`<div style="display:flex;align-items:center;gap:40px;height:100%;padding:0 70px;box-sizing:border-box;background:radial-gradient(circle at 80% 30%,#22343c,#101820 60%)">${mark(240)}<div><div style="color:#e9e5dc;font-size:64px;font-weight:700;letter-spacing:4px">OLIMPO</div><div style="color:#e2b77e;font-size:34px;margin-top:14px;line-height:1.25">${language.tagline}</div><div style="color:#9ca7a6;font-size:22px;margin-top:22px">${language.note}</div></div></div>`, 1024, 500) })
  await sleep(500)
  await shot(feature.page, join(dir, 'featureGraphic.png'))
  await feature.close()
  const icon = await newPage(cdp, 512, 512, 1)
  await icon.page('Page.navigate', { url: brandPage(`<div style="display:grid;place-items:center;width:512px;height:512px">${mark(512)}</div>`, 512, 512) })
  await sleep(300)
  await shot(icon.page, join(dir, 'icon.png'))
  await icon.close()
}

const { proc, ws } = await startChrome()
const cdp = connect(ws)
try {
  await cdp.ready
  for (const language of languages) {
    const images = join(out, language.listing, 'images')
    await mkdir(join(images, 'phoneScreenshots'), { recursive: true })
    await brandImages(cdp, language, images)
    await phoneScreenshots(cdp, language, join(images, 'phoneScreenshots'))
  }
} finally {
  cdp.close()
  proc.kill()
}
