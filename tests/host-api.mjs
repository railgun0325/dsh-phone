import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { verifyHost } from '../scripts/host-api.mjs'
import { mkdtemp, rm, mkdir, symlink, cp, writeFile, copyFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

test('a login page, wrong RPC and inactive plugin cannot pass an update', async t => {
  let mode = 'page'
  const server = createServer(async (req, res) => {
    if (req.url.startsWith('/?token=')) {
      if (mode === 'page') return res.end('login')
      res.writeHead(303, {location:'./', 'set-cookie':'dsh-auth-sample=signed; HttpOnly'})
      return res.end()
    }
    assert.equal(req.headers.cookie, 'dsh-auth-sample=signed')
    assert.equal(req.headers.origin, 'http://' + req.headers.host)
    let body = ''
    for await (const chunk of req) body += chunk
    const {rpcId, method} = JSON.parse(body)
    const value = method === 'session/list' ? {items:[]} : {
      entries:[{moduleName:'dsh-android-control', enabled:true, fiberPhase:mode}]
    }
    res.end(JSON.stringify({rpcId:mode === 'bad-id' ? 'unrelated' : rpcId, result:{ok:true,value}}))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {server.closeAllConnections(); server.close()})
  const check = () => verifyHost(server.address().port, 'test-only')
  await assert.rejects(check(), /登录失败/)
  mode = 'bad-id'
  await assert.rejects(check(), /响应无效/)
  mode = 'failed'
  await assert.rejects(check(), /未激活/)
  mode = 'active'
  assert.equal(typeof await check(), 'function')
})

test('the Android profile gives the upstream workspace controller a private Documents path', async () => {
  const patch = await readFile(new URL('../scripts/cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /- id: workspace-controller\s+name: "@deepseek-ai\/dsh-api-workspace-controller"\s+config:\s+documentsDirectory: \/data\/data\/com\.termux\/files\/home\/Documents\s*$/m)
})

const modules = process.env.DSH_MODULES
test('real DSH web boots a disposable profile, creates a workspace and activates the plugin', {skip:!modules, timeout:120000}, async t => {
  const home = await mkdtemp(join(tmpdir(), 'phone-smoke-'))
  t.after(() => rm(home, {recursive:true, force:true}))
  const rel = join(home, '.dsh-phone/releases/test')
  await mkdir(rel, {recursive:true})
  for (const f of (await readFile(new URL('../scripts/payload.txt', import.meta.url),'utf8')).trim().split(/\r?\n/)) {
    await copyFile(new URL('../scripts/' + f, import.meta.url), join(rel,f))
  }
  await cp(new URL('../plugin', import.meta.url), join(rel,'plugin'), {recursive:true})
  await symlink(resolve(modules),join(rel,'node_modules'))
  await writeFile(join(rel,'mode'),'shizuku')
  const result = spawnSync(process.execPath,['--expose-internals','--input-type=module','-e',
    'import {rehearse} from "./manager.mjs"; await rehearse(process.cwd())'],{
    cwd:rel, env:{PATH:process.env.PATH, HOME:home, TMPDIR:tmpdir()}, encoding:'utf8', timeout:110000
  })
  assert.equal(result.status,0,result.stderr)
})
