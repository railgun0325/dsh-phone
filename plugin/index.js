/**
 * DSH Android tools. Screen, package and system operations use the phone's
 * Shizuku bridge or su. Termux:API calls stay under the Termux app UID.
 * @module dsh-android-control
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir, uptime } from 'node:os'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'android-control'
export const inject = ['tools', 'workingDirectory']

const execFileP = promisify(execFile)
const MEDIA_DIR = join(homedir(), 'dsh-shots')
const BRIDGE_TOKEN = process.env.DSH_PHONE_BRIDGE_FILE ?? join(homedir(), '.dsh-bridge-token')
const BRIDGE_URL = process.env.DSH_PHONE_BRIDGE_PORT === '36528'
  ? 'http://127.0.0.1:36528/exec' : 'http://127.0.0.1:36527/exec'
const renderJson = (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }]
const failed = (backend, stderr) => ({ ok: false, code: -1, stdout: '', stderr, backend })

// This is an operator pause for this plugin, not a sandbox for other code
// sharing Termux's UID. The superuser manager remains the authority for su.
async function rootEnabled() {
  try {
    const { pid, since } = JSON.parse(await readFile(join(homedir(), '.dsh-phone/root-window'), 'utf8'))
    const elapsed = uptime() - since
    return pid === process.pid && Number.isFinite(since) && elapsed >= 0 && elapsed < 1800
  } catch { return false }
}

async function runViaBridge(command, token, timeoutMs, signal) {
  const fail = message => failed('shizuku', message)
  if (!token) return fail('缺少桥接令牌，请在 DSH Phone 重新部署 Shizuku 版。')
  if (!command.trim() || command.includes('\0')) return fail('命令不能为空或包含 NUL。')
  if (Buffer.byteLength(command) > 64 * 1024) return fail('Shizuku 命令超过 64 KiB，请分步执行。')
  // The legacy Java bridge trims command headers. Only use that transport for
  // short printable ASCII that survives HTTP header normalization unchanged.
  const headerSafe = command.length <= 2048 && /^[ -~]+$/.test(command) && command.trim() === command
  const deadline = AbortSignal.timeout(timeoutMs + 3000)
  try {
    const res = await fetch(BRIDGE_URL, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'x-dsh-token': token,
        'x-dsh-timeout-ms': String(timeoutMs),
        // A frozen service can accept an old queued tap after the UI changes.
        // Bound the wait to start, independently of how long the command runs.
        'x-dsh-start-by-ms': String(Date.now() + Math.min(5000, timeoutMs)),
        ...(headerSafe ? { 'x-dsh-cmd': command } : { 'content-type': 'text/plain; charset=utf-8' }),
      },
      body: headerSafe ? undefined : command,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    })
    if (res.status === 401) {
      await res.body?.cancel()
      return fail('Shizuku HTTP 401，桥接令牌不匹配，请在 DSH Phone 重新部署。')
    }
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      const detail = data?.stderr || data?.error || ''
      return fail('Shizuku HTTP ' + res.status + ' ' + detail +
        (!headerSafe && res.status === 400 ? ' 请更新 DSH Phone 至支持 UTF-8 命令的版本。' : ''))
    }
    if (!Number.isInteger(data?.exitCode) || typeof data.stdout !== 'string' || typeof data.stderr !== 'string') {
      return fail('Shizuku 桥的 JSON 响应无效，请检查 DSH Phone 服务。')
    }
    const ok = data.exitCode === 0 && data.ok !== false
    return {
      ok, code: data.exitCode, stdout: data.stdout, backend: 'shizuku',
      stderr: data.stderr || (ok ? '' : 'Shizuku 命令失败，退出码 ' + data.exitCode),
    }
  } catch (err) {
    if (signal?.aborted) return fail('操作已取消。')
    if (deadline.aborted) return fail('等待 Shizuku 超时，操作结果未知。请切回 DSH Phone，检查 Termux 与 DSH Phone 的后台限制，核对当前页面后再操作。')
    return fail('无法连接 Shizuku 桥，请打开 DSH Phone 并确认 Shizuku 正在运行且已授权。' +
      (err.cause?.code ? ' (' + err.cause.code + ')' : ''))
  }
}

/** root=true is the historical "system shell" flag. In the Shizuku
 * edition, a missing/rotated token must never silently trigger a su prompt.
 */
async function run(cmd, { root = true, timeout = 120000, signal, cwd } = {}) {
  let file = 'sh'
  let backend = 'termux'
  if (root) {
    const setting = process.env.DSH_ANDROID_BACKEND
    if (setting !== 'root') {
      // Read for each command. Re-deploying may rotate this token without
      // restarting the web server or the plugin.
      let token
      try {
        token = (await readFile(BRIDGE_TOKEN, 'utf8')).trim()
      } catch (err) {
        if (err.code !== 'ENOENT') return failed('shizuku', '无法读取桥接令牌')
      }
      return runViaBridge(cmd, token, timeout, signal)
    }
    backend = 'root'
    if (!await rootEnabled()) return failed(backend, 'Root 工具已关闭或到期。请由本人在「手机管理」中限时开启，不要换用其他命令重试。')
    file = 'su'
    cmd = rootCommand(cmd)
  }
  try {
    // Do not pass the host's model credential to project scripts by default.
    const env = { ...process.env }
    delete env.DEEPSEEK_API_KEY
    delete env.DSH_PHONE_BRIDGE_FILE
    delete env.DSH_PHONE_BRIDGE_PORT
    const { stdout, stderr } = await execFileP(file, ['-c', cmd], { cwd, env, timeout, signal, maxBuffer: 16 * 1024 * 1024 })
    return { ok: true, code: 0, stdout, stderr, backend }
  } catch (err) {
    const code = typeof err.code === 'number' ? err.code : -1
    const reason = signal?.aborted ? '操作已取消' : err.killed ? '命令超时' : err.code ?? '命令失败'
    return { ok: false, code, stdout: String(err.stdout ?? ''), stderr: String(err.stderr || reason), backend }
  }
}

function shq(value) {
  return "'" + String(value).split("'").join("'\\''") + "'"
}

// Node supplies socket pairs to child processes. Android's cmd can fail
// when it passes those descriptors to Binder (am, wm, pm, settings).
// Give the command plain pipes and /dev/null stdin. FD 3 carries stdout
// around the stderr relay. pipefail preserves the command's exit status.
// Never retry a command on this error: it may already have taken effect.
export function rootCommand(command) {
  return 'set -o pipefail || exit 1; { /system/bin/sh -c ' + shq(command) +
    ' </dev/null 2>&1 1>&3 3>&- | /system/bin/cat >&2; } 3>&1 | /system/bin/cat'
}

