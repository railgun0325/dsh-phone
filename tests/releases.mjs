// Exercise the real CLI, symlinks and on-disk rollback in an isolated HOME.
// Dummy CLIs have no network listener and always exit, even if a test crashes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fixture = async t => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'phone-releases-')))
  t.after(() => rm(home, {recursive:true,force:true}))
  const base = join(home,'.dsh-phone')
  const releases = join(base,'releases')
  const key = join(home,'.dsh-api-key')
  const current = join(base,'current'), previous = join(base,'previous')
  const old = join(releases,'old'), last = join(releases,'previous'), next = join(releases,'candidate')
  async function core(dir,version) {
    const pkg = join(dir,'node_modules/@deepseek-ai/dsh')
    await mkdir(join(pkg,'lib'),{recursive:true})
    await writeFile(join(pkg,'package.json'), JSON.stringify({version}))
    await writeFile(join(pkg,'lib/bin.js'), `
      const port = Number(process.argv[process.argv.indexOf('--port')+1])
      const failure = (process.env.BROKEN === 'probe' && !port) ||
        (process.env.BROKEN === 'live' && port && '${version}' === '0.3.0-rc.5')
      if (failure) {
        console.error('startup failed sk-testSecret token=testSecret')
        process.exit(1)
      }
      console.log('dsh web: http://127.0.0.1:' + (port || 44001) + '/?token=' + 'a'.repeat(40))
      setTimeout(() => process.exit(0), 1800)
    `)
  }
  for (const [dir,version] of [[old,'0.3.0-rc.4'],[last,'0.3.0-rc.3']]) {
    await core(dir, version)
    await writeFile(join(dir,'mode'),'root')
  }
  await core(join(base,'cores/0.3.0-rc.5'),'0.3.0-rc.5')
  await symlink(old,current)
  await symlink(last,previous)
  await writeFile(key,'sk-savedKey')
  await mkdir(next)
  for (const f of ['manager.mjs','android-runtime.mjs','host-api.mjs']) {
    await cp(new URL('../scripts/' + f,import.meta.url), join(next,f))
  }
  await writeFile(join(home,'npm'), '#!/bin/sh\n[ "$1" = view ] || exit 3\necho "$LATEST"\n',{mode:0o700})
  const preload = join(home,'fake-rpc.mjs')
  await writeFile(preload,`
    globalThis.fetch = async (url,opts) => {
      if (url.includes('?token=')) return new Response(null,{status:303,headers:{'set-cookie':'dsh-auth-test=ok'}})
      const {rpcId,method} = JSON.parse(opts.body)
      const value = method === 'session/list' ? {items:[]} :
        {entries:[{moduleName:'dsh-android-control', enabled:true, fiberPhase:'active'}]}
      return Response.json({rpcId,result:{ok:true,value}})
    }
  `)
  const run = (action, vars={}) => spawnSync(process.execPath, ['--import',preload,join(next,'manager.mjs'),action,'root'],{
    cwd:home, input:JSON.stringify({key:'sk-newKey'}),encoding:'utf8',timeout:15000,
    env:{PATH:home+':/usr/bin:/bin',HOME:home,LATEST:'0.3.0-rc.5',...vars}
  })
  const saved = async () => {
    assert.equal(await realpath(current),old)
    assert.equal(await realpath(previous),last)
    assert.equal(await readFile(key,'utf8'),'sk-savedKey')
  }
  return {home,base,key,next,old,last,current,previous,run,saved}
}

test('check uses the Termux mirror with TLS enabled and leaves the current release intact', async t => {
  const f = await fixture(t)
  await writeFile(join(f.home,'.npmrc'), 'registry=https://registry.npmmirror.com/\n')
  await writeFile(join(f.home,'npm'), `#!/bin/sh
    [ "$1" = view ] || exit 3
    printf '%s\\n' "$@" > "$HOME/flags"
    echo "$LATEST"
  `)
  const result = f.run('check')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /0\.3\.0-rc\.5/)
  const flags = (await readFile(join(f.home, 'flags'), 'utf8')).split('\n')
  assert.ok(flags.includes('--registry=https://registry.npmmirror.com'))
  assert.ok(flags.includes('--strict-ssl=true'))
  await f.saved()
})

