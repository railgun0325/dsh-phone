// node --test tests/bridge.mjs   (JDK 17, no Android SDK or device)
// Compile the actual HTTP server and process runner. Fake only the Android
// permission constant and the Shizuku binder. Never execute client commands.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const src = fileURLToPath(new URL('../app/shizuku/java/com/dsh/phone/shizuku/', import.meta.url))
const jdk = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin') : ''

test('Shizuku HTTP bridge', { timeout: 45000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-bridge-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const token = join(dir, 'token')
  await writeFile(token, 'test-only')
  await writeFile(join(dir, 'PackageManager.java'), 'package android.content.pm; public class PackageManager { public static final int PERMISSION_GRANTED = 0; }')
  await writeFile(join(dir, 'Shizuku.java'), String.raw`
    package rikka.shizuku;
    public class Shizuku {
      public static volatile String state = "ready";
      public static boolean pingBinder() { return !state.equals("offline"); }
      public static int checkSelfPermission() { return state.equals("denied") ? -1 : 0; }
      private static Process newProcess(String[] args, String[] env, String cwd) throws Exception {
        return switch (args[2]) {
          case "cat" -> new ProcessBuilder("cat").start();
          case "sleep" -> new ProcessBuilder("sleep", "10").start();
          case "limit" -> new ProcessBuilder("sh", "-c", "yes a | head -c 16777216").start();
          case "overflow" -> new ProcessBuilder("sh", "-c", "yes a | head -c 16777217").start();
          default -> new ProcessBuilder("printf", "%s", args[2]).start();
        };
      }
    }
  `)
  await writeFile(join(dir, 'Harness.java'), `
    package com.dsh.phone.shizuku;
    import java.io.*;
    import java.net.*;
    public class Harness {
      public static void main(String[] args) throws Exception {
        int port;
        try (ServerSocket portPicker = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
          port = portPicker.getLocalPort();
        }
        BridgeHttp server = new BridgeHttp(new File(args[0]), port);
        BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
        for (String state; (state = input.readLine()) != null;) {
          rikka.shizuku.Shizuku.state = state;
          if (state.equals("stop")) server.stop(); else server.start();
          System.out.println(port);
        }
        server.stop();
      }
    }
  `)
  execFileSync(join(jdk, 'javac'), ['-encoding', 'UTF-8', '-d', dir,
    ...['BridgeHttp.java', 'ShizukuExec.java'].map(f => join(src, f)),
    ...['PackageManager.java', 'Shizuku.java', 'Harness.java'].map(f => join(dir, f))])
  const runner = spawn(join(jdk, 'java'), ['-Xmx128m', '-cp', dir, 'com.dsh.phone.shizuku.Harness', token], { stdio: ['pipe', 'pipe', 'inherit'] })
  t.after(() => runner.kill())
  const lines = createInterface({ input: runner.stdout })
  const state = async name => {
    const next = once(lines, 'line')
    runner.stdin.write(name + '\n')
    return (await next)[0]
  }
  const port = await state('ready')
  const url = 'http://127.0.0.1:' + port
  const health = async () => (await fetch(url + '/health')).json()
  for (let n = 0; n < 100; n++) {
    try { if ((await health()).ok) break } catch {}
    await delay(10)
  }
  const exec = async (body, headers) => {
    const res = await fetch(url + '/exec', { method: 'POST', body, headers: { 'x-dsh-token': 'test-only', ...headers } })
    return { status: res.status, ...await res.json() }
  }
  assert.equal((await exec('x', { 'x-dsh-token': 'wrong' })).status, 401)
  assert.equal((await exec('x', { 'x-dsh-start-by-ms': 'broken' })).status, 400)
  assert.equal((await exec('x', { 'x-dsh-start-by-ms': String(Date.now() - 100) })).status, 408)
  assert.equal((await exec('', { 'x-dsh-cmd': 'x', 'x-dsh-start-by-ms': '0' })).status, 408)
  assert.equal((await exec('fresh', { 'x-dsh-start-by-ms': String(Date.now() + 5000) })).stdout, 'fresh')
  const command = '  你好 "手机"\\\n\t第二行 '
  assert.equal((await exec(command)).stdout, command)
  assert.equal((await exec('输入\n', { 'x-dsh-cmd': 'cat' })).stdout, '输入\n')
  assert.equal((await exec(Buffer.from([0xc0, 0xff]))).status, 400)
  assert.equal((await exec('z'.repeat(65537))).status, 413)
  await state('offline')
  assert.equal((await health()).binderReady, false)
  assert.equal((await exec('x')).status, 503)
  await state('denied')
  assert.equal((await health()).permission, false)
  assert.equal((await exec('x')).status, 503)
  await state('ready')
  assert.equal((await exec('sleep', { 'x-dsh-timeout-ms': '100' })).exitCode, -1)
  assert.equal((await exec('limit')).stdout.length, 16 * 1024 * 1024)
  assert.equal((await exec('overflow')).ok, false)
  await state('stop')
  await delay(1100)
  await assert.rejects(health)
  await state('ready')
  await delay(100)
  assert.equal((await health()).ok, true)
})