async function runInput(command, options) {
  const result = await run(command, options)
  const detail = result.stderr + '\n' + result.stdout
  if (/INJECT_EVENTS|Injecting input events/i.test(detail)) {
    return failed(result.backend, '系统拒绝模拟输入（INJECT_EVENTS）。小米手机请检查开发者选项中的“USB 调试（安全设置）”，仅在信任调试端时启用。')
  }
  if (/SecurityException|Permission Denial|^Error:/im.test(detail)) {
    return failed(result.backend, detail.trim().slice(0, 1000))
  }
  return result
}

function mediaPath(name, extension) {
  if (!name || /[\/\\\x00-\x1f]/.test(name) || !extension.test(name)) return undefined
  return join(MEDIA_DIR, name)
}

/** Only transfer through stdout. A Shizuku-created /data/local/tmp file
 * can be unreadable by Termux even after chmod on SELinux devices.
 */
async function captureScreen(path, signal) {
  const capture = 'screencap -p | base64'
  let res = await run(capture, { timeout: 25000, signal })
  if (/CANNOT LINK EXECUTABLE|libunwindstack|Xzs_/.test(res.stderr) && !signal?.aborted) {
    // Keep the workaround for Xiaomi ROMs with a conflicting liblzma.
    res = await run('env LD_PRELOAD=/system/lib64/liblzma.so:/system/lib64/libz.so ' + capture, { timeout: 25000, signal })
  }
  if (!res.ok) return { ok: false, error: res.stderr.trim() || 'screencap failed' }
  const png = Buffer.from(res.stdout, 'base64')
  if (png.length < 45 || png.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452'
      || png.subarray(-12).toString('hex') !== '0000000049454e44ae426082') {
    return { ok: false, error: res.stderr.trim() || '未收到完整 PNG，请检查截图权限或桥接输出上限。' }
  }
  try {
    await mkdir(MEDIA_DIR, { recursive: true, mode: 0o700 })
    await writeFile(path, png, { mode: 0o600, flag: 'wx', signal })
    return { ok: true, path, width: png.readUInt32BE(16), height: png.readUInt32BE(20), bytes: png.length }
  } catch (err) {
    return { ok: false, error: err.code === 'EEXIST' ? '截图文件已存在，请更换文件名。' : err.message }
  }
}

/** AOSP input text uses KeyCharacterMap and rewrites every literal "%s"
 * to a space. Split that pair and let the shell keep quoted spaces intact.
 * For non-ASCII, write UTF-8 via stdin and ask the focused app to paste.
 */
async function typeText(text, signal, forcePaste) {
  if (!text || text.includes('\0')) return { ok: false, error: '请输入非空文本，不能包含 NUL。' }
  const paste = forcePaste === true || /[^ -~]/.test(text)
  if (paste) {
    const clip = await setClipboard(text, signal)
    if (!clip.ok) return clip
  }
  const cmd = paste ? 'input keyevent KEYCODE_PASTE'
    : text.split(/(?<=%)(?=s)/).map(part => 'input text ' + shq(part)).join(' && ')
  const res = await runInput(cmd, { timeout: 10000, signal })
  if (!res.ok) return { ok: false, error: res.stderr.trim() }
  return paste
    ? { ok: true, method: 'paste', note: '已覆盖剪贴板并发送粘贴键，请使用 android_ui_dump 确认目标输入框内容。' }
    : { ok: true, method: 'input', note: '已发送按键。输入法可能改写文字，请回读输入框确认，不匹配时不要提交。' }
}

async function setClipboard(text, signal) {
  const res = await termux('printf %s ' + shq(text) + ' | termux-clipboard-set', 15000, signal)
  const detail = (res.stderr + ' ' + res.stdout).trim()
  if (!res.ok || /error|exception|denied|not installed|failed/i.test(detail)) {
    return { ok: false, error: detail.slice(-500) || '请检查 Termux:API 的剪贴板权限。' }
  }
  return { ok: true }
}

const KEYCODE_NAMES = {
  home: 3, back: 4, menu: 82, recents: 187, app_switch: 187, power: 26,
  wakeup: 224, sleep: 223, vol_up: 24, vol_down: 25, enter: 66, backspace: 67,
  tab: 61, esc: 111, delete: 112, search: 84, camera: 27, call: 5, endcall: 6,
  media_play: 126, media_pause: 127, media_next: 87, media_prev: 88,
}

/** Map a named or numeric key to an input keyevent argument. */
function keyeventArg(key) {
  if (typeof key === 'number') return String(key)
  const k = String(key).trim().toLowerCase().replace(/^keycode_/, '')
  if (/^\d+$/.test(k)) return k
  const mapped = Object.hasOwn(KEYCODE_NAMES, k) ? KEYCODE_NAMES[k] : undefined
  if (mapped !== undefined) return String(mapped)
  const camel = k.toUpperCase().replace(/[^A-Z0-9]/g, '_')
  return 'KEYCODE_' + camel
}

/** Resolve the device's physical size as [w, h] for gesture math. */
async function screenSize(signal) {
  const res = await run('wm size', { timeout: 10000, signal })
  const m = [...res.stdout.matchAll(/(\d+)x(\d+)/g)].at(-1)
  if (m) return [Number(m[1]), Number(m[2])]
  return { error: res.stderr.trim() || '无法读取屏幕尺寸' }
}

// ---- plugin v2: termux-api hardware helpers ------------------------------

/** Run one command as the plain Termux uid — termux-api tools must not go through su. */
async function termux(cmd, timeout, signal) {
  const result = await run(cmd, { root: false, timeout, signal })
  // Some Termux:API releases return an error object or message on stdout
  // and still exit 0. Never apply this interpretation to android_shell.
  const error = tryJson(result.stdout)?.error
  if (result.ok && (error || /^(error:|permission denied|securityexception)/im.test(result.stdout))) {
    return failed('termux', String(error || result.stdout).trim().slice(-1000))
  }
  return result
}

async function readBrightness(signal) {
  const res = await run('/system/bin/settings get system screen_brightness; echo MODE=$(/system/bin/settings get system screen_brightness_mode)', { timeout: 10000, signal })
  const value = res.stdout.match(/^(\d+)\s*$/m)
  const mode = res.stdout.match(/^MODE=(\d+)/m)
  return res.ok && value
    ? { value: Number(value[1]), mode: mode ? Number(mode[1]) : null }
    : { error: (res.stderr || res.stdout || '无法读取亮度').trim().slice(-500) }
}

