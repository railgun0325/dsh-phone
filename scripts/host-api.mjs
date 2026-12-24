// Keep the launch URL out of command arguments, redirects and error text.
export async function connect(port, token) {
  if (!/^\d{1,5}$/.test(String(port)) || !token) throw Error('缺少本机 DSH 登录凭据')
  const origin = 'http://127.0.0.1:' + port
  const auth = await fetch(origin + '/?token=' + encodeURIComponent(token), {
    redirect: 'manual', signal: AbortSignal.timeout(8000)
  })
  const cookie = auth.headers.getSetCookie().find(c => /^dsh-auth-[\w-]+=[^;]/.test(c))?.split(';')[0]
  await auth.body?.cancel()
  if (auth.status !== 303 || !cookie) throw Error('DSH 登录失败 HTTP ' + auth.status)
  return async (method, args, timeout = 20000) => {
    const rpcId = crypto.randomUUID()
    const res = await fetch(origin + '/api/' + method, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: { 'content-type': 'application/json', origin, cookie },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args } })
    })
    if (!res.ok) throw Error(method + ' HTTP ' + res.status)
    const body = await res.json()
    if (body.rpcId !== rpcId || body.result?.ok !== true) {
      throw Error(method + ' 调用失败 · ' + (body.result?.error?.code ?? '响应无效'))
    }
    return body.result.value
  }
}

export async function verifyHost(port, token) {
  const rpc = await connect(port, token)
  const list = await rpc('session/list', { _request: {} })
  if (!Array.isArray(list.items)) throw Error('DSH 会话接口不可用')
  const inventory = await rpc('pluginInventory/list', {})
  const plugin = inventory.entries?.find(entry => entry.moduleName === 'dsh-android-control')
  if (!plugin?.enabled || plugin.fiberPhase !== 'active') {
    throw Error('安卓控制插件未激活 · ' + (plugin?.fiberPhase ?? '未注册'))
  }
  return rpc
}
