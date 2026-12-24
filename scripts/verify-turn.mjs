// --health performs authenticated reads only. A normal check uses API credits.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { readLogin } from './android-runtime.mjs'
import { verifyHost } from './host-api.mjs'

const [port = '3080', cwd = homedir(), prompt = 'Reply with exactly: verify-ok'] = process.argv.slice(2)
const token = readLogin(readFileSync(process.env.DSH_LOG || homedir() + '/.dsh-phone/web.log','utf8'), port)
const rpc = await verifyHost(port, token)
console.log('HEALTH_OK')
if (prompt !== '--health') {
  const { sessionId } = await rpc('session/create', { request: { cwd } })
  const queued = await rpc('session/prompt', {
    request: { sessionId, requestId: crypto.randomUUID(), mode: 'queue', content: [{type:'text', text:prompt}] }
  })
  if (queued?.accepted === false) throw Error('prompt rejected')
  const end = Date.now() + 90000
  while (true) {
    const wait = await rpc('session/wait', {request:{sessionId, timeoutMs:5000}})
    if (wait.reason === 'input-required') throw Error('请在 DSH 确认待处理操作')
    if (wait.reason === 'idle') {
      const page = await rpc('session/events', { request: { address: { kind:'session', sessionId } } })
      const events = page.records.map(record => record.event ?? record)
      const turn = events.findLast(e => e.type === 'turn/end')
      const reason = turn?.data?.reason
      if (reason?.kind === 'error') throw Error(reason.error?.code || '模型请求失败')
      if (turn && wait.output.records.length && !/abort|cancel|interrupt/i.test(reason?.kind ?? '')) {
        console.log('VERIFY_OK session=' + sessionId + ' replies=' + wait.output.records.length)
        break
      }
    }
    if (Date.now() > end) throw Error('90 秒内未收到完整回复')
    await delay(1000)
  }
}
