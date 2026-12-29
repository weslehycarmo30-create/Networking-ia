// OLIMPO-109: drives the test APK on a running emulator through adb, as a person would, and keeps
// the screenshots and the Android log. Runs only in CI (.github/workflows/android-emulator.yml).
// Usage: node scripts/android-emulator-check.mjs <apk> [out dir]
// Checks: the device language picks the app language (pt-BR, en, es); main navigation; the Android
// back button; closing and reopening keeps the data; it opens with no internet. It fails if the app
// crashes, if the log has an error, or if a screenshot is a single colour (a black or blank screen).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { colorStats, isSingleColor } from './png-colors.mjs'
import { ptBR } from '../src/i18n/pt-BR.ts'
import { en } from '../src/i18n/en.ts'
import { es } from '../src/i18n/es.ts'

const apk = process.argv[2]
const OUT = process.argv[3] ?? 'android-emulator'
const APP = JSON.parse(readFileSync('capacitor.config.json', 'utf8')).appId
const ACTIVITY = `${APP}/io.github.weslehycarmo30.olimpo.MainActivity`
// What is typed. The keyboard's autocorrect may change a word ("Teste" became "Mestre"): the check
// goes on with whatever the field received, and the later steps look for that same text.
const TYPED = 'Teste no emulador'
let message = ''
const BACK = 4, HOME = 3, ENTER = 66
// Device locale → language the app must show (src/i18n/index.ts falls back to pt-BR).
const LANGUAGES = [
  { device: 'en-US', lang: 'en', catalog: en },
  { device: 'es-MX', lang: 'es', catalog: es },
  { device: 'pt-BR', lang: 'pt-BR', catalog: ptBR },
]
mkdirSync(OUT, { recursive: true })

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64e6, timeout: 120000 })
const sh = (command) => adb('shell', command)
const key = (code) => sh(`input keyevent ${code}`)
const screencap = () => execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6, timeout: 60000 })
let tr = (text) => text

/** Saves a screenshot; fails when it is a single colour, after giving a slow first frame a few tries. */
async function shot(name) {
  let image
  for (let tries = 0; tries < 6; tries += 1) {
    image = screencap()
    if (!isSingleColor(image)) break
    await delay(2000)
  }
  writeFileSync(`${OUT}/${name}.png`, image)
  const stats = colorStats(image)
  assert.ok(!isSingleColor(image), `a captura ${name} tem uma cor só (${Math.round(stats.dominantShare * 100)}% da tela, ${stats.colors} tons): tela escura ou vazia`)
}

function webViewTop() {
  try {
    sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml')
    const node = sh('cat /sdcard/ui.xml').match(/<node [^>]*class="android\.webkit\.WebView"[^>]*>/)
    return node ? Number(node[0].match(/bounds="\[\d+,(\d+)\]/)[1]) : 0
  } catch { return 0 }
}
const inFront = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/) ?? [''])[0].includes(APP)
const keyboardShown = () => /mInputShown=true/.test(sh('dumpsys input_method'))