test('Root manager checks UID 0, binds the window to the live service and reports revocation', async t => {
  const f = await fixture(t)
  // Simulate only Android's procfs for a single live PID. No real su calls.
  const proc = join(f.home, 'mock-proc.mjs')
  await writeFile(proc, `
    import fs from 'node:fs'
    import { syncBuiltinESMExports } from 'node:module'
    const path = '/proc/${process.pid}/cmdline'
    const {readFileSync,existsSync} = fs
    fs.existsSync = name => name === path || existsSync(name)
    fs.readFileSync = (name,...args) => name === path ?
      ['node','web','--patch',${JSON.stringify(join(f.old,'cordis.patch.yml'))}].join('\\0') : readFileSync(name,...args)
    syncBuiltinESMExports()
  `)
  await writeFile(join(f.home, 'su'), '#!/bin/sh\n[ "$1" = -c ] && [ "$2" = "id -u" ] || exit 1\necho "$TEST_UID"\n', {mode:0o700})
  await writeFile(join(f.base,'pid'), String(process.pid))
  const grant = join(f.base,'root-window')
  const vars = {NODE_OPTIONS:'--import=' + proc, TEST_UID:'0'}
  assert.match(f.run('root-open',{...vars,TEST_UID:'2000'}).stderr,/Termux/)
  assert.ok(!existsSync(grant))
  const open = f.run('root-open',vars)
  assert.equal(open.status,0,open.stderr)
  assert.equal((await stat(grant)).mode & 0o777,0o600)
  assert.equal(JSON.parse(await readFile(grant)).pid,process.pid)
  assert.match(f.run('root-status',vars).stdout,/剩余/)
  assert.equal(f.run('root-close',vars).status,0)
  assert.match(f.run('root-status',vars).stdout,/已关闭/)
  await f.saved()
})

test('a grant cannot be opened for a dead service or a Shizuku release, and can be stopped offline', async t => {
  const f = await fixture(t)
  const grant = join(f.base, 'root-window')
  await writeFile(grant, '{}')
  assert.equal(f.run('root-close').status, 0)
  assert.ok(!existsSync(grant))
  assert.match(f.run('root-open').stderr, /服务已启动/)
  await writeFile(join(f.old, 'mode'), 'shizuku')
  assert.match(f.run('root-open').stderr, /Root 版/)
  assert.ok(!existsSync(grant))
  await f.saved()
})

test('malformed registry result leaves current, previous and the API key untouched', async t => {
  const f = await fixture(t)
  const result = f.run('update',{LATEST:'../wrong'})
  assert.equal(result.status,1,result.stderr)
  assert.match(result.stderr,/版本号/)
  await f.saved()
  assert(!existsSync(f.next))
})

test('failed trial keeps old profile untouched and scrubs the diagnostic', async t => {
  const f = await fixture(t)
  const result = f.run('update',{BROKEN:'probe'})
  assert.equal(result.status,1,result.stderr)
  await f.saved()
  assert(!existsSync(f.next))
  assert(!existsSync(join(f.base,'data')))
  assert(!existsSync(join(f.base,'cores/0.3.0-rc.5')))
  const log = await readFile(join(f.base,'probe-error.log'),'utf8')
  assert.match(log,/startup failed/)
  assert.doesNotMatch(log + result.stderr + result.stdout,/testSecret|savedKey|newKey/)
})