/** System battery data remains available on phones without Termux:API. */
function readBattery(text) {
  const fields = Object.fromEntries([...text.matchAll(/^\s*(level|scale|temperature|status):\s*(\d+)/gm)]
    .map(([, key, value]) => [key, Number(value)]))
  if (fields.level === undefined) return undefined
  return {
    percentage: Math.round(fields.level * 100 / (fields.scale || 100)),
    temperature: fields.temperature === undefined ? undefined : fields.temperature / 10,
    status: ['UNKNOWN', 'UNKNOWN', 'CHARGING', 'DISCHARGING', 'NOT_CHARGING', 'FULL'][fields.status],
    source: 'dumpsys',
  }
}

/** Clamp an integer argument to [min,max]; fall back to dflt when absent/not finite. */
// uiautomator emits escaped double-quoted attributes. Keep the bounds of
// clickable parents as well as the labels of their non-clickable children.
function compactHierarchy(xml) {
  const entities = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' }
  const rows = []
  for (const [node] of xml.matchAll(/<node\b[^>]*>/g)) {
    const a = Object.fromEntries(Array.from(node.matchAll(/([\w-]+)="([^"]*)"/g), m => [m[1], m[2]]))
    const hidden = a.password === 'true'
    const editable = a.class?.endsWith('EditText')
    if (!hidden && !editable && !a.text && !a['content-desc'] && a.clickable !== 'true' && a.scrollable !== 'true'
        && a.selected !== 'true' && a.checkable !== 'true') continue
    const label = hidden ? '[password]' : [...new Set([a.text, a['content-desc']].filter(Boolean))]
      .join(' / ').replace(/&(amp|lt|gt|apos|quot);/g, (_, key) => entities[key])
    const flags = ['clickable', 'selected', 'focused', 'scrollable'].filter(key => a[key] === 'true')
    if (editable) flags.push('input')
    if (a.checkable === 'true') flags.push('checked=' + a.checked)
    if (a.enabled === 'false') flags.push('disabled')
    rows.push([a.bounds, ...flags, label && JSON.stringify(label)].filter(Boolean).join(' '))
  }
  return rows.join('\n')
}

function clampInt(value, min, max, dflt) {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : dflt
  return Math.min(Math.max(n, min), max)
}

/** Best-effort JSON parse of a stdout blob. */
function tryJson(text) {
  try { return JSON.parse(String(text).trim()) } catch { return undefined }
}

/** Keep the tail of a possibly long stdout blob (JSONL from termux-sensor). */
function tailText(text, maxChars) {
  const s = String(text)
  return s.length > maxChars ? '(truncated — last ' + maxChars + ' chars)\n' + s.slice(-maxChars) : s
}

/** Recursively strip undefined properties so every tool return is lossless JSON.
 *  DSH 0.1.0-rc.6 rejects tool output containing undefined values with
 *  "value is not lossless JSON". */
function cleanJson(value) {
  if (Array.isArray(value)) return value.map(cleanJson)
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value)) {
      const v = value[key]
      if (v === undefined) continue
      out[key] = cleanJson(v)
    }
    return out
  }
  return value
}