// The page is read through the WebView's inspection port (on only in this test build).
// Taps, typing and the back button are the phone's own.
let page, top = 0, calls = 0
async function connect() {
  page?.close()
  for (const end = Date.now() + 90000; Date.now() < end; await delay(500)) {
    try {
      const pid = sh(`pidof ${APP}`).trim()
      adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`)
      const target = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((item) => item.type === 'page')
      const socket = new WebSocket(target.webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      page = socket
      top = webViewTop()
      return
    } catch { /* the app is still starting */ }
  }
  throw new Error('O app não abriu a página em 90 s')
}
const js = (expression) => new Promise((resolve, reject) => {
  const id = ++calls
  const timer = setTimeout(() => reject(new Error('A página não respondeu')), 15000)
  const listen = (event) => {
    const reply = JSON.parse(event.data)
    if (reply.id !== id) return
    clearTimeout(timer); page.removeEventListener('message', listen)
    reply.result?.exceptionDetails ? reject(new Error(reply.result.exceptionDetails.exception?.description)) : resolve(reply.result?.result?.value)
  }
  page.addEventListener('message', listen)
  page.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
})
const pageText = () => js('document.body.innerText').catch(() => '')

/** Centre, in screen pixels, of the visible element: a CSS selector ("#id", ".class") or a text the button's text or label starts with. */
const locate = (wanted) => js(`(() => {
  const wanted = ${JSON.stringify(wanted)}
  const visible = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
  const all = '#.['.includes(wanted[0]) ? [...document.querySelectorAll(wanted)]
    : [...document.querySelectorAll('button,a,h1,h2,label')].filter((e) => e.textContent.trim().startsWith(wanted) || (e.getAttribute('aria-label') || '').startsWith(wanted))
  const found = all.find(visible); if (!found) return null
  let box = found.getBoundingClientRect()
  if (box.top < 60 || box.bottom > innerHeight - 60) { found.scrollIntoView({ block: 'center' }); box = found.getBoundingClientRect() }
  return { x: Math.round((box.left + box.width / 2) * devicePixelRatio), y: Math.round((box.top + box.height / 2) * devicePixelRatio), value: found.value }
})()`)
async function see(wanted, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(300)) {
    const found = await locate(wanted).catch(() => null)
    if (found) return found
  }
  throw new Error(`Não apareceu na tela: ${wanted}\nNa tela: ${(await pageText()).slice(0, 1200)}`)
}
async function tap(wanted) {
  await see(wanted); await delay(400)
  const { x, y } = await see(wanted)
  sh(`input tap ${x} ${y + top}`); await delay(900)
}
async function tapIfShown(wanted, seconds) {
  try { await see(wanted, seconds) } catch { return false }
  await tap(wanted); return true
}
const textShown = async (text, seconds = 20) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(400)) if ((await pageText()).includes(text)) return
  throw new Error(`Não apareceu na tela: ${text}\nNa tela: ${(await pageText()).slice(0, 1200)}`)
}
async function back() { key(BACK); await delay(1500) }
async function open() { sh(`am start -W -n ${ACTIVITY}`); await connect() }
function close() { page?.close(); page = undefined; sh(`am force-stop ${APP}`) }

const room = () => tr('Entrar em {name}, território de {domain}. {count} participantes fictícios.').split('{name}')[0] + tr('Templo de Atena')
// Only the plaza has this page; "Praça Central" alone also names a button on every screen.
const cityHeading = () => see('.city-page')
/** From the first screen to the Central Plaza. The avatar step may be skipped once one is saved. */
async function toPlaza() {
  await tap(tr('Explorar a demonstração'))
  await tapIfShown(tr('Continuar para a Praça Central'), 15)
  await see('#city-discovery-link')
  await tapIfShown(tr('Dispensar'), 3)
}
async function enterRoom() {
  await tap(room())
  if (await tapIfShown(tr('Li e aceito as regras'), 8)) {
    await delay(1500)
    // Focus on the message field would open the keyboard, and the next back would only close it.
    assert.ok(!keyboardShown(), 'o teclado abriu sozinho ao aceitar as regras')
  }
  await see('#message')
}

const results = []
/** Runs one check. `needs` names an earlier check this one depends on; when that one failed, this is skipped. */
async function step(name, run, needs) {
  if (needs && !needs.passed) {
    results.push(`- ⏭️ ${name}: pulado, porque falhou "${needs.name}"`); console.log(`PULADO ${name}`)
    return { name, passed: false }
  }
  try {
    await run()
    results.push(`- ✅ ${name}`); console.log(`OK    ${name}`)
    return { name, passed: true }
  } catch (error) {
    results.push(`- ❌ ${name}: ${error.message.split('\n')[0]}`); console.error(`FALHA ${name}\n${error.message}`)
    try { writeFileSync(`${OUT}/falha-${results.length}.png`, screencap()) } catch { /* emulator gone */ }
    process.exitCode = 1
    return { name, passed: false }
  }
}

adb('wait-for-device')
sh('svc power stayon true'); key(82)
sh('settings put secure show_ime_with_hard_keyboard 1')
// The emulator's own "System UI isn't responding" dialogs must not cover the app.
sh('settings put global hide_error_dialogs 1')
sh('cmd connectivity airplane-mode disable')
adb('install', '-r', apk)
adb('logcat', '-c')
// A fresh emulator shows a black screen for a while after it reports being ready.
for (let i = 0; i < 40 && isSingleColor(screencap()); i += 1) { key(HOME); await delay(3000) }

for (const language of LANGUAGES) {
  await step(`idioma do aparelho ${language.device} abre o app em ${language.lang}`, async () => {
    close(); sh(`pm clear ${APP}`)
    sh(`cmd locale set-app-locales ${APP} --user 0 --locales ${language.device}`)
    tr = (text) => language.catalog[text] ?? text
    await open()
    await see(tr('Explorar a demonstração'), 60)
    const lang = await js('document.documentElement.lang')
    assert.equal(lang, language.lang, `o app abriu em ${lang} com o aparelho em ${language.device} (navigator.languages: ${await js('JSON.stringify(navigator.languages)')})`)
    await see('.locale-picker select')
    await shot(`01-abertura-${language.lang}`)
  })
}
// The rest runs in Portuguese, the last language set above, with the data of a fresh install.

await step('navegação principal com o botão voltar do Android', async () => {
  await tap(tr('Explorar a demonstração'))
  await see(tr('Continuar para a Praça Central')); await shot('02-avatar')
  await back(); assert.ok(inFront(), 'o voltar fechou o app na escolha do avatar')
  await see(tr('Explorar a demonstração'))
  await toPlaza(); await shot('03-praca')
  await enterRoom(); await shot('04-sala')
  await back(); assert.ok(inFront(), 'o voltar fechou o app dentro da sala')
  await cityHeading(); await see('#city-discovery-link')
  await tap('#city-discovery-link'); await see('.discovery-page'); await shot('05-descobrir')
  await back(); assert.ok(inFront(), 'o voltar fechou o app na busca de membros'); await see('#city-discovery-link')
  // On a phone the profile chip is hidden (styles.css); the header's "Perfil" button is the way in.
  await tap(tr('Meu perfil')); await see('.safety-center'); await shot('06-perfil')
  await back(); assert.ok(inFront(), 'o voltar fechou o app no perfil'); await see('#city-discovery-link')
  await back(); assert.ok(!inFront(), 'na Praça, o voltar deveria devolver ao Android')
})

const sent = await step('envia uma mensagem; voltar com o teclado aberto não fecha o app', async () => {
  close(); await open()
  await toPlaza(); await enterRoom()
  await tap('#message')
  for (let i = 0; i < 20 && !keyboardShown(); i += 1) await delay(500)
  await delay(1000)
  sh(`input text '${TYPED.replaceAll(' ', '%s')}'`); await delay(1500)
  message = ((await see('#message')).value ?? '').trim()
  assert.ok(message.length >= 4, `o texto digitado não chegou ao campo (ficou "${message}")`)
  if (message !== TYPED) console.log(`O corretor do teclado trocou "${TYPED}" por "${message}"; o teste segue com o texto do campo.`)
  key(ENTER); await delay(1200)
  assert.equal(((await see('#message')).value ?? '').trim(), '', 'a mensagem não foi enviada (o campo não esvaziou)')
  // The text as the app saved it (src/services/demo-storage.ts), in case Enter committed one more correction.
  message = await js(`(JSON.parse(localStorage.getItem('olimpo:demo-state') || '{}').messages?.athena ?? []).at(-1)?.text ?? ''`)
  assert.ok(message.length >= 4, 'a mensagem enviada não foi guardada')
  await textShown(message); await shot('07-mensagem-enviada')
  for (let i = 0; i < 3 && keyboardShown(); i += 1) await back()
  assert.ok(inFront(), 'o voltar fechou o app com o teclado aberto')
  await see('#message')
})

await step('fechar e reabrir mantém a mensagem', async () => {
  await delay(1500); close(); await delay(1000); await open()
  await toPlaza(); await enterRoom()
  await textShown(message); await shot('08-reaberto')
}, sent)

await step('sem internet (modo avião) abre e mostra os dados', async () => {
  close(); sh('cmd connectivity airplane-mode enable'); await delay(2000)
  assert.match(sh('settings get global airplane_mode_on'), /1/)
  await open()
  await see(tr('Explorar a demonstração'), 60); await shot('09-sem-internet-abertura')
  await toPlaza(); await enterRoom()
  await textShown(message); await shot('10-sem-internet-sala')
}, sent)
sh('cmd connectivity airplane-mode disable')

await step('nenhum travamento nem erro no registro do Android', async () => {
  const log = adb('logcat', '-d')
  writeFileSync(`${OUT}/logcat.txt`, log)
  const lines = log.split('\n')
  const crashes = lines.filter((line, i) => (/FATAL EXCEPTION/.test(line) && lines.slice(i, i + 4).join().includes(APP)) || line.includes(`ANR in ${APP}`))
  assert.deepEqual(crashes, [], 'o app travou ou parou de responder')
  // Capacitor copies the page's console to the log; console.error comes out at level E.
  const consoleErrors = lines.filter((line) => / E Capacitor\/Console|Capacitor\/Console.*Uncaught/.test(line))
  assert.deepEqual(consoleErrors, [], 'erros no console do app')
})

const summary = `### OLIMPO no emulador (Android API ${sh('getprop ro.build.version.sdk').trim()})\n${results.join('\n')}\n`
writeFileSync(`${OUT}/resumo.md`, summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
console.log(summary)
page?.close()
