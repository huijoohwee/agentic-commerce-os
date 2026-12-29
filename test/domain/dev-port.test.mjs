import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))

/** Runs the dev command until it prints its address or exits, then stops everything it started. */
async function dev(port) {
  const { PORT: _inherited, ...env } = process.env
  const child = spawn(process.execPath, ['scripts/dev.ts'], {
    cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: port === undefined ? env : { ...env, PORT: String(port) },
  })
  let output = ''
  const closed = once(child, 'close')
  try {
    const address = new Promise(resolve => {
      for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
        output += chunk
        const match = output.match(/Open http:\/\/127\.0\.0\.1:(\d+)\//u)
        if (match) resolve(Number(match[1]))
      })
    })
    return { port: await Promise.race([address, closed.then(() => null)]), output }
  } finally {
    try { process.kill(-child.pid, 'SIGTERM') } catch { /* It already exited. */ }
    await closed
  }
}
async function listen() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

test('npm run dev uses PORT when it is set and a fresh port otherwise', { timeout: 60_000 }, async t => {
  const server = await listen(), { port } = server.address()
  t.after(() => server.close())
  const taken = await dev(port)
  assert.equal(taken.port, null)
  assert.match(taken.output, /EADDRINUSE/u, 'a taken port fails instead of moving elsewhere')
  server.close()
  await once(server, 'close')
  assert.equal((await dev(port)).port, port)
  assert.ok((await dev()).port > 0)
})

test('npm run dev refuses an invalid PORT', { timeout: 60_000 }, async () => {
  for (const value of ['', '0', '65536', '80a', '-1']) {
    const refused = await dev(value)
    assert.equal(refused.port, null, value)
    assert.match(refused.output, /local_dev_port_invalid/u, value)
  }
})
