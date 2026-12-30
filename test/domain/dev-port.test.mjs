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
    await stopped(child, closed)
  }
}
/** Waits for everything the command started. A server left behind fails the test instead of holding the whole run. */
async function stopped(child, closed) {
  let leftBehind = false
  const limit = setTimeout(() => { leftBehind = true; process.kill(-child.pid, 'SIGKILL') }, 10_000)
  await closed
  clearTimeout(limit)
  assert.equal(leftBehind, false, 'the server kept running after the dev command was stopped')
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

test('stopping npm run dev while its server starts also stops the server', { timeout: 60_000 }, async () => {
  // Stops only the dev command, at the moment its server exists and nothing has told that server to stop.
  const preload = `data:text/javascript,${encodeURIComponent(`
    import childProcess from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    const { spawn } = childProcess
    childProcess.spawn = (...args) => { const server = spawn(...args); process.kill(process.pid, 'SIGTERM'); return server }
    syncBuiltinESMExports()`)}`
  const child = spawn(process.execPath, ['--import', preload, 'scripts/dev.ts'], {
    cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const closed = once(child, 'close')
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk })
  await stopped(child, closed)
  assert.match(output, /Open http:\/\/127\.0\.0\.1:\d+\//u, 'the command reached the point where it starts its server')
})

test('npm run dev refuses an invalid PORT', { timeout: 60_000 }, async () => {
  for (const value of ['', '0', '65536', '80a', '-1']) {
    const refused = await dev(value)
    assert.equal(refused.port, null, value)
    assert.match(refused.output, /local_dev_port_invalid/u, value)
  }
})
