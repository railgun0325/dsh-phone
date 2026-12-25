// Loaded only by the managed Android host. Work on the module source in
// memory so switching APKs never rewrites the shared, rollback-capable core.
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'

const inspectorEntry = '/@deepseek-ai/dsh-experimental-inspector/lib/index.js'
const searchEntry = '/@deepseek-ai/dsh-util-ripgrep/lib/index.js'
// @vscode/ripgrep has no Android ARM64 binary. The DSH search layer still
// owns the search root, arguments, --no-config, cancellation and filtering.
export const rgPath = '/data/data/com.termux/files/usr/bin/rg'

export function resolveSearch(specifier, context, next) {
  const parent = context.parentURL
  if (specifier === '@vscode/ripgrep' && parent?.startsWith('file:') &&
      parent.split('?')[0].endsWith(searchEntry)) {
    if (!existsSync(rgPath)) throw Error('Termux 缺少 ripgrep，请在手机管理中重新部署')
    return { url: import.meta.url, shortCircuit: true }
  }
  return next(specifier, context)
}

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
    resolve: resolveSearch,
    load(url, context, next) {
      const loaded = next(url, context)
      if (loaded.format !== 'module' || loaded.source == null) return loaded
      const source = inspectorWorker(url, loaded.source)
      return source === loaded.source ? loaded : { ...loaded, source }
    }
  })
}
