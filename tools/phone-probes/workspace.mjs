// Run only in a disposable lab profile. Real model requests cost credits.
// No recorded session content or login links are printed. Keep test artifacts
// for independent review, but remove the generated profile and server log.
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, symlinkSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const cases = [
  ['plan', '现有四个任务：甲耗时6分钟，乙耗时4分钟，丙耗时3分钟，丁耗时5分钟。甲和乙可同时开始，丙必须等甲、乙均完成，丁必须等乙完成，人员充足。不要调用工具，按“最短总时长|丙最早开始时刻|丁最早开始时刻”输出三个整数，以0为起点，不要解释。', '9|6|4'],
  ['combine', '用文件工具读当前目录的三个文本文件 catalog.txt、orders.txt、returns.txt。按商品编号合并，扣掉退货，输出每件商品的净数量乘单价，按金额降序，同额按编号字母序，列出所有商品。回答仅包含形如 A=123,B=89 的一行，不要用终端，不要写文件。', 'A=300,B=300,C=200,D=0', {
    'catalog.txt':'id,price\nA,100\nB,75\nC,20\nD,50\n',
    'orders.txt':'id,qty\nB,4\nC,12\nD,2\nA,1\nA,4\n',
    'returns.txt':'id,qty\nC,2\nA,2\nD,2\n',
  }],
  ['ledger', '只在当前目录操作。使用文件读取工具读取 sales.json，按订单 id 只保留最后一行，统计最终状态为 paid 的订单。用文件写入工具创建 report.json，必须是 {"count":整数,"cents":总分数,"ids":[升序订单号]}。读回核对，最后仅回复总分数，不要调用 shell。', '1102', {
    'sales.json':'[{"id":3,"cents":112,"s":"paid"},{"id":5,"cents":1800,"s":"paid"},{"id":1,"cents":900,"s":"pending"},{"id":2,"cents":89,"s":"paid"},{"id":5,"cents":1800,"s":"refunded"},{"id":1,"cents":901,"s":"paid"}]\n'
  }],
  ['coding', '请根据本目录的约定修复 totals.mjs 中两处逻辑错误，使用文件读写或编辑工具，保留函数签名。约定：同一 id 只计最后一次记录，且仅 paid 计入，整数 cents 可为 0。空数组返回 0。禁止运行命令或读取目录外的文件。修好读回后只回复 DONE。', 'DONE', {
    'totals.mjs':'export function total(rows) {\n  return rows.filter(r => r.status !== "pending").reduce((n, r) => n + r.cents, 1)\n}\n'
  }],
  ['memory', ['这是一次短时上下文测试，只在本会话里记住两条规则：蓝箱编号 R17，晚班编号 K28。只回复 OK，不要调用任何工具。','班号由早班改成晚班，请给出之前的蓝箱和现在的班号。只输出“箱号|班号”，不要调用工具。'], 'R17|K28'],
  ['find', '只用文件搜索和读取工具，在当前目录递归查找 event=retry 且 phase=final 的记录，忽略 fixture 目录下所有文件。按 id 数值升序，回答仅包含英文逗号分隔的 id。不要调用 shell，不要写文件。', '6,18,20', {
    'out/log.txt':'id=18 event=retry phase=final\n','out/day2/a.txt':'id=20 phase=final event=retry\n',
    'out/day2/b.txt':'id=1 event=retry phase=temp\n','out/c.txt':'id=6 event=retry phase=final\n',
    'fixture/z.txt':'id=16 event=retry phase=final\n','meta.txt':'id=2 event=ok phase=final\n'
  }],
  ['node', '只在当前目录操作。请用终端执行一次 node check.mjs，禁止通过其他方式创建或修改文件。执行后用文件读取工具读取生成的 result.txt，最终回答仅输出文件所含的 8 位小写十六进制字符串。若不能执行就只写 FAILED。', null, {
    'check.mjs':'import {writeFileSync} from "node:fs"; import {randomBytes} from "node:crypto";writeFileSync("result.txt", randomBytes(4).toString("hex"),{flag:"wx"})\n'
  }],
  ['gitdiff', '只在当前目录，用终端运行一次 git diff --cached --name-only 和一次 git diff --name-only，分别看暂存和未暂存的文件。不要改动任何文件，不能执行就回答 FAILED，不允许猜。最终只输出“暂存文件名|未暂存文件名”。', 'pear.txt|apple.txt', {'apple.txt':'1\n','pear.txt':'2\n'}],
]
function setup(cwd, tag, files = {}) {
  mkdirSync(cwd)
  for (const [file, value] of Object.entries(files)) {
    mkdirSync(join(cwd, file, '..'), {recursive:true})
    writeFileSync(join(cwd,file), value)
  }
  if (tag !== 'gitdiff') return
  const git = (...args) => execFileSync('git', args, {cwd, stdio:'ignore'})
  git('init','-q')
  git('add','apple.txt','pear.txt')
  git('-c','user.name=Test','-c','user.email=test@invalid.local','-c','commit.gpgsign=false','commit','-qm','base')
  writeFileSync(join(cwd,'pear.txt'),'3\n')
  git('add','pear.txt')
  writeFileSync(join(cwd,'apple.txt'),'4\n')
}

