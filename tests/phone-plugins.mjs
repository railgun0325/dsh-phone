import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { inspectorWorker, resolveSearch, rgPath } from '../scripts/android-plugins.mjs'
import { existsSync } from 'node:fs'

test('only the DSH search adapter resolves Termux rg, with a useful missing-package error', () => {
  const parentURL = 'file:///node_modules/@deepseek-ai/dsh-util-ripgrep/lib/index.js?cache'
  const next = () => 'upstream'
  const resolve = (parentURL, spec = '@vscode/ripgrep') => resolveSearch(spec, { parentURL }, next)
  assert.equal(resolve(parentURL.replace('file:', 'https:')), 'upstream')
  assert.equal(resolve(parentURL.replace('dsh-util', 'other')), 'upstream')
  assert.equal(resolve(parentURL, 'other'), 'upstream')
  assert.equal(resolve(undefined), 'upstream')
  if (existsSync(rgPath)) assert.ok(resolve(parentURL).shortCircuit)
  else assert.throws(() => resolve(parentURL), /缺少 ripgrep/)
})

const entry = '@deepseek-ai/dsh-experimental-inspector/lib/index.js'
const file = 'file:///node_modules/' + entry
const original = 'transferList: [boot.hostSourcePort],\n\texecArgv: []'
const fixed = original.replace('[]', '["--expose-internals"]')

test('both WebView clients declare audio capture and audio device selection', async () => {
  for (const flavor of ['shizuku', 'root']) {
    const xml = await readFile(new URL('../app/' + flavor + '/AndroidManifest.xml', import.meta.url), 'utf8')
    for (const permission of ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS']) {
      assert.ok(xml.includes('<uses-permission android:name="android.permission.' + permission + '"'), flavor + ': ' + permission)
    }
    assert.match(xml, /android\.hardware\.microphone" android:required="false"/)
  }
})

test('only the inspector worker gets the required Node loader flag', () => {
  const bytes = Buffer.from(original)
  assert.equal(inspectorWorker(file + '?reload=1', bytes), fixed)
  assert.equal(bytes.toString(), original)
  assert.equal(inspectorWorker(file, fixed), fixed)
  assert.equal(inspectorWorker(file, 'execArgv: []'), 'execArgv: []')
  assert.equal(inspectorWorker(file.replace('inspector', 'other'), bytes), bytes)
  assert.equal(inspectorWorker(file.replace('file:', 'https:'), bytes), bytes)
})

test('the pinned DSH inspector still matches the Android worker fix', {
  skip: !process.env.DSH_MODULES
}, async () => {
  const path = join(process.env.DSH_MODULES, entry)
  const source = await readFile(path, 'utf8')
  const patched = inspectorWorker(pathToFileURL(path).href, source)
  assert.notEqual(patched, source)
  assert.equal(patched.replace('["--expose-internals"]', '[]'), source)
})

test('a fresh pnpm install resolves its runtime through a symlink and uses the configured mirror', async t => {
  const wrapper = fileURLToPath(new URL('../scripts/pnpm', import.meta.url))
  const home = await mkdtemp(join(tmpdir(), 'phone pnpm-'))
  t.after(() => rm(home, { recursive:true, force:true }))
  await symlink(wrapper, join(home, 'pnpm'))
  await writeFile(join(home, '.npmrc'), 'registry=https://registry.npmmirror.com\n')
  await writeFile(join(home, 'flock'), '#!/bin/sh\nexit 0\n', { mode:0o700 })
  // Fail the simulated download before publishing anything to the shared cache.
  await writeFile(join(home, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$HOME/flags"\nexit 42\n', { mode:0o700 })
  const result = spawnSync('bash', [join(home, 'pnpm'), '--version'], {
    encoding:'utf8', env:{ HOME:home, PATH:home + ':' + dirname(process.execPath) + ':/usr/bin:/bin' }
  })
  assert.equal(result.status, 42, result.stderr)
  const flags = (await readFile(join(home, 'flags'), 'utf8')).split('\n')
  assert.ok(flags.includes('--registry=https://registry.npmmirror.com'))
  assert.ok(flags.includes('--strict-ssl=true'))
  assert.ok(flags.includes('--ignore-scripts'))
  assert.equal(existsSync(flags[flags.indexOf('--prefix') + 1]), false)
})

test('the Termux launcher uses the private cached pnpm and preserves arguments', async t => {
  const wrapper = fileURLToPath(new URL('../scripts/pnpm', import.meta.url))
  const script = await readFile(wrapper, 'utf8')
  assert.ok(script.startsWith('#!/data/data/com.termux/files/usr/bin/bash\n'))
  const version = script.match(/^version=(\d+\.\d+\.\d+)$/m)[1]
  const home = await mkdtemp(join(tmpdir(), 'phone-pnpm-'))
  t.after(() => rm(home, { recursive:true, force:true }))
  const binary = join(home, '.dsh-phone/tools/pnpm-' + version, 'node_modules/pnpm/bin/pnpm.cjs')
  await mkdir(dirname(binary), { recursive:true })
  await writeFile(binary, 'console.log(JSON.stringify(process.argv.slice(2)))')
  const args = ['add', '--dir', 'profile with spaces', 'dsh-context@0.95.3']
  const result = spawnSync('bash', [wrapper, ...args], {
    encoding: 'utf8', env: { HOME:home, PATH:dirname(process.execPath) + ':/usr/bin:/bin' }
  })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), args)
})
