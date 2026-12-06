import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { fetchLocalFirst } from '../../src/local-first/worker.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const packagePath = join(root, 'packages/agentic-msme-mcp')
const fixture = readFileSync(join(packagePath, 'demo.json'), 'utf8')
const requestArgs = { sourceId: 'XA/financial-reference', key: 'F1' }
const tool = 'reference.records.find'
const names = ['reference.sources.list', 'reference.source.describe', tool]
const allNames = [...names, 'finance.repayment.scenario']
const run = (file, args, options) => execFileSync(file, args, { encoding: 'utf8', timeout: 30_000,
  stdio: ['ignore', 'pipe', 'pipe'], ...options })
const offlineGuard = `import net from 'node:net';
const refuse = () => { throw new Error('unexpected network access') };
net.Socket.prototype.connect = refuse;
globalThis.fetch = refuse;`
const isolated = { ...process.env, NODE_PATH: '', npm_config_update_notifier: 'false',
  NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(offlineGuard) }

function request(host, name, args) {
  return new Request('http://' + host + '/agentic-commerce-os/services/sme-business-pack/api', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool: name, arguments: args }),
  })
}

async function connect(command, args, options, runChecks) {
  const client = new Client({ name: 'reference-parity-check', version: '1.0.0' })
  try {
    await client.connect(new StdioClientTransport({ command, args, ...options }))
    return await runChecks(client)
  } finally { await client.close() }
}

test('reference package acceptance', { timeout: 90_000 }, async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'msme-pkg-test-'))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const checkoutFree = join(scratch, 'empty')
  mkdirSync(checkoutFree)
  const options = { cwd: checkoutFree, env: { ...isolated, npm_config_cache: join(scratch, 'cache') } }
  const [packed] = JSON.parse(run('npm', ['pack', '--offline', '--json', '--pack-destination', scratch, packagePath], options))
  const tarball = join(scratch, packed.filename)
  let demo
  await t.test('clean-machine (MRD-V8)', () => {
    assert.deepEqual(readdirSync(checkoutFree), [])
    assert.deepEqual(packed.files.map(file => file.path).sort(), ['README.md', 'dist/cli.mjs', 'package.json', 'server.json'])
    assert.ok(packed.files.find(file => file.path === 'dist/cli.mjs').size < 500_000)
    const pkg = JSON.parse(run('tar', ['-xOf', tarball, 'package/package.json'], options))
    for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies'])
      assert.equal(pkg[key], undefined)
    assert.deepEqual(pkg.exports, {})
    const start = (...args) => run('npx', ['--offline', '-y', '--package=' + tarball, 'agentic-msme-mcp', ...args], options)
    demo = JSON.parse(start('read', '--demo'))
    assert.deepEqual(JSON.parse(start()), { sources: [] })
    assert.equal(demo.state, 'KNOWN')
    assert.equal(demo.asOf, '2026-11-01')
    assert.equal(demo.source.licence, 'CC0-1.0')
    assert.equal(demo.rows[0].rate, '1.2300')
    assert.deepEqual(demo.demonstration, { synthetic: true, clock: '2026-11-30T00:00:00.000Z' })
    const id = JSON.parse(start('--version'))
    assert.equal(id.version, pkg.version)
    assert.equal(id.sourceRevision, run('git', ['rev-parse', 'HEAD'], { cwd: root }).trim())
    assert.match(id.readerRevision, /^[0-9a-f]{64}$/)
    assert.throws(() => start('read', '--demo', '--pack', 'irrelevant.json'), /reference_demonstration_cannot_load_packs/)
    assert.throws(() => start('read', 'business.plan.build', '{}'), /reference_tool_unknown/)
    assert.throws(() => start('read', tool, '[]'), /reference_arguments_invalid/)
  })

  await t.test('adapter-parity (MRD-V9)', async () => {
    assert.ok(demo)
    run('tar', ['-xf', tarball], options)
    const call = async client => {
      const result = await client.callTool({ name: tool, arguments: requestArgs })
      assert.equal(result.isError, undefined)
      return result.structuredContent
    }
    const localArgs = [join(root, 'scripts/sme-business-pack-local.mjs'), '--demo']
    const local = await connect(process.execPath, localArgs, options, call)
    assert.deepEqual(local, demo)
    const bin = join(checkoutFree, 'package/dist/cli.mjs')
    const served = await connect(process.execPath, [bin, 'serve', '--demo'], options, async client => {
      assert.deepEqual((await client.listTools()).tools.map(t => t.name), allNames)
      const refused = await client.callTool({ name: 'pack.list', arguments: {} })
      assert.equal(refused.isError, true)
      return call(client)
    })
    assert.deepEqual(served, demo)
    const refOnly = await connect(process.execPath, [bin, 'serve', '--demo', '--profile', 'reference'], options, async client => {
      assert.deepEqual((await client.listTools()).tools.map(t => t.name), names)
      return call(client)
    })
    assert.deepEqual(refOnly, demo)

    const env = { RELEASE_CANDIDATE_SHA: 'local-unreleased', MSME_REFERENCE_DEMO: fixture }
    const response = await fetchLocalFirst(request('127.0.0.1', tool, requestArgs), env)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), demo)
    for (const [hostname, vars] of [['127.0.0.1', { RELEASE_CANDIDATE_SHA: 'local-unreleased' }],
      ['commerce.example', env], ['127.0.0.1', { ...env, RELEASE_CANDIDATE_SHA: 'a'.repeat(40) }]]) {
      const empty = await fetchLocalFirst(request(hostname, names[0], {}), vars)
      assert.deepEqual(await empty.json(), { sources: [] })
    }
  })
})