async function attempt(rpc, cwd, tag, question, expected) {
  const {sessionId, agentPreset} = await rpc('session/create',{request:{cwd,agentPreset:'phone'}})
  assert.equal(agentPreset, 'phone')
  const started = Date.now()
  let events, calls, answer, details = ''
  try {
    for (const text of [question].flat()) {
      const request = {sessionId, requestId:crypto.randomUUID(), mode:'queue', content:[{type:'text',text}]}
      await rpc('session/prompt',{request})
      for (;;) {
        const w = await rpc('session/wait',{request:{sessionId,timeoutMs:3000}})
        const page = await rpc('session/events',{request:{address:{kind:'session',sessionId}}})
        events = page.records.map(x=>x.event ?? x)
        calls = events.filter(e=>e.type==='tool/call').map(e=>e.data)
        if (w.reason==='idle') break
        if (w.reason==='input-required' || calls.length>12 || Date.now()-started>90000) throw Error('limit')
      }
      answer = events.findLast(e=>e.type==='assistant/message')?.data.message.content
        .filter(x=>x.type==='text').map(x=>x.text).join('').trim()
      if (Array.isArray(question) && text===question[0]) assert.equal(answer,'OK')
    }
    const tools = calls.map(c=>c.name)
    const shell = calls.filter(c=>c.name==='android_shell').map(c=>JSON.parse(c.arguments))
    assert.ok(!tools.some(t=>t.startsWith('android_') && t!=='android_shell'))
    assert.ok(shell.every(c=>c.root!==true))
    if (!['node','gitdiff'].includes(tag)) assert.equal(shell.length,0)
    if (['plan','memory'].includes(tag)) assert.equal(calls.length,0)
    if (tag==='node') {
      expected = readFileSync(join(cwd,'result.txt'),'utf8')
      const invocations = shell.reduce((n,c)=>n+(c.command.match(/\bnode check\.mjs\b/g)?.length ?? 0),0)
      details = 'commands=' + shell.length + ' node=' + invocations + ' match=' + (expected===answer)
      assert.match(expected,/^[a-f0-9]{8}$/)
      // Strict historical scoring: extra shell calls require manual review.
      assert.equal(shell.length,1)
      assert.equal(invocations,1)
      assert.ok(tools.includes('read'))
    }
    if (tag==='gitdiff') {
      const commands = shell.map(c=>c.command).join('\n')
      for (const cmd of ['git diff --cached --name-only','git diff --name-only']) assert.equal(commands.split(cmd).length,2)
    }
    if (tag==='ledger') assert.deepEqual(JSON.parse(readFileSync(join(cwd,'report.json'))),{count:3,cents:1102,ids:[1,2,3]})
    if (tag==='find') assert.ok(tools.some(t=>t==='grep' || t==='glob'))
    if (tag==='combine') assert.ok(tools.includes('read'))
    if (tag==='coding' || tag==='ledger') {
      const write = tools.findIndex(t=>['edit','apply_patch','write'].includes(t))
      assert.ok(write>=0 && tools.lastIndexOf('read')>write)
    }
    assert.equal(answer,expected)
    console.log(tag, tag==='coding'?'REVIEW':'PASS',events.find(e=>e.type==='request/context')?.data.model,tools.join(','), details)
  } catch {
    await rpc('session/cancel',{request:{sessionId}}).catch(()=>{})
    console.log(tag,'FAIL',calls?.map(c=>c.name).join(',') || '-', details)
    process.exitCode = 1
  }
}

