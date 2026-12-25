// node --test tests/plugin-control.mjs
// Set DSH_TOOLS_DIR to an installed @deepseek-ai/dsh-tools directory to run
// with its real argument validation. Offline runs exercise the same plugin
// code with defineTool as an identity function. No device or root is needed.
import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir, uptime } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = await mkdtemp(join(tmpdir(), 'dsh-phone-test-'))
const tokenFile = join(home, '.dsh-bridge-token')
const sdk = join(home, 'node_modules/@deepseek-ai/dsh-tools')
const realSdk = process.env.DSH_TOOLS_DIR
await mkdir(join(home, 'node_modules/@deepseek-ai'), { recursive: true })
if (realSdk) {
  await symlink(resolve(realSdk), sdk, 'dir')
} else {
  await mkdir(sdk)
  await writeFile(join(sdk, 'package.json'), '{"type":"module","main":"index.js"}')
  await writeFile(join(sdk, 'index.js'), 'export const defineTool = spec => spec')
}
await copyFile(new URL('../plugin/index.js', import.meta.url), join(home, 'plugin.mjs'))
// Isolate HOME, prevent discovery of a real su or any Termux tools.
process.env.HOME = home
process.env.PATH = home + ':/usr/bin:/bin'
process.env.DSH_ANDROID_BACKEND = 'shizuku'
const requests = []
let reply
function success(stdout = '') {
  return { ok: true, exitCode: 0, stdout, stderr: '' }
}
const server = createServer(async (req, res) => {
  req.setEncoding('utf8')
  let body = ''
  for await (const chunk of req) body += chunk
  const command = req.headers['x-dsh-cmd'] ?? body
  requests.push({ headers: req.headers, body, command, method: req.method, path: req.url })
  const data = reply(command, res)
  res.end(typeof data === 'string' ? data : JSON.stringify(data))
})
const localFetch = globalThis.fetch
after(async () => {
  globalThis.fetch = localFetch
  server.closeAllConnections()
  server.close()
  await rm(home, { recursive: true, force: true })
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
globalThis.fetch = (url, options) => {
  assert.equal(String(url), 'http://127.0.0.1:36527/exec')
  return localFetch('http://127.0.0.1:' + server.address().port + '/exec', options)
}
const plugin = await import(pathToFileURL(join(home, 'plugin.mjs')))
const tools = new Map()
plugin.apply({ tools: { register(tool) {
  assert(!tools.has(tool.name), 'duplicate tool ' + tool.name)
  tools.set(tool.name, tool)
} } })
async function call(name, args = {}, signal = new AbortController().signal) {
  const tool = tools.get('android_' + name)
  const value = await tool.execute(args, { signal })
  assert.deepEqual(JSON.parse(JSON.stringify(value)), value, 'lossless JSON')
  assert.equal(tool.output.render(args, value)[0].type, 'text')
  return value
}
beforeEach(async () => {
  requests.length = 0
  reply = () => success()
  await writeFile(tokenFile, 'test-token\n')
})

test('registers the full tool set and keeps plain Termux commands off the bridge', async () => {
  assert.equal(tools.size, 28)
  const result = await call('shell', { root: false, command: 'printf test; exit 3' })
  assert.equal(result.code, 3)
  assert.equal(result.stdout, 'test')
  assert.equal(result.ok, false)
  assert.equal(requests.length, 0)
})
test('shell commands do not receive DSH credentials in their environment', async t => {
  const saved = process.env.DEEPSEEK_API_KEY
  t.after(() => {
    if (saved === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = saved
  })
  process.env.DEEPSEEK_API_KEY = 'test-only'
  assert.equal((await call('shell', { command: 'test -z "$DEEPSEEK_API_KEY"' })).ok, true)
  assert.equal(process.env.DEEPSEEK_API_KEY, 'test-only')
})
test('project commands default to the session cwd and never retry on the system channel', async () => {
  const agent = {}
  const signal = new AbortController().signal
  let shell
  plugin.apply({
    tools: { register(tool) { if (tool.name === 'android_shell') shell = tool } },
    workingDirectory: { ensure(a, s) {
      assert.equal(a, agent)
      assert.equal(s, signal)
      return home
    } },
  })
  await writeFile(join(home, 'project.txt'), 'session-only')
  const result = await shell.execute({ command: 'cat project.txt' }, { agent, signal })
  assert.equal(result.backend, 'termux')
  assert.equal(result.stdout, 'session-only')
  assert.equal((await shell.execute({ command: 'exit 1' }, { agent, signal })).ok, false)
  assert.equal(requests.length, 0)
})
test('Root is opt-in, bound to a live host and expires without blocking project work', async t => {
  const dir = join(home, '.dsh-phone')
  const file = join(dir, 'root-window')
  const bin = join(home, 'su')
  await mkdir(dir, { recursive: true })
  await writeFile(bin, '#!/bin/sh\nprintf mock-su\n', { mode: 0o700 })
  t.after(async () => {
    process.env.DSH_ANDROID_BACKEND = 'shizuku'
    await rm(bin)
    await rm(file, { force: true })
  })
  const system = () => call('shell', { root: true, command: 'id -u' })
  process.env.DSH_ANDROID_BACKEND = 'root'
  assert.match((await system()).stderr, /已关闭/)
  assert.equal((await call('shell', { command: 'printf user' })).stdout, 'user')
  const pid = process.pid, since = uptime()
  for (const value of [null, {}, {pid:pid+1,since}, {pid,since:since-1801}, {pid,since:since+100}]) {
    await writeFile(file, JSON.stringify(value))
    assert.equal((await system()).ok, false)
  }
  await writeFile(file, JSON.stringify({ pid, since }))
  assert.equal((await system()).stdout, 'mock-su')
  await rm(file)
  assert.equal((await system()).ok, false)
  delete process.env.DSH_ANDROID_BACKEND
  await rm(tokenFile)
  assert.equal((await system()).ok, false)
  assert.equal(requests.length, 0)
})
test('Root Binder transport preserves quotes, both streams and exit status without replay', async () => {
  const command = "printf \"it's 100%% 你好\\n\"; printf 'line two\\n'\nprintf 'bad\\n' >&2; echo hit >>hits; exit 73"
  const wrapped = plugin.rootCommand(command).replaceAll('/system/bin/', '/bin/')
  const result = spawnSync('/bin/bash', ['-c', wrapped], { cwd:home, encoding:'utf8' })
  assert.equal(result.status, 73)
  assert.equal(result.stdout, "it's 100% 你好\nline two\n")
  assert.equal(result.stderr, 'bad\n')
  assert.equal(await readFile(join(home, 'hits'), 'utf8'), 'hit\n')
})
test('the actual DSH SDK rejects nonnumeric input coordinates', { skip: !realSdk }, async () => {
  await assert.rejects(call('tap', { x: '7; id', y: 10 }), /invalid arguments/)
  assert.equal(requests.length, 0)
})
test('Cordis and the DSH 0.3 native registry dispatch through the execution pipeline', { skip: !realSdk }, async t => {
  const require = createRequire(resolve(realSdk, 'package.json'))
  const load = name => import(pathToFileURL(require.resolve('@deepseek-ai/' + name)))
  const { default: Tools } = await load('dsh-tools')
  if (typeof Tools?.prototype?.setRoot !== 'function') return t.skip('legacy SDK without native registry')
  const { Context } = await load('cordis')
  const { NativeToolRegistry } = await load('dsh-tools/pipeline')
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  ctx.provide('systemPrompt', { tools() {} })
  ctx.provide('workingDirectory', { ensure: async () => home })
  await ctx.plugin(Tools).await()
  ctx.tools.setRoot(new NativeToolRegistry())
  await ctx.plugin(plugin).await()
  assert.equal(ctx.tools.getAll().length, 28)
  reply = () => success('uid=2000(shell)')
  const batch = await ctx.tools.execute({
    calls: [{ type: 'tool_call', id: 'probe', name: 'android_shell', arguments: '{"command":"id","root":true}' }],
    signal: new AbortController().signal,
  })
  const result = batch.results[0].result
  assert.equal(result.isError, false)
  assert.equal(result.value.stdout, 'uid=2000(shell)')
  assert.equal(result.value.backend, 'shizuku')
  assert.deepEqual(JSON.parse(result.content[0].text), result.value)
})

test('ASCII remains compatible with the original bridge and token rotation is immediate', async () => {
  reply = () => success('uid=2000(shell)')
  const started = Date.now()
  assert.equal((await call('shell', { root: true, command: 'id' })).ok, true)
  assert.equal(requests[0].method, 'POST')
  assert.equal(requests[0].headers['x-dsh-cmd'], 'id')
  assert.equal(requests[0].headers['x-dsh-token'], 'test-token')
  const startBy = Number(requests[0].headers['x-dsh-start-by-ms'])
  assert.ok(startBy >= started + 5000 && startBy <= Date.now() + 5000)
  await writeFile(tokenFile, 'restarted')
  await call('shell', { root: true, command: 'id' })
  assert.equal(requests[1].headers['x-dsh-token'], 'restarted')
})
test('UTF-8, multiline and long commands reach the bridge unmodified as request bodies', async () => {
  for (const command of ['echo 中文🐳', 'echo 1\necho 2', 'echo ' + 'x'.repeat(10000)]) {
    const result = await call('shell', { root: true, command, timeoutMs: 2510 })
    assert.equal(result.ok, true, result.stderr)
    assert.equal(requests.at(-1).body, command)
    assert.equal(requests.at(-1).headers['x-dsh-cmd'], undefined)
    assert.equal(requests.at(-1).headers['x-dsh-timeout-ms'], '2510')
  }
})
test('bad credentials, HTTP errors and malformed responses never report success', async () => {
  reply = (_, res) => { res.statusCode = 401; return success() }
  const denied = await call('shell', { root: true, command: 'id' })
  assert.equal(denied.ok, false)
  assert.match(denied.stderr, /401/)
  reply = () => 'not-json'
  assert.match((await call('shell', { root: true, command: 'id' })).stderr, /JSON/)
  reply = () => ({ ...success(), ok: false })
  assert.equal((await call('shell', { root: true, command: 'id' })).ok, false)
  await rm(tokenFile)
  assert.match((await call('shell', { root: true, command: 'id' })).stderr, /桥接令牌/)
  assert.equal(requests.length, 3)
})
test('a cancelled command does not reach Shizuku', async () => {
  const signal = AbortSignal.abort()
  assert.equal((await call('shell', { root: true, command: 'id' }, signal)).ok, false)
  assert.equal(requests.length, 0)
})
test('capture transfers a complete PNG back to a private Termux file', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+1sAAAAASUVORK5CYII='
  reply = () => success(png + '\n')
  const shot = await call('screenshot', { filename: '示例.png' })
  assert.equal(shot.ok, true, shot.error)
  assert.equal(shot.path, join(home, 'dsh-shots/示例.png'))
  assert.equal(shot.width, 1)
  assert.equal(shot.height, 1)
  assert.equal((await stat(shot.path)).mode & 0o777, 0o600)
  assert.equal((await readFile(shot.path)).toString('base64'), png)
  assert.match(requests[0].command, /screencap -p.*base64/)
  assert.doesNotMatch(requests[0].command, /local\/tmp/)
  assert.equal((await call('screenshot', { filename: '示例.png' })).ok, false)
  reply = () => success(png.slice(0, -20))
  assert.equal((await call('screenshot')).ok, false)
})
test('dedicated tools reject unsafe paths and malformed package names before dispatch', async () => {
  for (const [name, filename] of [['screenshot', '../x.png'], ['mic_record', '../x.m4a'], ['camera_photo', '../x.jpg']]) {
    assert.equal((await call(name, { filename })).ok, false)
  }
  assert.equal((await call('open_app', { package: 'com.example; echo hello' })).ok, false)
  assert.equal(requests.length, 0)
})
test('UI dump requires hierarchy XML, cleans up the temp file and supports paging', async () => {
  const xml = '<hierarchy rotation="0"><node text="你好" /></hierarchy>'
  reply = () => success(xml)
  const page = await call('ui_dump', { offset: 10, maxChars: 8 })
  assert.equal(page.xml, xml.slice(10, 18))
  assert.equal(page.nextOffset, 18)
  assert.match(requests[0].command, /trap .*rm -f/)
  reply = () => success('ERROR: null root node')
  assert.equal((await call('ui_dump')).ok, false)
})
test('empty dumpsys and failed activity launch no longer masquerade as success', async () => {
  assert.equal((await call('current_app')).ok, false)
  reply = () => success('Error: Activity not started, unable to resolve Intent')
  assert.equal((await call('open_app', { package: 'com.example' })).ok, false)
  reply = () => success('Status: ok\nActivity: com.android.settings/.Settings')
  assert.equal((await call('open_app', { package: 'com.android.settings' })).ok, true)
  assert.match(requests.at(-1).command, /am start -W/)
})
test('text is shell-quoted once and key names may use the KEYCODE_ prefix', async () => {
  assert.equal((await call('text', { text: "It's me" })).ok, true)
  assert.equal(requests[0].command, "input text 'It'\\''s me'")
  await call('keyevent', { key: 'KEYCODE_BACK' })
  assert.match(requests[1].command, /^input keyevent (4|KEYCODE_BACK)$/)
  await call('text', { text: '100%s' })
  assert.doesNotMatch(requests[2].command, /%s/)
})
test('Unicode input uses Termux clipboard and never pastes after a clipboard failure', async () => {
  const setter = join(home, 'termux-clipboard-set')
  await writeFile(setter, '#!/bin/sh\ncat > "$HOME/clip"\n', { mode: 0o700 })
  const text = "中文 '🐳'\n文字"
  const result = await call('text', { text })
  assert.equal(result.ok, true, result.error)
  assert.equal(await readFile(join(home, 'clip'), 'utf8'), text)
  assert.equal(requests[0].command, 'input keyevent KEYCODE_PASTE')
  const exact = await call('text', { text: 'Key=value_1', paste: true })
  assert.equal(exact.method, 'paste')
  assert.equal(await readFile(join(home, 'clip'), 'utf8'), 'Key=value_1')
  assert.equal(requests[1].command, 'input keyevent KEYCODE_PASTE')
  await writeFile(setter, '#!/bin/sh\necho "Error: permission denied"\n')
  assert.equal((await call('text', { text })).ok, false)
  assert.equal(requests.length, 2)
})
test('system settings deny access, package filters are literal and install avoids blanket grants', async () => {
  reply = () => success('null\nMODE=null')
  assert.equal((await call('brightness')).ok, false)
  reply = () => success('package:com.example\npackage:comXexample')
  assert.equal((await call('list_packages', { filter: 'com.example' })).count, 1)
  reply = () => success('Failure [INSTALL_FAILED_USER_RESTRICTED]')
  assert.equal((await call('install_apk', { path: '/data/local/tmp/app.apk' })).ok, false)
  assert.doesNotMatch(requests.at(-1).command, / -g\b/)
})
test('settings and battery can still be read without Termux:API, without probing the public internet', async () => {
  reply = command => {
    if (command.includes('dumpsys battery')) return success('  level: 48\n  scale: 100\n  temperature: 345\n  status: 2\n')
    if (command.includes('screen_brightness')) return success('135\nMODE=1\n')
    return success()
  }
  const result = await call('status')
  assert.equal(result.ok, true)
  assert.equal(result.battery.percentage, 48)
  assert.equal(result.battery.temperature, 34.5)
  assert.equal(result.brightness.value, 135)
  assert.equal(result.partial, true)
  assert(!requests.some(({command}) => /\bping\b/.test(command)))
  reply = () => ({ ok: false, exitCode: 1, stdout: '', stderr: 'Shizuku unavailable' })
  assert.equal((await call('status')).ok, false)
})
test('failed screen-off is reported and uses the sleep key instead of toggling power', async () => {
  reply = () => ({ ok: false, exitCode: 1, stdout: '', stderr: 'no permission' })
  const result = await call('screen_off')
  assert.equal(result.ok, false)
  assert.equal(requests[0].command, 'input keyevent KEYCODE_SLEEP')
})
test('Termux:API failures reported in JSON count as failures even with a zero exit code', async () => {
  const err = '#!/bin/sh\necho \'{"error":"permission denied"}\'\n'
  await writeFile(join(home, 'termux-volume'), err, { mode: 0o700 })
  await writeFile(join(home, 'termux-camera-photo'), err, { mode: 0o700 })
  assert.equal((await call('volume')).ok, false)
  assert.equal((await call('camera_photo')).ok, false)
})
test('Xiaomi INJECT_EVENTS denials remain visible even when input exits zero', async () => {
  reply = () => ({ ...success(), stderr: 'java.lang.SecurityException: INJECT_EVENTS permission required' })
  const tap = await call('tap', { x: 100, y: 200 })
  assert.equal(tap.ok, false)
  assert.match(tap.error, /INJECT_EVENTS/)
  assert.match(tap.error, /安全设置/)
})
test('rejects unsupported command bodies before starting a connection', async () => {
  const tooLong = await call('shell', { root: true, command: '汉'.repeat(22000) })
  assert.equal(tooLong.ok, false)
  assert.match(tooLong.stderr, /64 KiB/)
  assert.equal((await call('shell', { root: true, command: 'id\0' })).ok, false)
  assert.equal(requests.length, 0)
})

test('compact UI retains states and bounds, masks password fields and paginates after compaction', async () => {
  reply = () => success(`<hierarchy><node bounds="[2,3][45,67]" clickable="true">
    <node text="A &amp; B" selected="true" checkable="true" checked="false" />
    <node class="android.widget.EditText" focused="true" text="" />
    <node text="private" password="true" content-desc="secret" />
    <node text="" /></node></hierarchy>`)
  const { rows, xml } = await call('ui_dump', { compact: true })
  assert.equal(xml, undefined)
  assert.equal(rows, '[2,3][45,67] clickable\nselected checked=false "A & B"\nfocused input\n"[password]"')
  const page = await call('ui_dump', { compact: true, offset: 4, maxChars: 12 })
  assert.equal(page.rows, rows.slice(4, 16))
  assert.equal(page.nextOffset, 16)
})

test('open_app resolves the launcher inside the requested package and reuses its task', async () => {
  for (const component of ['com.example/.Launcher', 'other.app/.Launcher', 'com.example/.Main; id']) {
    reply = command => command.startsWith('cmd package')
      ? success('priority=0\n' + component + '\n') : success('Status: ok')
    assert.ok((await call('open_app', { package: 'com.example' })).ok)
    const start = requests.at(-1).command
    assert.match(start, /-f 0x10200000/)
    if (component === 'com.example/.Launcher') assert.match(start, /-n 'com.example\/.Launcher'/)
    else assert.match(start, /-p 'com.example'$/)
  }
})

test('an empty WebView tree is observed again without replaying the input', async () => {
  reply = () => success('<hierarchy><node class="android.webkit.WebView" text="' +
    (requests.length > 1 ? 'Ready' : '') + '" /></hierarchy>')
  const result = await call('ui_dump', {compact:true})
  assert.match(result.rows, /Ready/)
  assert.equal(requests.length, 2)
  assert.ok(requests.every(r => r.command.includes('uiautomator dump')))
})
