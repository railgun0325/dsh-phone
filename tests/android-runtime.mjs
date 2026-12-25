import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { adapt, readLogin, latestVersion, phoneRegistry } from '../scripts/android-runtime.mjs'

test('Termux accepts only an explicit HTTPS mirror selection in the user config', t => {
  const home = mkdtempSync(join(tmpdir(), 'phone-registry-'))
  t.after(() => rmSync(home, { recursive:true, force:true }))
  const official = 'https://registry.npmjs.org'
  const mirror = 'https://registry.npmmirror.com'
  const set = value => writeFileSync(join(home, '.npmrc'), value)
  assert.equal(phoneRegistry(home), official)
  set('registry = ' + mirror + '/\r\nfund=false')
  assert.equal(phoneRegistry(home), mirror)
  for (const value of ['http://registry.npmmirror.com', mirror + '.invalid/', mirror + '@invalid/',
    mirror + '/other', mirror + '\nregistry=' + official, 'https://another.example']) {
    set('registry=' + value)
    assert.equal(phoneRegistry(home), official)
  }
})

test('upstream changed a publication site: stop the installation', () => {
  assert.throws(() => adapt('none', 'x', 'y', 'store'), /store/)
  assert.equal(adapt('z x', 'x', 'y', 'test'), 'z y')
  assert.equal(adapt('z y', 'x', 'y', 'test'), 'z y')
})
test('only accept the local DSH startup message on the expected port', () => {
  const token = 'a'.repeat(40)
  const line = 'dsh web: http://127.0.0.1:3080/?token=' + token
  assert.equal(readLogin(line + '\n', 3080), token)
  assert.equal(readLogin(line, 3081), undefined)
  assert.equal(readLogin(line.replace('127.0.0.1', 'example.com'), 3080), undefined)
  assert.equal(readLogin('logged ' + line, 3080), undefined)
})
test('npm tag resolution accepts concrete versions only', () => {
  assert.equal(latestVersion('0.3.0-rc.4\n'), '0.3.0-rc.4')
  assert.throws(() => latestVersion('latest'))
  assert.throws(() => latestVersion('../test'))
})