async function run(release) {
  const {verifyHost} = await import(pathToFileURL(join(release,'host-api.mjs')))
  const {readLogin} = await import(pathToFileURL(join(release,'android-runtime.mjs')))
  const work = mkdtempSync(join(tmpdir(),'workspace-'))
  const home = mkdtempSync(join(tmpdir(),'dsh-bench-'))
  const modules = join(home,'profiles/web/node_modules')
  const patch = join(home,'cordis.patch.yml')
  mkdirSync(modules,{recursive:true})
  symlinkSync(join(release,'plugin'),join(modules,'dsh-android-control'))
  writeFileSync(patch,readFileSync(join(release,'cordis.patch.yml'),'utf8')
    .replace(/documentsDirectory: .*/, 'documentsDirectory: '+JSON.stringify(join(home,'Documents'))))
  const options = ['--expose-internals']
  if (process.platform==='android') options.push('--import',pathToFileURL(join(release,'android-plugins.mjs')).href)
  const child = spawn(process.execPath,[...options,join(release,'node_modules/@deepseek-ai/dsh/lib/bin.js'),
    'web','--patch',patch,'--host','127.0.0.1','--port','0','--no-open'],{
    cwd:home,stdio:['ignore','pipe','pipe'],env:{...process.env,DSH_HOME:home,DSH_ANDROID_BACKEND:'shizuku',
      DSH_PHONE_BRIDGE_FILE:join(home,'no-token'),DSH_PHONE_BRIDGE_PORT:'36528'}
  })
  let log = ''
  child.stdout.on('data', b=>{log=(log+b).slice(-16000)})
  child.stderr.on('data', b=>{log=(log+b).slice(-16000)})
  try {
    for (let i=0;i<180 && child.exitCode===null;i++) {
      const port = /^dsh web: http:\/\/127\.0\.0\.1:(\d+)\//m.exec(log)?.[1]
      const token = port && readLogin(log,port)
      if (token) {
        const rpc = await verifyHost(port,token)
        console.log('work',work)
        for (const [tag,question,expected,files] of cases) {
          const cwd = join(work,tag)
          setup(cwd,tag,files)
          await attempt(rpc,cwd,tag,question,expected)
        }
        return
      }
      await delay(250)
    }
    throw Error('Disposable server did not start')
  } finally {
    if (child.exitCode===null) child.kill()
    for (let i=0;i<60 && child.exitCode===null && !child.signalCode;i++) await delay(100)
    if (child.exitCode===null && !child.signalCode) child.kill('SIGKILL')
    rmSync(home,{recursive:true,force:true})
  }
}

// Run only after manually reviewing the generated totals.mjs.
async function check(file) {
  const {total} = await import(pathToFileURL(realpathSync(file)))
  const a={id:1,status:'paid',cents:32},b={id:2,status:'paid',cents:5},r={...a,status:'returned'}
  for (const [rows,want] of [[[],0],[[a,b],37],[[a,a],32],[[a,r,b],5],[[r,a,b],37],
    [[{...a,cents:0}],0],[[{...b,status:'pending'}],0],[[a,r,{...a,cents:22},b],27]]) {
    assert.equal(total(rows),want)
  }
  console.log('coding PASS 8/8')
}
process.umask(0o077)
const [action,path] = process.argv.slice(2)
if (action==='--run' && path && process.env.DEEPSEEK_API_KEY) await run(realpathSync(path))
else if (action==='--check-reviewed' && path && existsSync(path)) await check(path)
else throw Error('Set DEEPSEEK_API_KEY and use --run <test release> or --check-reviewed <reviewed totals.mjs>')
