// Loaded only by the managed Android host. Work on the module source in
// memory so switching APKs never rewrites the shared, rollback-capable core.
import { registerHooks } from 'node:module'

const inspectorEntry = '/@deepseek-ai/dsh-experimental-inspector/lib/index.js'

export function inspectorWorker(url, source) {
  if (!url.startsWith('file:') || !url.split('?')[0].endsWith(inspectorEntry)) return source
  const text = typeof source === 'string' ? source : Buffer.from(source).toString()
  // The inspector explicitly clears execArgv. Its profile bootstrap still
  // needs the same Node loader used by the parent on Android.
  const code = /(transferList:\s*\[boot\.hostSourcePort\],\s*execArgv:\s*)\[\]/
  return text.replace(code, '$1["--expose-internals"]')
}

if (process.platform === 'android') {
  registerHooks({
    load(url, context, next) {
      const loaded = next(url, context)
      if (loaded.format !== 'module' || loaded.source == null) return loaded
      const source = inspectorWorker(url, loaded.source)
      return source === loaded.source ? loaded : { ...loaded, source }
    }
  })
}
