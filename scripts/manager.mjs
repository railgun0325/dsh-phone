// phone.sh serializes all entry points using flock. Each release owns its
// scripts and plugin. Immutable npm installs are shared for same-version repairs.
import { spawn, execFileSync } from 'node:child_process'
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync,
  renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, uptime } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { latestVersion, prepare, readLogin } from './android-runtime.mjs'
import { verifyHost } from './host-api.mjs'

export const initialVersion = '0.3.0-rc.4'
const base = join(homedir(), '.dsh-phone')
const current = join(base, 'current')
const previous = join(base, 'previous')
const data = join(base, 'data')
const webLog = join(base, 'web.log')
const keyFile = join(homedir(), '.dsh-api-key')
const rootWindow = join(base, 'root-window')
const registry = 'https://registry.npmjs.org'
const versionAt = dir => latestVersion(JSON.parse(readFileSync(join(dir, 'node_modules/@deepseek-ai/dsh/package.json'))).version)
const read = path => existsSync(path) ? readFileSync(path, 'utf8').trim() : ''
// The older 0.2 launcher may still be serving its profile on 3080.
const webPort = release => read(join(release, 'bridge-port')) === '36528' ? 3081 : 3080
const target = path => existsSync(path) ? realpathSync(path) : null
const remove = path => rmSync(path, {recursive:true, force:true})

function replaceLink(path, destination) {
  mkdirSync(dirname(path), {recursive:true})
  const next = path + '.next'
  rmSync(next, {force:true})
  symlinkSync(destination, next)
  renameSync(next, path)
}

function savePrivate(path, content) {
  const next = path + '.new'
  rmSync(next, {force:true})
  writeFileSync(next, content, {flag:'wx', mode:0o600})
  renameSync(next, path)
}

function npm(args, cwd, timeout) {
  try {
    return execFileSync('npm', [...args, '--registry=' + registry, '--fetch-retries=2',
      '--fetch-timeout=35000', '--fetch-retry-mintimeout=2000'], {
      cwd, timeout, encoding:'utf8', stdio:['ignore','pipe','pipe'],
      env:{...process.env, NODE_OPTIONS:'--dns-result-order=ipv4first'}
    }).trim()
  } catch (err) {
    const code = /npm (?:err!|error) code ([\w-]+)/i.exec(err.stderr)?.[1]
    throw Error('npm 下载失败 · ' + (code || err.code || '请检查网络或 Termux 的 Node 版本'))
  }
}

async function install(version) {
  const cores = join(base, 'cores')
  mkdirSync(cores, {recursive:true})
  const destination = join(cores, version)
  if (existsSync(destination)) {
    if (versionAt(destination) !== version) throw Error('运行目录与版本号不符')
    return destination
  }
  const stage = mkdtempSync(join(cores, 'install-'))
  try {
    writeFileSync(join(stage, 'package.json'), '{"private":true}')
    const flags = ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact']
    npm([...flags, '@deepseek-ai/dsh@' + version], stage, 1200000)
    const sharp = latestVersion(JSON.parse(readFileSync(join(stage, 'node_modules/sharp/package.json'))).version)
    npm([...flags, '@img/sharp-wasm32@' + sharp], stage, 240000)
    if (versionAt(stage) !== version) throw Error('npm 安装版本不符')
    await prepare(stage)
    renameSync(stage, destination)
    return destination
  } finally {
    remove(stage)
  }
}

function profile(release, home) {
  const path = join(home, 'profiles/web/node_modules/dsh-android-control')
  replaceLink(path, join(release, 'plugin'))
}

function launch(release, home, port, log, key, patch = join(release,'cordis.patch.yml')) {
  profile(release, home)
  const env = {
    ...process.env, DSH_HOME:home, DSH_ANDROID_BACKEND:read(join(release, 'mode')),
    DSH_PHONE_BRIDGE_FILE:join(release, 'bridge-token'),
    DSH_PHONE_BRIDGE_PORT:read(join(release, 'bridge-port')), NODE_OPTIONS:'--dns-result-order=ipv4first',
    DEEPSEEK_API_KEY:key
  }
  const preload = join(release, 'android-plugins.mjs')
  const options = ['--expose-internals']
  if (process.platform === 'android' && existsSync(preload)) {
    options.push('--import', pathToFileURL(preload).href)
    const bin = join(release, 'bin')
    const wrapper = join(release, 'pnpm')
    chmodSync(wrapper, 0o700)
    replaceLink(join(bin, 'pnpm'), wrapper)
    env.PATH = bin + ':' + process.env.PATH
  }
  const fd = openSync(log, 'w', 0o600)
  try {
    const child = spawn(process.execPath, [...options,
      join(release, 'node_modules/@deepseek-ai/dsh/lib/bin.js'), 'web',
      '--patch', patch, '--host', '127.0.0.1',
      '--port', String(port), '--no-open'], {
      detached:true, stdio:['ignore',fd,fd], cwd:homedir(), env
    })
    child.unref()
    return child
  } finally {
    closeSync(fd)
  }
}