test('a failed switch restores the old plugin link and saved key', async t => {
  const f = await fixture(t)
  const result = f.run('update',{BROKEN:'live'})
  assert.equal(result.status,1,result.stderr)
  await f.saved()
  assert(!existsSync(f.next))
  assert.match(await readFile(join(f.base,'web.log'),'utf8'),/dsh web:/)
  const {readlink} = await import('node:fs/promises')
  assert.equal(await readlink(join(f.base,'data/profiles/web/node_modules/dsh-android-control')),join(f.old,'plugin'))
})

test('rollback selects the previous release and keeps the current release available', async t => {
  const f = await fixture(t)
  const result = f.run('rollback')
  assert.equal(result.status,0,result.stderr)
  assert.equal(await realpath(f.current),f.last)
  assert.equal(await realpath(f.previous),f.old)
  assert.equal(await readFile(f.key,'utf8'),'sk-savedKey')
  assert.match(result.stdout,/已启用 DSH 0\.3\.0-rc\.3/)
})

test('update to an already installed version preserves the previous release', async t => {
  const f = await fixture(t)
  const result = f.run('update',{LATEST:'0.3.0-rc.4'})
  assert.equal(result.status,0,result.stderr)
  await f.saved()
  assert(!existsSync(f.next))
})

test('a successful upgrade promotes the trial and retires only the oldest deployment', async t => {
  const f = await fixture(t)
  const result = f.run('update')
  assert.equal(result.status,0,result.stderr)
  assert.equal(await realpath(f.current),f.next)
  assert.equal(await realpath(f.previous),f.old)
  assert.equal(await readFile(f.key,'utf8'),'sk-newKey')
  assert(!existsSync(f.last))
  assert(existsSync(join(f.current,'node_modules/@deepseek-ai/dsh/package.json')))
  assert.doesNotMatch(result.stdout+result.stderr,/newKey|savedKey/)
})

test('a failed repair of a shared core cannot delete the current dependencies', async t => {
  const f = await fixture(t)
  const shared = join(f.base,'cores/0.3.0-rc.4')
  const {rename} = await import('node:fs/promises')
  await mkdir(shared)
  await rename(join(f.old,'node_modules'), join(shared,'node_modules'))
  await symlink(join(shared,'node_modules'),join(f.old,'node_modules'))
  const result = f.run('deploy',{BROKEN:'probe'})
  assert.equal(result.status,1,result.stderr)
  await f.saved()
  assert(!existsSync(f.next))
  assert(existsSync(join(f.current,'node_modules/@deepseek-ai/dsh/package.json')))
})

test('APK sync reuses the installed core offline and ignores replacement credentials', async t => {
  const f = await fixture(t)
  // Managed installations share immutable core directories between releases.
  const modules = join(f.base, 'cores', 'shared-modules')
  const { rename } = await import('node:fs/promises')
  await rename(join(f.old,'node_modules'), modules)
  await symlink(modules, join(f.old,'node_modules'))
  const result = f.run('sync', {LATEST:'unreachable'})
  assert.equal(result.status, 0, result.stderr)
  assert.equal(await realpath(f.current), f.next)
  assert.equal(await realpath(f.previous), f.old)
  assert.equal(await realpath(join(f.next,'node_modules')), modules)
  assert.equal(await readFile(f.key,'utf8'),'sk-savedKey')
})

test('a switch needs a valid idle session list', async () => {
  const { ensureIdle } = await import('../scripts/manager.mjs')
  await assert.rejects(ensureIdle(async () => ({items:[{}, {running:true}]})), /任务正在运行/)
  await assert.rejects(ensureIdle(async () => null), /无法确认/)
  await ensureIdle(async () => ({items:[{running:false}]}))
})

test('a plugin restart cannot take over an unrelated or missing host', async t => {
  const f = await fixture(t)
  const log = join(f.base, 'web.log')
  await writeFile(log, 'keep this host log')
  for (const pid of [process.pid, 0]) {
    await writeFile(join(f.base, 'pid'), String(pid))
    const result = f.run('restart')
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /未找到受管服务/)
    assert.equal(await readFile(log, 'utf8'), 'keep this host log')
    await f.saved()
  }
})