export function apply(ctx) {
  /** Register a tool, wrapping execute so its return value is always lossless JSON. */
  function register(tool) {
    ctx.tools.register({
      ...tool,
      execute: async (args, exec) => cleanJson(await tool.execute(args, exec)),
    })
  }
  register(defineTool({
    name: 'android_shell',
    description:
      'Run one shell command on the Android device. On rooted devices this goes through Magisk su; '
      + 'on unrooted devices it goes through the DSH Phone Shizuku bridge (adb-shell level). '
      + 'This is the general escape hatch for anything the dedicated android_* tools do not cover: '
      + 'file ops, settings, pm/am/dumpsys calls, appops, service control, etc. '
      + 'Returns exit code, stdout and stderr. Explicit root=true is required for the system channel. '
      + 'For Node, Git and project commands use root=false, which starts in the session workspace as the Termux app UID without an additional sandbox.',
    parameters: {
      command: { type: 'string', required: true, description: 'The shell command to execute.' },
      root: { type: 'boolean', description: 'Default false (Termux). Set true only for an authorized system command (Shizuku or su).' },
      timeoutMs: { type: 'integer', description: 'Timeout in milliseconds (default 120000, max 300000).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args, exec) {
      const timeout = clampInt(args.timeoutMs, 1000, 300000, 120000)
      // Resolve the current session directory without changing the process-wide
      // cwd or passing a user workspace to su. Older SDK calls may lack an agent.
      const root = args.root === true
      const cwd = !root && exec.agent
        ? await ctx.workingDirectory.ensure(exec.agent, exec.signal) : undefined
      const res = await run(args.command, { root, timeout, signal: exec.signal, cwd })
      return { ok: res.ok, backend: res.backend, code: res.code, stdout: res.stdout.slice(-20000), stderr: res.stderr.slice(-4000), truncated: res.stdout.length > 20000 || res.stderr.length > 4000 }
    },
  }))

  register(defineTool({
    name: 'android_screenshot',
    description:
      'Capture the current screen to a PNG under the DSH home directory (dsh-shots/). '
      + 'Returns the absolute path, which the file read tool can then read as an image. '
      + 'Pass an optional filename; default is screen-<timestamp>.png.',
    parameters: {
      filename: { type: 'string', description: 'Output PNG name (default screen-<timestamp>.png).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 60000,
    async execute(args, exec) {
      const name = args.filename ?? 'screen-' + Date.now() + '.png'
      const path = mediaPath(name, /\.png$/i)
      if (!path) return { ok: false, error: '请输入 PNG 文件名，不含路径。' }
      return captureScreen(path, exec.signal)
    },
  }))

  register(defineTool({
    name: 'android_tap',
    description:
      'Tap the screen at absolute pixel coordinates (x, y). Coordinates match the physical '
      + 'resolution returned by android_shell wm size. Use android_screenshot or android_ui_dump '
      + 'to locate targets first.',
    parameters: {
      x: { type: 'integer', required: true, description: 'X pixel coordinate.' },
      y: { type: 'integer', required: true, description: 'Y pixel coordinate.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 15000,
    async execute(args, exec) {
      const res = await runInput('input tap ' + args.x + ' ' + args.y, { timeout: 10000, signal: exec.signal })
      return { ok: res.ok, x: args.x, y: args.y, error: res.ok ? undefined : res.stderr.trim() }
    },
  }))

  register(defineTool({
    name: 'android_swipe',
    description:
      'Swipe from (x1,y1) to (x2,y2) with an optional duration in ms (default 300). '
      + 'Slow swipes (600-1000ms) scroll; fast ones (100-200ms) fling.',
    parameters: {
      x1: { type: 'integer', required: true, description: 'Start X pixel coordinate.' },
      y1: { type: 'integer', required: true, description: 'Start Y pixel coordinate.' },
      x2: { type: 'integer', required: true, description: 'End X pixel coordinate.' },
      y2: { type: 'integer', required: true, description: 'End Y pixel coordinate.' },
      durationMs: { type: 'integer', description: 'Swipe duration in milliseconds (default 300).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 15000,
    async execute(args, exec) {
      const dur = clampInt(args.durationMs, 1, 8000, 300)
      const res = await runInput('input swipe ' + args.x1 + ' ' + args.y1 + ' ' + args.x2 + ' ' + args.y2 + ' ' + dur, { timeout: 10000, signal: exec.signal })
      return { ok: res.ok, error: res.ok ? undefined : res.stderr.trim() }
    },
  }))

  register(defineTool({
    name: 'android_text',
    description:
      'Type text into the currently focused field via Android input injection. '
      + 'Non-ASCII and multiline text overwrite the clipboard via Termux:API and send PASTE. Verify the focused field via android_ui_dump.',
    parameters: {
      text: { type: 'string', required: true, description: 'Text to type.' },
      paste: { type: 'boolean', description: 'Force clipboard paste even for ASCII, for example if a Pinyin IME converts English. Overwrites clipboard. Verify field before submitting.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 35000,
    async execute(args, exec) {
      return typeText(args.text, exec.signal, args.paste)
    },
  }))

  register(defineTool({
    name: 'android_keyevent',
    description:
      'Send a key event: named keys (home, back, recents, power, wakeup, enter, backspace, tab, '
      + 'vol_up, vol_down, media_play, ...) or a numeric Android keycode. Useful for navigating '
      + 'outside any app (back to launcher, lock/wake screen).',
    parameters: {
      key: { type: 'string', required: true, description: 'Key name or numeric keycode.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 15000,
    async execute(args, exec) {
      const res = await runInput('input keyevent ' + keyeventArg(args.key), { timeout: 10000, signal: exec.signal })
      return { ok: res.ok, key: args.key, error: res.ok ? undefined : res.stderr.trim() }
    },
  }))

  register(defineTool({
    name: 'android_open_app',
    description:
      'Launch an app by its Android package name (e.g. com.android.settings, com.tencent.mm). '
      + 'Use android_list_packages or android_current_app to discover package names.',
    parameters: {
      package: { type: 'string', required: true, description: 'Android package name to launch.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(args.package)) {
        return { ok: false, error: '请填写完整的安卓应用包名。' }
      }
      // On HyperOS, am start -p can reject a valid launcher. Resolve the
      // exported launcher first and bring its existing task back like Home.
      const intent = ' --user current -a android.intent.action.MAIN -c android.intent.category.LAUNCHER'
      const filter = ' -p ' + shq(args.package)
      const resolved = await run('cmd package resolve-activity --brief' + intent + filter,
        { timeout: 5000, signal: exec.signal })
      const component = resolved.stdout.trim().split(/\r?\n/).at(-1)
      const explicit = resolved.ok && component.startsWith(args.package + '/')
        && /^[\w.]+\/[\w.$]+$/.test(component)
      const command = 'am start -W' + intent + ' -f 0x10200000' + (explicit ? ' -n ' + shq(component) : filter)
      const res = await run(command, { timeout: 20000, signal: exec.signal })
      const output = (res.stderr + '\n' + res.stdout).trim()
      const ok = res.ok && /^Status:\s*ok\s*$/im.test(output) && !/^Error[: ]/im.test(output)
      return { ok, package: args.package, error: ok ? undefined : output.slice(-2000) || '未确认应用启动成功。' }
    },
  }))

  register(defineTool({
    name: 'android_current_app',
    description:
      'Report the app currently in the foreground (package and activity), from dumpsys. '
      + 'Use before UI automation to confirm which app is on screen.',
    parameters: {},
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 20000,
    async execute(args, exec) {
      const res = await run(
        'dumpsys activity activities 2>/dev/null | grep -iE \'topResumedActivity|mResumedActivity\' | head -5; dumpsys window 2>/dev/null | grep -iE \'mCurrentFocus|mFocusedApp\' | head -5',
        { timeout: 15000, signal: exec.signal },
      )
      const focus = res.stdout.trim().slice(0, 4000)
      const component = focus.match(/([a-zA-Z][\w.]+)\/([\w.$]+)/)
      return res.ok && component
        ? { ok: true, package: component[1], activity: component[2], focus }
        : { ok: false, focus, error: res.stderr.trim().slice(0, 500) || '未找到前台应用，手机可能处于锁屏或切换界面中。' }
    },
  }))

  register(defineTool({
    name: 'android_ui_dump',
    description:
      'Dump the current screen hierarchy via uiautomator as XML (truncated to maxChars, default 12000). '
      + 'Use it to find element bounds, text and resource-ids before tapping or typing.',
    parameters: {
      compact: { type: 'boolean', description: 'Return compact bounds, state and labels in rows instead of XML. Prefer for screen navigation.' },
      maxChars: { type: 'integer', description: 'Return at most this many characters (default 12000, maximum 60000).' },
      offset: { type: 'integer', description: 'Offset into a fresh dump. Use nextOffset on an unchanged screen to read more.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 90000,
    async execute(args, exec) {
      // Some versions print an error but exit 0. Never let an empty or
      // stale file count as a successful dump.
      const command = 'tmp=$(mktemp /data/local/tmp/dsh-ui.XXXXXXXX) || exit 1; '
        + 'trap \'rm -f "$tmp"\' EXIT; uiautomator dump "$tmp" >&2 && cat "$tmp"'
      const dump = () => run(command, { timeout: 40000, signal: exec.signal })
      let res = await dump()
      let xml = res.stdout.trim()
      // A newly attached WebView can appear as a single unlabeled surface
      // until accessibility connects. Retry observation only, never input.
      if (res.ok && xml.includes('class="android.webkit.WebView"') &&
          !/(?:text|content-desc)="[^"]+"/.test(xml) && !exec.signal?.aborted) {
        res = await dump()
        xml = res.stdout.trim()
      }
      if (!res.ok || !/<hierarchy\b/.test(xml) || !xml.endsWith('</hierarchy>')) {
        return { ok: false, error: res.stderr.trim().slice(-1000) || '未得到完整 UI 层级，请确认屏幕已解锁、动画已停止。' }
      }
      const content = args.compact ? compactHierarchy(xml) : xml
      const offset = clampInt(args.offset, 0, content.length, 0)
      const end = offset + clampInt(args.maxChars, 1, 60000, 12000)
      return {
        ok: true, length: content.length, offset, truncated: end < content.length,
        nextOffset: end < content.length ? end : undefined,
        [args.compact ? 'rows' : 'xml']: content.slice(offset, end),
      }
    },
  }))

  register(defineTool({
    name: 'android_install_apk',
    description:
      'Install (or upgrade) an APK file already on the device by absolute path, via pm install. '
      + 'The APK must first be placed on the device (e.g. downloaded by the agent or pushed by the user).',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path of the APK on the device.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 300000,
    async execute(args, exec) {
      if (!args.path.startsWith('/') || !/\.apk$/i.test(args.path)) return { ok: false, error: '请使用 APK 的绝对路径。' }
      const res = await run('pm install -r ' + shq(args.path), { timeout: 280000, signal: exec.signal })
      const output = (res.stdout + '\n' + res.stderr).trim().slice(-4000)
      return { ok: res.ok && /^Success\s*$/m.test(output), path: args.path, output }
    },
  }))

  register(defineTool({
    name: 'android_list_packages',
    description:
      'List installed Android packages (pm list packages), optionally filtered by a substring. '
      + 'Useful for discovering package names before android_open_app.',
    parameters: {
      filter: { type: 'string', description: 'Substring filter for package names.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      const res = await run('pm list packages --user current', { timeout: 20000, signal: exec.signal })
      const lines = res.stdout.split(/\r?\n/).filter(line => line.startsWith('package:'))
      if (!res.ok || !lines.length) return { ok: false, error: (res.stderr || res.stdout).trim().slice(-1000) || '无法读取应用列表。' }
      const matches = lines.filter(line => !args.filter || line.includes(args.filter))
      return { ok: true, count: matches.length, packages: matches.slice(0, 500), truncated: matches.length > 500 }
    },
  }))

  register(defineTool({
    name: 'android_wake_unlock',
    description:
      'Wake the screen and swipe up to dismiss the lock screen (no PIN). '
      + 'If a PIN/password is required, wait for the owner to unlock the phone.',
    parameters: {},
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      const size = await screenSize(exec.signal)
      if (size.error) return { ok: false, error: size.error }
      const w = size[0]
      const h = size[1]
      const cmd = 'input keyevent KEYCODE_WAKEUP && sleep 0.4 && input swipe ' + Math.round(w / 2) + ' ' + Math.round(h * 0.85) + ' ' + Math.round(w / 2) + ' ' + Math.round(h * 0.25) + ' 200'
      const res = await runInput(cmd, { timeout: 15000, signal: exec.signal })
      return { ok: res.ok, error: res.ok ? undefined : res.stderr.trim() }
    },
  }))

  register(defineTool({
    name: 'android_clipboard',
    description:
      'Read or write the system clipboard through termux-api. '
      + 'action=get returns current clipboard text; action=set stores the given text. '
      + 'Requires the Termux:API app (installed with the deployment).',
    parameters: {
      action: { type: 'string', required: true, enum: ['get', 'set'], description: 'Clipboard action.' },
      text: { type: 'string', description: 'Text to set when action=set.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      if (args.action === 'set') {
        if (args.text === undefined) return { ok: false, error: 'text is required for action=set' }
        return setClipboard(args.text, exec.signal)
      }
      const res = await run('termux-clipboard-get', { root: false, timeout: 15000, signal: exec.signal })
      return res.ok ? { ok: true, text: res.stdout } : { ok: false, error: res.stderr.trim() || 'clipboard get failed' }
    },
  }))

  // ---- plugin v2: phone hardware toolset (termux-api unified channel) ----

  register(defineTool({
    name: 'android_status',
    description:
      'Read local battery, brightness, volume, screen, default routes and cellular type. Missing sources are reported individually. No external network probe.',
    parameters: {},
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 25000,
    async execute(args, exec) {
      const diagnostic = 'dumpsys battery; '
        + "dumpsys power | grep -m1 -o 'mWakefulness=[A-Za-z]*'; "
        + "dumpsys window | grep -m1 -o 'mDreamingLockscreen=[a-z]*'; "
        + "ip route show table all | grep '^default ' | head -3; echo CELL=$(getprop gsm.network.type)"
      const [batteryRes, volumeRes, brightness, system] = await Promise.all([
        termux('termux-battery-status', 8000, exec.signal),
        termux('termux-volume', 8000, exec.signal),
        readBrightness(exec.signal),
        run(diagnostic, { timeout: 15000, signal: exec.signal }),
      ])
      const text = system.ok ? system.stdout : ''
      const info = batteryRes.ok ? tryJson(batteryRes.stdout) : undefined
      const battery = Number.isFinite(info?.percentage) ? info : readBattery(text)
      const volume = volumeRes.ok ? tryJson(volumeRes.stdout) : undefined
      const wakefulness = text.match(/mWakefulness=(\w+)/)?.[1]
      const dreamingLockscreen = text.match(/mDreamingLockscreen=(\w+)/)?.[1]
      const routes = text.match(/^default .+$/gm) ?? []
      const cellular = text.match(/^CELL=(.*)$/m)?.[1]
      const available = [battery, volume, brightness.value, wakefulness, cellular || routes[0]]
      const error = system.stderr.trim().slice(-500) || '系统未提供该信息。'
      return {
        ok: available.some(value => value != null),
        partial: available.some(value => value == null),
        battery: battery ?? { error: batteryRes.stderr.trim() || error },
        brightness,
        volume: volume ?? { error: volumeRes.stderr.trim() || '请检查 Termux:API。' },
        screen: { wakefulness, dreamingLockscreen, error: wakefulness ? undefined : error },
        network: { routes, cellular, internet: 'unknown', error: routes.length || cellular ? undefined : error },
      }
    },
  }))

  register(defineTool({
    name: 'android_sensor_list',
    description:
      'List all sensors available on this phone via termux-sensor -l (Termux:API, Termux uid). '
      + 'Returns the JSON sensor-name array from Termux:API; names are accepted by android_sensor_read (partial names work too). '
      + 'No dangerous permission required.',
    parameters: {},
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 20000,
    async execute(args, exec) {
      const res = await termux('termux-sensor -l', 15000, exec.signal)
      const parsed = tryJson(res.stdout)
      if (res.ok && Array.isArray(parsed?.sensors)) {
        return { ok: true, count: parsed.sensors.length, sensors: parsed.sensors }
      }
      const lines = res.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      return res.ok && lines.length
        ? { ok: true, count: lines.length, sensors: lines.slice(0, 200) }
        : { ok: false, error: (res.stderr || res.stdout || 'termux-sensor -l failed').trim().slice(-1000) }
    },
  }))

  register(defineTool({
    name: 'android_sensor_read',
    description:
      'Sample one sensor for a short window through Termux:API (Termux uid). Default window 2 seconds, hard cap 10 seconds; '
      + 'optionally set the sample count (default 1, max 20; the inter-sample delay is split from the window). '
      + 'Returns the JSON sample sequence tail-truncated to the last 8000 characters. The screen does not need to be on.',
    parameters: {
      sensor: { type: 'string', required: true, description: 'Exact sensor name from android_sensor_list.' },
      seconds: { type: 'integer', description: 'Sampling window in seconds (default 2, max 10).' },
      count: { type: 'integer', description: 'Number of samples (default 1, max 20).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      const sec = clampInt(args.seconds, 1, 10, 2)
      const count = clampInt(args.count, 1, 20, 1)
      const delay = Math.max(100, Math.floor((sec * 1000) / count))
      const cmd = 'termux-sensor -s ' + shq(args.sensor) + ' -n ' + count + ' -d ' + delay
      const res = await termux(cmd, sec * 1000 + 15000, exec.signal)
      return res.ok
        ? { ok: true, sensor: args.sensor, seconds: sec, count, delayMs: delay, data: tailText(res.stdout, 8000) }
        : { ok: false, sensor: args.sensor, error: (res.stderr || res.stdout).trim().slice(-1500) || 'termux-sensor failed' }
    },
  }))

  register(defineTool({
    name: 'android_camera_photo',
    description:
      'Take one photo with the rear camera via termux-camera-photo -c 0 and save it to ~/dsh-shots/photo-<timestamp>.jpg '
      + '(Termux:API, Termux uid). Returns the absolute path — read it back with the file/image tool to view it. '
      + 'Requirements and limits: com.termux.api needs the CAMERA permission; the screen must be on and unlocked (the camera activity '
      + 'may need foreground); some devices only expose the low-resolution Legacy Camera API. The current DeepSeek text model cannot see '
      + 'images — photos are for the user or a vision-capable model. Retries once on failure.',
    parameters: {
      filename: { type: 'string', description: 'Output JPG name (default photo-<timestamp>.jpg).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 90000,
    async execute(args, exec) {
      const name = args.filename ?? 'photo-' + Date.now() + '.jpg'
      const path = mediaPath(name, /\.jpe?g$/i)
      if (!path) return { ok: false, error: '请输入 JPG 文件名，不含路径。' }
      const mkdir = 'mkdir -p ' + shq(MEDIA_DIR)
      let res = await termux(mkdir + ' && termux-camera-photo -c 0 ' + shq(path), 30000, exec.signal)
      if (!res.ok) {
        res = await termux(mkdir + ' && termux-camera-photo -c 0 ' + shq(path), 30000, exec.signal)
      }
      return res.ok
        ? { ok: true, path }
        : { ok: false, error: (res.stderr + '\n' + res.stdout).trim().slice(-1500) || 'camera photo failed' }
    },
  }))

  register(defineTool({
    name: 'android_mic_record',
    description:
      'Record microphone audio to ~/dsh-shots/rec-<timestamp>.m4a via termux-microphone-record (Termux:API, Termux uid). '
      + 'Default 5 seconds, hard cap 60 seconds. Returns the absolute path for user playback or archival. '
      + 'Limits: com.termux.api needs RECORD_AUDIO; screen-off / background recording may produce silence on some ROMs; '
      + 'the text model cannot listen to audio — no transcription is performed.',
    parameters: {
      seconds: { type: 'integer', description: 'Recording length in seconds (default 5, max 60).' },
      filename: { type: 'string', description: 'Output file name (default rec-<timestamp>.m4a).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 90000,
    async execute(args, exec) {
      const sec = clampInt(args.seconds, 1, 60, 5)
      const name = args.filename ?? 'rec-' + Date.now() + '.m4a'
      const path = mediaPath(name, /\.m4a$/i)
      if (!path) return { ok: false, error: '请输入 M4A 文件名，不含路径。' }
      const base = 'mkdir -p ' + shq(MEDIA_DIR) + ' && termux-microphone-record -f ' + shq(path) + ' -l ' + sec
      let cmd = 'mkdir -p ' + shq(MEDIA_DIR) + ' && termux-microphone-record -e aac -f ' + shq(path) + ' -l ' + sec
      let res = await termux(cmd, sec * 1000 + 20000, exec.signal)
      if (!res.ok) {
        // Very old Termux:API builds may not know the AAC encoder flag; fall back to the default encoder.
        res = await termux(base, sec * 1000 + 20000, exec.signal)
      }
      return res.ok
        ? { ok: true, path, seconds: sec }
        : { ok: false, error: (res.stderr + '\n' + res.stdout).trim().slice(-1500) || 'microphone record failed' }
    },
  }))

  register(defineTool({
    name: 'android_speak',
    description:
      'Speak text aloud through the system TTS engine via termux-tts-speak (Termux:API, Termux uid). '
      + 'Chinese works when a Chinese TTS engine is selected in Android settings. Useful to notify a person near the phone. '
      + 'No dangerous permission required.',
    parameters: {
      text: { type: 'string', required: true, description: 'Text to speak.' },
      language: { type: 'string', description: 'Optional TTS language tag (e.g. zh-CN, en-US).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      const lang = args.language !== undefined ? ' -l ' + shq(args.language) : ''
      const res = await termux('termux-tts-speak' + lang + ' ' + shq(String(args.text ?? '')), 25000, exec.signal)
      return { ok: res.ok, error: res.ok ? undefined : (res.stderr + res.stdout).trim().slice(-1000) }
    },
  }))

  register(defineTool({
    name: 'android_play_media',
    description:
      'Control media playback on the phone via termux-media-player (Termux:API, Termux uid). '
      + 'play starts an audio/video file from an absolute path (e.g. a recording made by android_mic_record); stop stops playback; '
      + 'info reports current playback status.',
    parameters: {
      action: { type: 'string', required: true, enum: ['play', 'stop', 'info'], description: 'Playback action.' },
      path: { type: 'string', description: 'Absolute path of the media file (required for action=play).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      if (args.action === 'play') {
        if (args.path === undefined) return { ok: false, error: 'path is required for action=play' }
        const res = await termux('termux-media-player play ' + shq(args.path), 20000, exec.signal)
        return { ok: res.ok, action: 'play', path: args.path, output: res.stdout.trim().slice(-1000), error: res.ok ? undefined : res.stderr.trim().slice(-1000) }
      }
      const res = await termux('termux-media-player ' + args.action, 20000, exec.signal)
      const info = res.stdout.trim()
      return { ok: res.ok, action: args.action, info: info ? info.slice(-2000) : undefined, error: res.ok ? undefined : res.stderr.trim().slice(-1000) }
    },
  }))

  register(defineTool({
    name: 'android_volume',
    description:
      'Read or set Android volume levels via termux-volume (Termux:API, Termux uid). No args reads every stream; stream only reads that '
      + 'stream (filtered client-side — termux-volume has no single-stream read mode); stream + level sets it. Valid streams: call, system, '
      + 'ring, music, alarm, notification. Level is an integer accepted by Termux; the valid range is device-dependent — read max_volume first '
      + '(Xiaomi 13 Pro music max is 150, call max 11). Values above max are clamped by Termux:API.',
    parameters: {
      stream: { type: 'string', enum: ['call', 'system', 'ring', 'music', 'alarm', 'notification'], description: 'Audio stream (optional; omit to read all).' },
      level: { type: 'integer', description: 'Volume level to set (requires stream).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 35000,
    async execute(args, exec) {
      if (args.level !== undefined && args.stream === undefined) return { ok: false, error: 'stream is required when setting a level' }
      const pick = (volumes) => {
        if (args.stream === undefined) return volumes
        if (Array.isArray(volumes)) {
          const hit = volumes.find(v => v !== null && typeof v === 'object' && v.stream === args.stream)
          return hit ?? volumes
        }
        if (volumes !== null && typeof volumes === 'object' && volumes[args.stream] !== undefined) return volumes[args.stream]
        return volumes
      }
      if (args.stream !== undefined && args.level !== undefined) {
        const setRes = await termux('termux-volume ' + args.stream + ' ' + args.level, 15000, exec.signal)
        if (!setRes.ok) return { ok: false, stream: args.stream, level: args.level, error: (setRes.stderr + setRes.stdout).trim().slice(-1000) || 'termux-volume set failed' }
      }
      const res = await termux('termux-volume', 15000, exec.signal)
      const volumes = tryJson(res.stdout)
      return res.ok && volumes != null
        ? { ok: true, stream: args.stream ?? null, level: args.level ?? null, volumes: pick(volumes) }
        : { ok: false, error: (res.stderr + res.stdout).trim().slice(-1000) || 'termux-volume failed' }
    },
  }))

  register(defineTool({
    name: 'android_location',
    description:
      'Get the device location via termux-location (Termux:API, Termux uid). First tries the cached last-known fix (instant), then a single GPS fix with '
      + 'network fallback. Budget: up to 45s GPS + 20s network (termux-location has no -u flag). Returns latitude/longitude, accuracy and provider, or a '
      + 'diagnostic error when no fix is available. Known limitation: on Android 14+ Termux:API single-update requests can be killed before a cold fix '
      + 'arrives (termux-api issue 776) — cached last-known usually works, otherwise the phone needs location enabled and a quick GPS lock '
      + '(near a window/outdoors). com.termux.api needs ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION.',
    parameters: {
      provider: { type: 'string', enum: ['gps', 'network'], description: 'Preferred provider (default gps with automatic network fallback).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 120000,
    async execute(args, exec) {
      const pref = args.provider ?? 'gps'
      const alt = pref === 'gps' ? 'network' : 'gps'
      const validFix = (res) => {
        const info = tryJson(res.stdout)
        return res.ok && Number.isFinite(info?.latitude) && Number.isFinite(info.longitude) ? info : undefined
      }
      const toResult = (res, provider, source) => {
        const info = validFix(res)
        if (info === undefined) return undefined
        return { ok: true, provider, source, latitude: info.latitude, longitude: info.longitude, accuracy: info.accuracy ?? null, bearing: info.bearing ?? null, speed: info.speed ?? null, raw: info }
      }
      // 1. cached last-known fix (instant; works even when the single-update path cannot complete)
      for (const p of [pref, alt]) {
        const last = await termux('termux-location -p ' + shq(p) + ' -r last', 10000, exec.signal)
        const hit = toResult(last, p, 'last-known')
        if (hit) return hit
      }
      // 2. single update: preferred provider, then fallback
      let res = await termux('termux-location -p ' + shq(pref) + ' -r once', 45000, exec.signal)
      let provider = pref
      let hit = toResult(res, provider, 'single')
      if (hit === undefined) {
        res = await termux('termux-location -p ' + alt + ' -r once', 20000, exec.signal)
        provider = alt
        hit = toResult(res, provider, 'single')
      }
      if (hit) return hit
      // 3. report actionable diagnostics instead of a bare timeout
      let locationMode = null
      const modeRes = await run('/system/bin/settings get secure location_mode', { timeout: 10000, signal: exec.signal })
      const modeMatch = modeRes.stdout.match(/^\s*(\d+)\s*$/)
      if (modeMatch) locationMode = Number(modeMatch[1])
      return {
        ok: false,
        provider,
        locationMode,
        error: (res.stderr + ' ' + res.stdout).trim().slice(-1500) || 'location unavailable: no cached fix and single-update did not return a fix',
        hint: locationMode === 0
          ? 'system location is OFF — enable location (location_mode 3) and retry; cold GPS fix works best near a window/outdoors'
          : 'system location is ON but no fix arrived (Android 14+ Termux:API single-update can be killed before a cold fix; try near a window/outdoors or after Maps has cached a location)',
      }
    },
  }))

  register(defineTool({
    name: 'android_brightness',
    description:
      'Read or set the system screen brightness. Read uses the root channel (/system/bin/settings; su on rooted devices, Shizuku bridge on '
      + 'unrooted devices). Write first tries the root channel and, when the bridge is unavailable, falls back to termux-brightness '
      + '(Termux:API, requires the WRITE_SETTINGS appop on com.termux.api). Write forces manual brightness mode. Value range is device '
      + 'dependent; 0-255 works on the supported test devices. 0 is minimum brightness, not screen-off.',
    parameters: {
      level: { type: 'integer', description: 'Brightness to set, typically 0-255. Omit to read the current value.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 30000,
    async execute(args, exec) {
      if (args.level === undefined) {
        const data = await readBrightness(exec.signal)
        return data.error ? { ok: false, error: data.error } : { ok: true, brightness: data.value, mode: data.mode }
      }
      const level = Math.round(args.level)
      if (!Number.isFinite(level) || level < 0 || level > 255) return { ok: false, error: 'level must be an integer between 0 and 255' }
      const res = await run('/system/bin/settings put system screen_brightness_mode 0 && /system/bin/settings put system screen_brightness ' + level, { timeout: 10000, signal: exec.signal })
      if (res.ok) return { ok: true, brightness: level, channel: 'settings' }
      // Bridge unavailable (e.g. token not aligned yet): Termux:API can set brightness when
      // com.termux.api holds the WRITE_SETTINGS appop.
      const fb = await termux('termux-brightness ' + level, 15000, exec.signal)
      return fb.ok
        ? { ok: true, brightness: level, channel: 'termux-api' }
        : { ok: false, brightness: level, error: (res.stderr || res.stdout).trim().slice(-1000) + ' | termux-brightness: ' + (fb.stderr || fb.stdout).trim().slice(-500) }
    },
  }))

  register(defineTool({
    name: 'android_wakelock',
    description:
      'Acquire or release a CPU wakelock through the Termux app service (am startservice com.termux.service_wake_lock / _unlock on '
      + 'com.termux/.app.TermuxService, run as the Termux uid). Termux v0.118+ holds the wakelock in its own TermuxService with the WAKE_LOCK '
      + 'permission declared by the Termux app — current Termux builds no longer ship the old termux-wake-lock script. Acquire before long-running '
      + 'background work (downloads, sensor sampling, file processing); release afterwards.',
    parameters: {
      action: { type: 'string', enum: ['acquire', 'release'], description: 'acquire (default) or release the wakelock.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 15000,
    async execute(args, exec) {
      const release = args.action === 'release'
      const intent = release ? 'com.termux.service_wake_unlock' : 'com.termux.service_wake_lock'
      const res = await termux('am startservice --user 0 -a ' + intent + ' com.termux/com.termux.app.TermuxService', 10000, exec.signal)
      const noise = (res.stderr + res.stdout).trim().slice(-1000)
      return { ok: res.ok, held: !release, note: noise || undefined, error: res.ok ? undefined : (noise || 'Termux wake service call failed') }
    },
  }))

  register(defineTool({
    name: 'android_screen_off',
    description: 'Send the SLEEP key through Shizuku or su. Unlike POWER, it cannot wake an already sleeping phone.',
    parameters: {},
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 15000,
    async execute(args, exec) {
      const res = await runInput('input keyevent KEYCODE_SLEEP', { timeout: 10000, signal: exec.signal })
      return { ok: res.ok, pressed: res.ok, error: res.ok ? undefined : res.stderr.trim() }
    },
  }))

  register(defineTool({
    name: 'android_vibrate',
    description:
      'Vibrate the phone for a short duration via termux-vibrate (Termux:API, Termux uid). Default 1000ms, max 5000ms. '
      + 'Useful as a physical attention signal. com.termux.api holds the VIBRATE permission.',
    parameters: {
      durationMs: { type: 'integer', description: 'Vibration duration in milliseconds (default 1000, max 5000).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 15000,
    async execute(args, exec) {
      const dur = clampInt(args.durationMs, 1, 5000, 1000)
      const res = await termux('termux-vibrate -d ' + dur, 10000, exec.signal)
      return { ok: res.ok, durationMs: dur, error: res.ok ? undefined : res.stderr.trim() }
    },
  }))

  register(defineTool({
    name: 'android_notify',
    description:
      'Post an Android notification via termux-notification (Termux:API, Termux uid). Requires POST_NOTIFICATIONS on com.termux.api (Android 13+). '
      + 'Optional buttonText/buttonAction reserve a notification action button — WARNING: buttonAction is executed by Termux as a shell command when '
      + 'the user taps it, so keep it to a simple, safe command. A stable id replaces a previous notification with the same id.',
    parameters: {
      title: { type: 'string', required: true, description: 'Notification title.' },
      content: { type: 'string', description: 'Notification body text.' },
      buttonText: { type: 'string', description: 'Optional action button label (requires buttonAction).' },
      buttonAction: { type: 'string', description: 'Shell command the action button runs in Termux when tapped.' },
      id: { type: 'string', description: 'Optional stable notification id (replaces same-id notifications).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 20000,
    async execute(args, exec) {
      if ((args.buttonText === undefined) !== (args.buttonAction === undefined)) {
        return { ok: false, error: 'buttonText and buttonAction must be provided together' }
      }
      let cmd = 'termux-notification --title ' + shq(args.title ?? '')
      if (args.content !== undefined) cmd += ' --content ' + shq(args.content)
      if (args.id !== undefined) cmd += ' --id ' + shq(args.id)
      if (args.buttonText !== undefined) cmd += ' --button1 ' + shq(args.buttonText) + ' --button1-action ' + shq(args.buttonAction)
      const res = await termux(cmd, 15000, exec.signal)
      return { ok: res.ok, error: res.ok ? undefined : (res.stderr + res.stdout).trim().slice(-1000) || 'notification failed' }
    },
  }))

  register(defineTool({
    name: 'android_confirm_dialog',
    description:
      'Show a confirm dialog on the phone screen via termux-dialog confirm (Termux:API, Termux uid) and wait for the person to tap yes/no. '
      + 'A manual-approval guard: use it before high-risk, irreversible or payment-like actions. Blocks until answered or the timeout expires. '
      + 'The screen must be on and unlocked for the person to answer.',
    parameters: {
      title: { type: 'string', description: 'Dialog title (default: Confirm).' },
      hint: { type: 'string', description: 'Hint text shown under the title.' },
      timeoutMs: { type: 'integer', description: 'How long to wait in ms (default 120000, max 300000).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    timeoutMs: 300000,
    async execute(args, exec) {
      const timeout = clampInt(args.timeoutMs, 10000, 300000, 120000)
      let cmd = 'termux-dialog confirm'
      if (args.title !== undefined) cmd += ' -t ' + shq(args.title)
      if (args.hint !== undefined) cmd += ' -i ' + shq(args.hint)
      const res = await termux(cmd, timeout + 10000, exec.signal)
      const parsed = tryJson(res.stdout)
      if (res.ok && typeof parsed?.text === 'string') {
        if (parsed.code !== 0) {
          return { ok: false, answered: false, dismissed: true, answer: parsed.text ?? 'dismissed', error: undefined }
        }
        const confirmed = /^(yes|ok|是|确定)$/i.test(parsed.text.trim())
        return { ok: true, answered: true, confirmed, answer: parsed.text, code: parsed.code }
      }
      return { ok: false, answered: false, error: (res.stderr + ' ' + res.stdout).trim().slice(-1000) || 'dialog dismissed or failed' }
    },
  }))
}
