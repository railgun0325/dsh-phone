// Compatibility for the phone's isolated npm prefix, never the global CLI.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, openSync, closeSync, rmSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

export function adapt(text, before, after, label) {
  if (text.includes(after)) return text
  if (text.split(before).length !== 2) throw Error('上游结构变更，停止切换版本 · ' + label)
  return text.replace(before, () => after)
}

export function latestVersion(value) {
  const version = value.trim()
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw Error('无效的 DSH 版本号')
  return version
}

// Older Termux deployments explicitly selected npmmirror. Never take a
// registry from a workspace, accept arbitrary hosts or print npm credentials.
export function phoneRegistry(home = homedir()) {
  const official = 'https://registry.npmjs.org'
  let config
  try { config = readFileSync(join(home, '.npmrc'), 'utf8') }
  catch { return official }
  const entries = config.split(/\r?\n/).filter(line => /^\s*registry\s*=/i.test(line))
  return entries.length === 1 && /^\s*registry\s*=\s*https:\/\/registry\.npmmirror\.com\/?\s*$/i.test(entries[0])
    ? 'https://registry.npmmirror.com' : official
}

export function readLogin(text, port) {
  const match = /^dsh web: http:\/\/127\.0\.0\.1:(\d+)\/\?token=([\w-]{20,200})\s*$/m.exec(text)
  if (match && Number(match[1]) === Number(port)) return match[2]
}

export async function prepare(root) {
  const mods = join(root, 'node_modules')
  const require = createRequire(join(root, 'package.json'))
  const prefix = process.env.PREFIX
  const meta = require('@deepseek-ai/dsh/package.json')
  const semver = require(join(prefix, 'lib/node_modules/npm/node_modules/semver'))
  if (!semver.satisfies(process.version, meta.engines.node)) {
    throw Error('DSH ' + meta.version + ' 需要 Node ' + meta.engines.node + '，当前 ' + process.version)
  }
  const edit = (file, changes) => {
    const path = join(mods, file)
    const source = readFileSync(path, 'utf8')
    const next = changes.reduce((s, [a,b]) => adapt(s, a, b, file), source)
    if (next !== source) writeFileSync(path, next)
    execFileSync(process.execPath, ['--check', path])
  }
  // Node --expose-internals provides the loader interface Android's missing
  // optional require-builtin binary would otherwise supply.
  edit('node-addon-require-builtin/lib/index.js', [[
    "const api = createEntryApi(node_path_1.default.resolve(__dirname, '..'));",
    "const api = process.platform === 'android' ? {requireBuiltin: id => require(id), isAllowedInternalId: id => id.startsWith('internal/'), getBindingInfo: () => ({platform:'android'})} : createEntryApi(node_path_1.default.resolve(__dirname, '..'));"
  ]])
  require('node-addon-require-builtin').requireBuiltin('internal/modules/esm/loader')
  const common = ['-shared', '-fPIC', '-O2', '-I' + prefix + '/include/node']
  const system = join(mods, '@deepseek-ai/node-addon-system')
  const binding = join(system, 'lib/system.node')
  if (!existsSync(binding)) execFileSync('clang', [...common, join(system, 'src/flock.c'), '-o', binding])
  edit('@deepseek-ai/node-addon-system/lib/flock.js', [[
    'const { platform, arch } = process;',
    "const { platform, arch } = process;\n    if (platform === 'android') return binding = createRequire(import.meta.url)('./system.node');"
  ]])
  // Verify a second independent open cannot acquire the same exclusive lock.
  const {tryLockExclusive} = await import(pathToFileURL(join(system, 'lib/flock.js')))
  const probe = join(root, '.flock-probe')
  const first = openSync(probe, 'w'), second = openSync(probe, 'r+')
  try {
    await tryLockExclusive(first)
    await assert.rejects(tryLockExclusive(second), {code:'EAGAIN'})
  } finally {
    closeSync(first)
    closeSync(second)
    rmSync(probe)
  }
  // Bionic supplies forkpty in libc. Build the shipped Unix backend without -lutil.
  const pty = join(mods, 'node-pty/build/Release/pty.node')
  if (!existsSync(pty)) {
    mkdirSync(join(mods, 'node-pty/build/Release'), {recursive:true})
    execFileSync('clang++', [...common, '-std=c++17', '-I' + mods + '/node-addon-api',
      join(mods, 'node-pty/src/unix/pty.cc'), '-o', pty])
  }
  require('node-pty')
  await require('sharp')({create:{width:1,height:1,channels:3,background:'#fff'}}).png().toBuffer()

  // copyFile(EXCL) preserves the source (aliases use it afterwards) and refuses
  // to overwrite existing records. Sync the new inode before its parent.
  const helper = `
async function phonePublish(source, target) {
  const fs = await import('node:fs/promises');
  await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL);
  const handle = await fs.open(target, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}
`
  const patchPublish = (name, pairs, extra = []) => {
    const changes = pairs.map(([fn, args]) => [
      'await ' + fn + '(' + args + ');',
      'await phonePublish(' + args + ');'
    ])
    // Keep the helper at module scope (it is needed at multiple sites).
    const path = join(mods, '@deepseek-ai', name, 'lib/index.js')
    if (!readFileSync(path, 'utf8').includes(helper)) writeFileSync(path, helper, {flag:'a'})
    edit('@deepseek-ai/' + name + '/lib/index.js', [...changes, ...extra])
  }
  patchPublish('dsh-session-persistence-jsonl', [
    ['link','tmp, finalPath'], ['internals.fs.link','staged, currentPath']
  ])
  patchPublish('dsh-attachment-local', [
    ['link','staged.path, target'], ['link','source, target']
  ], [['await ensureDurableDirectory(home, parse(home).root);',
       'await ensureDurableDirectory(home, dirname(home));']])
  console.log('DSH ' + meta.version + ' · Node ' + process.version + ' · flock / PTY / sharp OK')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, arg, port] = process.argv.slice(2)
  if (command === 'prepare') await prepare(resolve(arg))
  else if (command === 'registry') console.log(phoneRegistry())
  else if (command === 'version') console.log(latestVersion(arg))
  else if (command === 'login') {
    const token = readLogin(readFileSync(arg, 'utf8'), port)
    if (!token) process.exit(1)
    console.log(token)
  } else throw Error('unknown runtime action')
}
