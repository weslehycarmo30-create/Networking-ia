import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { deflateSync } from 'node:zlib'
import { backAction, navigateToTerritory } from '../src/navigation/routes'
import { createDemoServices } from '../src/services/demo'
import { focusAfterRulesAccepted } from '../src/ui/rules-focus'
import { installMemoryStorage } from './memory-storage'
import { colorStats, decodePng, isSingleColor } from '../scripts/png-colors.mjs'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

function crc32(buffer: Buffer) {
  let crc = ~0
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return ~crc >>> 0
}
function chunk(type: string, body: Buffer) {
  const head = Buffer.alloc(8); head.writeUInt32BE(body.length, 0); head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
  return Buffer.concat([head, body, crc])
}
/** RGBA PNG; `filter` exercises the decoder's row filters. */
function png(width: number, height: number, color: (x: number, y: number) => [number, number, number], filter = 0) {
  const rows: Buffer[] = []
  let previous = Buffer.alloc(width * 4)
  for (let y = 0; y < height; y += 1) {
    const line = Buffer.alloc(width * 4)
    for (let x = 0; x < width; x += 1) { const [r, g, b] = color(x, y); line.set([r, g, b, 255], x * 4) }
    const encoded = Buffer.from(line)
    if (filter === 1) for (let i = width * 4 - 1; i >= 4; i -= 1) encoded[i] = (line[i] - line[i - 4]) & 255
    if (filter === 2) for (let i = 0; i < width * 4; i += 1) encoded[i] = (line[i] - previous[i]) & 255
    rows.push(Buffer.from([filter]), encoded)
    previous = line
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}

test('Android back button: inner screens go back inside the app, first screens hand back to Android', () => {
  assert.equal(backAction('room'), 'city')
  assert.equal(backAction('saved'), 'city')
  assert.equal(backAction('discover'), 'close-discovery')
  assert.equal(backAction('profile'), 'close-profile')
  assert.equal(backAction('avatar'), 'landing')
  assert.equal(backAction('city'), 'exit')
  assert.equal(backAction('landing'), 'exit')
})

test('the native app asks the page before closing on back', () => {
  const activity = read('android/app/src/main/java/io/github/weslehycarmo30/olimpo/MainActivity.java')
  assert.match(activity, /OnBackPressedCallback/)
  assert.match(activity, /window\.olimpoBack/)
  const app = read('src/ui/App.tsx')
  assert.match(app, /olimpoBack = \(\) => androidBack\.current\(\)/)
  assert.match(app, /backAction\(nav\.screen\)/)
})

test('PNG decoder reads every row filter the same', () => {
  const color = (x: number, y: number): [number, number, number] => [x * 20, y * 30, (x + y) * 10]
  for (const filter of [0, 1, 2]) {
    const { width, height, pixels } = decodePng(png(6, 4, color, filter))
    assert.equal(width, 6); assert.equal(height, 4)
    assert.deepEqual([...pixels.subarray((2 * 6 + 3) * 4, (2 * 6 + 3) * 4 + 4)], [60, 60, 50, 255])
  }
})

test('a black or blank screenshot counts as a single colour; a real screen does not', () => {
  assert.equal(isSingleColor(png(120, 200, () => [0, 0, 0])), true)
  assert.equal(isSingleColor(png(120, 200, () => [16, 24, 32])), true)
  // A dark screen with only a status bar of white icons is still blank.
  assert.equal(isSingleColor(png(120, 200, (x, y) => y < 3 && x % 4 === 0 ? [255, 255, 255] : [5, 5, 5])), true)
  const screen = png(120, 200, (x, y) => y < 60 ? [16, 24, 32] : y < 120 ? [225, 183, 126] : [(x * 2) % 256, (y * 3) % 256, 120])
  assert.equal(isSingleColor(screen), false)
  assert.ok(colorStats(screen).colors > 6)
})

test('the emulator workflow builds a debug APK with a throwaway key and tests on API 36', () => {
  const workflow = read('.github/workflows/android-emulator.yml')
  assert.match(workflow, /API: 36/)
  assert.match(workflow, /keytool -genkeypair/)
  assert.match(workflow, /assembleDebug/)
  assert.match(workflow, /scripts\/android-emulator-check\.mjs/)
  assert.match(workflow, /upload-artifact/)
  assert.doesNotMatch(workflow, /secrets\.|bundleRelease|upload-google-play|r0adkll/)
  const check = read('scripts/android-emulator-check.mjs')
  for (const device of ['en-US', 'es-MX', 'pt-BR']) assert.ok(check.includes(`'${device}'`), device)
  for (const part of ['pulado', 'airplane-mode enable', 'force-stop', 'FATAL EXCEPTION', 'isSingleColor', 'keyevent']) assert.ok(check.includes(part), part)
})

test('the committed app config keeps WebView inspection off; only the CI test build turns it on', () => {
  const config = JSON.parse(read('capacitor.config.json'))
  assert.equal(config.android.webContentsDebuggingEnabled, false)
})

test('touch path: accept the rules, enter the room, one back press returns to the plaza', () => {
  installMemoryStorage()
  const services = createDemoServices()
  const room = services.rooms.getRoom('athena')
  assert.ok(room)
  const nav = navigateToTerritory(room)
  services.participants.joinRoom(room.id)
  services.safety.acceptRules()
  assert.equal(services.safety.hasAcceptedRules(), true)
  // On a touch screen the message field is not focused, so no keyboard eats the first back press.
  assert.equal(focusAfterRulesAccepted(true), 'heading')
  assert.equal(focusAfterRulesAccepted(false), 'message')
  assert.equal(backAction(nav.screen), 'city')
  // Accepting again on reopening is not needed: the acceptance is stored.
  assert.equal(createDemoServices().safety.hasAcceptedRules(), true)
  const app = read('src/ui/App.tsx')
  const accept = app.slice(app.indexOf('function acceptCommunityRules'), app.indexOf('function submitDemoReport'))
  assert.match(accept, /focusAfterRulesAccepted\(hasCoarsePointer\(\)\)/)
  assert.doesNotMatch(accept, /requestAnimationFrame\(\(\) => messageInput\.current\?\.focus\(\)\)/)
})

test('the history search button keeps its own size inside the chat header', () => {
  const css = read('src/ui/styles.css')
  // `.chat-top button` (20 px icon buttons) is more specific than `.message-search-toggle` alone.
  assert.match(css, /\.chat-top button\{[^}]*font-size:20px/)
  assert.match(css, /\.chat-top \.message-search-toggle,\.message-search-toggle,\.message-search-controls button\{[^}]*font-size:11px/)
})
