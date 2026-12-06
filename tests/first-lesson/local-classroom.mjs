import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { lessonVersion } from '../../src/learning/first-lesson/contract.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const operator = { Authorization: 'Bearer classroom-simulation-operator' }

async function availablePort() {
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise(resolve => socket.close(resolve))
  return port
}

export async function withClassroom(t, options = []) {
  const port = await availablePort()
  const origin = 'http://127.0.0.1:' + port
  const server = spawn(process.execPath, ['worker/local.mjs', '--port', String(port), ...options], {
    cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let diagnostics = ''
  const save = value => { diagnostics = (diagnostics + value).slice(-3600) }
  server.stdout.on('data', save)
  server.stderr.on('data', save)
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode) return
    const done = once(server, 'exit')
    process.kill(-server.pid, 'SIGTERM')
    const guard = setTimeout(() => {
      try { process.kill(-server.pid, 'SIGKILL') } catch (e) { if (e.code !== 'ESRCH') throw e }
    }, 4500)
    try { await done } finally { clearTimeout(guard) }
  })
  async function send(path, { cookie, body, headers } = {}) {
    const response = await fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { Origin: origin, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = await response.json()
    return { status: response.status, json, headers: response.headers }
  }
  const deadline = Date.now() + 60000
  for (;;) {
    if (server.exitCode !== null || server.signalCode || Date.now() > deadline) {
      throw Error('Local simulator failed to start: ' + diagnostics)
    }
    let status
    try { status = await send('/api/lesson/status') } catch { /* local socket or assets starting */ }
    if (status?.json?.available) {
      assert.equal(status.json.mode, 'simulation')
      assert.equal(status.json.lessonVersion, lessonVersion)
      break
    }
    await delay(200)
  }
  async function login(i) {
    const code = 'DEMO-GROUP-' + String(i).padStart(2, '0')
    const r = await send('/api/class/session', { body: { code } })
    assert.ok(r.status >= 200 && r.status < 300)
    const cookie = r.headers.get('Set-Cookie')
    for (const flag of ['; HttpOnly', '; Secure', '; SameSite=Strict', '; Path=/']) assert.ok(cookie.includes(flag))
    return cookie.split(';')[0]
  }
  const audit = async () => {
    const reply = await send('/api/teacher/ledger', { headers: operator })
    assert.equal(reply.status, 200)
    assert.equal(reply.json.mode, 'simulation')
    return reply.json.entries
  }
  assert.deepEqual(await audit(), [], 'every launch must use an isolated ledger')
  return { origin, send, login, audit, coach: (cookie, body) => send('/api/mochi/coach', { cookie, body }) }
}

