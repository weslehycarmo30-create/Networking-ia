// OLIMPO-104: static checks of the Android project (Capacitor), so mistakes show up without an
// Android build on this machine. The bundle itself is built in .github/workflows/android.yml.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const capacitorConfig = JSON.parse(read('capacitor.config.json')) as { appId: string; webDir: string }
const appGradle = read('android/app/build.gradle')
const variables = read('android/variables.gradle')
const manifest = read('android/app/src/main/AndroidManifest.xml')
const sdk = (name: string) => Number(variables.match(new RegExp(`${name} = (\\d+)`))?.[1])

function filesUnder(dir: string): string[] {
  const path = fileURLToPath(new URL(dir, root))
  return readdirSync(path).flatMap((name) => {
    const full = join(path, name)
    const relative = `${dir}/${name}`
    return statSync(full).isDirectory() ? filesUnder(relative) : [relative]
  })
}

describe('projeto Android', () => {
  it('o ID do app fica só no capacitor.config.json e o Gradle o lê de lá', () => {
    assert.match(capacitorConfig.appId, /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/)
    assert.match(appGradle, /JsonSlurper\(\)\.parse\(file\('\.\.\/\.\.\/capacitor\.config\.json'\)\)/)
    assert.match(appGradle, /applicationId olimpoAppId/)
    assert.doesNotMatch(appGradle, /applicationId "/)
    assert.doesNotMatch(read('android/app/src/main/res/values/strings.xml'), new RegExp(capacitorConfig.appId.replaceAll('.', '\\.')))
  })

  it('atende ao nível de API exigido pela Play (36 ou mais)', () => {
    assert.ok(sdk('targetSdkVersion') >= 36, `targetSdk ${sdk('targetSdkVersion')}`)
    assert.ok(sdk('compileSdkVersion') >= sdk('targetSdkVersion'))
    assert.match(appGradle, /targetSdkVersion rootProject\.ext\.targetSdkVersion/)
    assert.ok(sdk('minSdkVersion') >= 26, 'Capacitor 9 does not support less than API 26')
  })

  it('pede só a permissão de internet', () => {
    const permissions = [...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)].map((match) => match[1])
    assert.deepEqual(permissions, ['android.permission.INTERNET'])
  })

  it('usa a marca do OLIMPO, não os ícones e a abertura padrão do Capacitor', () => {
    const resources = filesUnder('android/app/src/main/res')
    assert.deepEqual(resources.filter((path) => /\.(png|jpg|webp)$/.test(path)), [], 'no bitmap leftovers from the template')
    assert.match(read('android/app/src/main/res/values/ic_launcher_background.xml'), /#101820/)
    assert.match(read('public/favicon.svg'), /#101820/)
    const adaptive = read('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml')
    assert.match(adaptive, /@drawable\/ic_launcher_foreground/)
    assert.match(adaptive, /<monochrome /)
    assert.ok(existsSync(new URL('android/app/src/main/res/drawable/splash.xml', root)))
  })

  it('o app usa o build com caminho base próprio e o depurador da WebView fica desligado', () => {
    assert.equal(capacitorConfig.webDir, 'dist')
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts
    assert.match(scripts['build:android'], /vite build --mode android/)
    assert.match(read('vite.config.ts'), /mode !== 'android'/)
    assert.equal((capacitorConfig as { android?: { webContentsDebuggingEnabled?: boolean } }).android?.webContentsDebuggingEnabled, false)
  })
})
