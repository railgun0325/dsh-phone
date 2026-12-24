import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../plugin/lib/client.js', import.meta.url), 'utf8')
function mobile() {
  const calls = []
  let plugin, back, cleanup, actions
  const nodes = new Map()
  const document = {
    head: { appendChild() {} },
    createElement: () => ({ dataset: {}, remove() {} }),
    querySelectorAll: selector => Array.from(nodes.entries())
      .filter(([key]) => selector.includes(key)).map(([, value]) => value)
  }
  const window = {
    __ModuleLoader__: { load(p) { plugin = p.factory(() => ({ createElement: (...args) => args })) } },
    addEventListener(_, fn) { back = fn },
    removeEventListener(_, fn) { if (fn === back) back = null }
  }
  runInNewContext(source, { window, document, navigator: { userAgent: '(Android; wv)' }, KeyboardEvent: class {
    constructor(_, params) { this.key = params.key }
  } })
  const ctx = {
    slots: { inject(_, init) { init() }, register(meta, render) { actions = render } },
    effect(effect) { cleanup = effect() },
    layout: {
      toggleSidebar() { calls.push('sidebar') },
      panelInfo: { getSnapshot: () => ({ activePanelId: ctx.panel }) },
      selectPanel(id) { calls.push('panel'); ctx.panel = id }
    },
    get: () => ({ startSession: () => calls.push('home') })
  }
  plugin.apply(ctx)
  function add(key, overrides = {}) {
    nodes.set(key, {
      getClientRects: () => [1], closest: () => null, matches: () => false,
      contains: () => false, dispatchEvent: event => { calls.push(event.key); return true },
      click: () => calls.push(key), getAttribute: () => 'true', ...overrides
    })
  }
  function press() {
    let consumed = false
    back({ preventDefault() { consumed = true } })
    return consumed
  }
  return { calls, add, nodes, press, ctx, cleanup, actions }
}

test('back closes one visible layer per gesture, even when Escape was not cancelled', () => {
  const { calls, add, nodes, press, ctx, cleanup } = mobile()
  add('[role="menu"]')
  add('[data-sidebar-drawer]')
  add('[data-sidebar-right-open]')
  ctx.panel = 'settings'
  add('[data-conversation-tabs]')
  for (const key of ['[role="menu"]', '[data-sidebar-drawer]', '[data-sidebar-right-open]']) {
    assert.ok(press())
    nodes.delete(key)
  }
  assert.ok(press())
  assert.ok(press())
  add('[data-conversation-variant="hero"]')
  add('[role="menu"]', { closest: () => ({ inert: true }) })
  assert.equal(press(), false)
  assert.deepEqual(calls, ['Escape', 'sidebar', '[data-sidebar-right-open]', 'panel', 'home'])
  cleanup()
  assert.throws(press)
})

test('a secondary tab returns to conversation and sidebar links use only the two native actions', () => {
  const { calls, add, press, actions } = mobile()
  add('[data-conversation-tabs]', { getAttribute: () => 'false' })
  assert.ok(press())
  assert.deepEqual(calls, ['[data-conversation-tabs]'])
  assert.deepEqual(actions({wide:true}).slice(2).map(el => el[1].href), ['dsh-phone://manage', 'dsh-phone://refresh'])
})

test('phone actions leave a collapsed rail clear and dismiss the drawer before management', () => {
  const { calls, add, actions } = mobile()
  assert.equal(actions({wide:false}), null)
  add('[data-sidebar-drawer]')
  const link = actions({wide:true})[2]
  link[1].onClick()
  assert.deepEqual(calls, ['sidebar'])
})