function alive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

async function stop(pid) {
  if (!pid || !alive(pid)) return
  process.kill(pid, 'SIGTERM')
  for (let i=0; i<100; i++) {
    if (!alive(pid)) return
    await delay(100)
  }
  throw Error('原服务还在退出，未强制结束进程，请稍后重试')
}

function managedPid(release) {
  const pid = Number(read(join(base, 'pid')))
  if (!release || !Number.isSafeInteger(pid) || pid < 2 || !alive(pid)) return
  // A stale pid file must never allow killing an unrelated Node process.
  const cmd = read('/proc/' + pid + '/cmdline').split('\0')
  if (cmd.includes(join(release, 'cordis.patch.yml')) && cmd.includes('web')) return pid
}

async function ready(child, log, port, documents, checkPhone = false) {
  for (let i=0; i<300; i++) {
    if (child.exitCode !== null || child.signalCode) break
    const text = read(log)
    const actual = port || Number(/^dsh web: http:\/\/127\.0\.0\.1:(\d+)\//m.exec(text)?.[1])
    const token = readLogin(text, actual)
    if (token) {
      const rpc = await verifyHost(actual, token)
      if (documents) {
        const result = await rpc('workspace/initializeDefault', {})
        if (!result?.workspace?.path || !realpathSync(result.workspace.path).startsWith(realpathSync(documents) + '/')) {
          throw Error('默认工作区未正确创建')
        }
        if (checkPhone) {
          const session = await rpc('session/create', {
            request: { cwd: result.workspace.path, agentPreset: 'phone' }
          })
          if (session?.agentPreset !== 'phone') throw Error('手机模式未正确加载')
        }
      }
      return token
    }
    await delay(300)
  }
  throw Error('DSH 启动失败，请检查端口是否占用及 ~/.dsh-phone/web.log（含登录令牌，勿转发原文）')
}

async function start(release, key) {
  // No carry-over across restarts, upgrades, backend changes or PID reuse.
  rmSync(rootWindow, {force:true})
  const port = webPort(release)
  const child = launch(release, data, port, webLog, key)
  try {
    savePrivate(join(base, 'pid'), String(child.pid))
    return await ready(child, webLog, port)
  } catch (e) {
    await stop(child.pid)
    throw e
  }
}

export async function rehearse(release) {
  // No user sessions or credentials in the smoke profile. A random loopback
  // port leaves the live service available throughout installation.
  const temp = mkdtempSync(join(base, 'probe-'))
  const log = join(temp, 'startup.log')
  let child
  try {
    const source = join(release, 'cordis.patch.yml')
    const documents = join(temp, 'Documents')
    const patch = join(temp, 'cordis.patch.yml')
    // Test first launch without creating a workspace in the user's real profile.
    // Old releases without the directory override must remain rollback targets.
    const original = read(source)
    const trial = original.replace('documentsDirectory: /data/data/com.termux/files/home/Documents',
      'documentsDirectory: ' + JSON.stringify(documents))
    const checkWorkspace = trial !== original
    if (checkWorkspace) savePrivate(patch, trial + '\n')
    child = launch(release, join(temp, 'home'), 0, log, '', checkWorkspace ? patch : source)
    await ready(child, log, 0, checkWorkspace ? documents : null, original.includes('id: preset-phone'))
    rmSync(join(base, 'probe-error.log'), {force:true})
  } catch (err) {
    const diagnostic = read(log).replace(/(token=|sk-)[^\s]+/g, '[hidden]').slice(-4000)
    savePrivate(join(base, 'probe-error.log'), diagnostic)
    throw Error(err.message + ' · 试启动日志见 ~/.dsh-phone/probe-error.log')
  } finally {
    if (child) await stop(child.pid)
    remove(temp)
  }
}

async function verifyBridge(token, port) {
  if (!['36527','36528'].includes(String(port))) throw Error('桥接端口无效')
  const res = await fetch('http://127.0.0.1:' + port + '/exec', {
    method:'POST', headers:{'x-dsh-token':token}, body:'id -u',
    redirect:'error', signal:AbortSignal.timeout(10000)
  })
  const result = await res.json()
  if (!res.ok || result.exitCode !== 0 || !['2000','0'].includes(result.stdout?.trim())) {
    throw Error('安卓工具自检失败，请检查 Shizuku 授权和应用版本')
  }
}

function output(token) {
  // Private stdout is consumed by the app. Never tee it to setup logs.
  if (process.argv[2] !== 'boot') console.log('DSH_LOGIN=' + token)
}

// A maintenance lock serializes installers, not model turns. Check the live
// host again immediately before switching, after the potentially long probe.
export async function ensureIdle(rpc) {
  const list = await rpc('session/list', { _request: {} })
  if (!Array.isArray(list?.items)) throw Error('无法确认会话状态，保留当前服务')
  if (list.items.some(s => s.running)) throw Error('有任务正在运行，完成后再更新或回退')
}

async function idlePid(dir) {
  const pid = managedPid(dir)
  if (pid) {
    const port = webPort(dir)
    const rpc = await verifyHost(port, readLogin(read(webLog), port))
    await ensureIdle(rpc)
    if (managedPid(dir) !== pid) throw Error('服务状态已变更，请重试')
  }
  return pid
}

// Called through phone.sh as the Termux UID, which may have different
// superuser policy from the APK. Probe only on explicit operator request.
function rootControl(action, mode, old) {
  if (mode !== 'root' || !old || read(join(old, 'mode')) !== 'root') {
    throw Error('请先用 Root 版完成部署')
  }
  if (action === 'root-close') {
    rmSync(rootWindow, {force:true})
    return '已停止插件发起新的 su 命令。已启动的命令可能仍在运行。'
  }
  const pid = managedPid(old)
  if (!pid) throw Error('请先打开 DSH，确认本机服务已启动')
  if (action === 'root-status') {
    try {
      const state = JSON.parse(read(rootWindow))
      const elapsed = uptime() - state.since
      if (state.pid === pid && Number.isFinite(state.since) && elapsed >= 0 && elapsed < 1800) {
        return '插件 Root 通道剩余约 ' + Math.ceil((1800 - elapsed) / 60) + ' 分钟'
      }
    } catch { /* missing or invalid state means closed */ }
    return '插件 Root 通道已关闭，普通工作区和 Termux 命令仍可用'
  }
  rmSync(rootWindow, {force:true})
  let uid
  try {
    uid = execFileSync('su', ['-c', 'id -u'], {
      timeout:15000, encoding:'utf8', stdio:['ignore','pipe','ignore']
    }).trim()
  } catch { /* translate permission denials and missing binaries below */ }
  if (uid !== '0') throw Error('DSH Phone 已取得 Root，但 Termux 还不能使用 su。请核对超级用户管理器中的 Termux 授权。')
  if (managedPid(old) !== pid) throw Error('DSH 服务已变化，请重新检测')
  savePrivate(rootWindow, JSON.stringify({pid, since:uptime()}))
  return 'Termux 调用 su 检测通过（UID 0）。已为当前服务开启 30 分钟。'
}

export async function main(action, mode, release) {
  process.umask(0o077)
  const old = target(current)
  if (['root-open','root-status','root-close'].includes(action)) {
    console.log(rootControl(action, mode, old))
    return
  }
  const installed = old && versionAt(old)
  const oldKey = read(keyFile)
  if (mode === 'shizuku' && old && ['resume','restart','rollback','check'].includes(action) &&
      process.argv[4] && process.argv[4] !== read(join(old, 'bridge-port'))) {
    throw Error('当前运行环境属于其他版本，请用当前应用重新部署')
  }
  if (action === 'check') {
    const latest = latestVersion(npm(['view','@deepseek-ai/dsh@latest','version'], base, 45000))
    console.log('已安装 ' + (installed || '无') + ' · npm 最新 ' + latest)
    return
  }
  if (action === 'resume' || action === 'restart' || action === 'boot') {
    if (!old || (mode && read(join(old,'mode')) !== mode)) throw Error('请先用当前版本重新部署')
    if (action !== 'boot' && mode === 'shizuku') {
      await verifyBridge(read(join(old, 'bridge-token')), read(join(old, 'bridge-port')))
    }
    // A market-owned replacement would leave our pid and login pointing
    // at the retired process. Restart the same release under the app lock.
    if (action === 'restart') {
      const pid = await idlePid(old)
      if (!pid) throw Error('未找到受管服务，请先重新连接')
      await stop(pid)
      output(await start(old, oldKey))
      return
    }
    if (managedPid(old)) {
      const port = webPort(old)
      const token = readLogin(read(webLog), port)
      await verifyHost(port, token)
      output(token)
    } else {
      output(await start(old, oldKey))
    }
    return
  }
  if (!['sync','update','deploy','rollback'].includes(action) || !['shizuku','root'].includes(mode)) throw Error('未知维护参数')
  const sync = action === 'sync'
  if (sync && (!old || mode !== read(join(old, 'mode')))) throw Error('首次使用请先完成部署')
  const rollback = action === 'rollback'
  if (rollback) {
    release = target(previous)
    if (!old || !release || read(join(release,'mode')) !== mode || webPort(old) !== webPort(release)) {
      throw Error('没有可供当前应用回退的版本')
    }
  }
  const input = rollback ? {} : JSON.parse(readFileSync(0, 'utf8'))
  if (sync && mode === 'shizuku' && (String(input.port) !== read(join(old, 'bridge-port')) ||
      input.bridge !== read(join(old, 'bridge-token')))) throw Error('旧服务属于其他应用，请手动部署')
  const key = sync ? oldKey : input.key || oldKey
  if (!/^sk-[\w-]{1,197}$/.test(key)) throw Error('没有可沿用的 API Key，请在管理页粘贴有效密钥')
  if (mode === 'shizuku') {
    const token = rollback ? read(join(release,'bridge-token')) : input.bridge
    if (!/^[0-9a-f]{64}$/.test(token)) throw Error('桥接令牌无效')
    const port = rollback ? read(join(release, 'bridge-port')) : input.port
    await verifyBridge(token, port)
    if (!rollback) {
      savePrivate(join(release, 'bridge-token'), token)
      savePrivate(join(release, 'bridge-port'), String(port))
    }
  }
  if (!rollback) {
    const version = action === 'update'
      ? latestVersion(npm(['view','@deepseek-ai/dsh@latest','version'], base, 45000))
      : installed || initialVersion
    if (action === 'update' && installed === version && read(join(old,'mode')) === mode &&
        webPort(old) === webPort(release)) {
      console.log('已是 npm 最新版本 ' + version + '，保留现有回退版本')
      await main('resume', mode, old)
      discard(release)
      return
    }
    console.log('正在准备 DSH ' + version)
    // APK-only upgrades must never pull a new core or invoke npm.
    const modules = sync ? realpathSync(join(old, 'node_modules')) : join(await install(version), 'node_modules')
    replaceLink(join(release, 'node_modules'), modules)
    savePrivate(join(release, 'mode'), mode)
  }
  if (sync) await idlePid(old)
  await rehearse(release)
  const stale = target(previous)
  await stop(await idlePid(old))
  let token
  try {
    token = await start(release, key)
    if (key !== oldKey) savePrivate(keyFile, key)
    if (old && old !== release) replaceLink(previous, old)
    replaceLink(current, release)
  } catch (err) {
    await stop(managedPid(release))
    if (key !== oldKey) oldKey ? savePrivate(keyFile, oldKey) : rmSync(keyFile, {force:true})
    if (old) {
      if (stale) replaceLink(previous, stale)
      else rmSync(previous, {force:true})
      await start(old, oldKey)
    }
    throw err
  }
  try {
    finalize(release, stale)
  } catch {
    console.log('服务已启动，旧版本清理或 Termux:Boot 配置未完成')
  }
  console.log('已启用 DSH ' + versionAt(release) + ' · 登录、会话、安卓插件已通过检查')
  output(token)
}

// A failed trial can leave hundreds of megabytes of unusable native modules.
// Only collect private cores that neither of the two saved releases uses.
function discard(release) {
  if (!release || dirname(release) !== join(base, 'releases')) return
  const keep = [target(current), target(previous)].filter(Boolean)
  if (keep.includes(release)) return
  const modules = target(join(release, 'node_modules'))
  remove(release)
  if (!modules || dirname(dirname(modules)) !== join(base, 'cores')) return
  if (keep.some(dir => target(join(dir, 'node_modules')) === modules)) return
  remove(dirname(modules))
}

function finalize(release, stale) {
  discard(stale)
  // Installing the preview alongside 0.2 must not take over its boot job.
  if (webPort(release) === 3081) return
  const boot = join(homedir(), '.termux/boot/boot-dsh.sh')
  if (!existsSync(boot) || /boot-dsh|start-dsh\.sh|dsh-phone\/current\/phone\.sh/.test(read(boot))) {
    mkdirSync(dirname(boot), {recursive:true})
    savePrivate(boot, '#!/data/data/com.termux/files/usr/bin/bash\nexec /data/data/com.termux/files/usr/bin/bash "$HOME/.dsh-phone/current/phone.sh" boot\n')
    chmodSync(boot, 0o700)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const release = resolve(import.meta.dirname)
  main(process.argv[2], process.argv[3], release).catch(err => {
    if (['deploy','update','sync'].includes(process.argv[2])) {
      try { discard(release) } catch { /* preserve the original failure */ }
    }
    console.error((err.message || String(err)).replace(/(token=|sk-)[^\s]+/g, '[hidden]').slice(0, 600))
    process.exitCode = 1
  })
}
