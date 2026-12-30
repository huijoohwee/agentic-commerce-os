import { previewRevisionHeaders } from 'agentic-os/dev-release'
import { open, readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { podmanRuntimeEnvironment } from './container-runtime.ts'
import { build } from 'esbuild'
import { prepareLocalFirstAssets } from './local-first-release/artifact.mjs'

const args = process.argv.slice(2), pack = args[0] === '--workspace-pack'
// Rehearse a moderator's current decisions locally. Only the public projection goes to stdout.
async function rehearsalPack(path: string) {
  const file = await open(path, 'r')
  try {
    if (!(await file.stat()).isFile()) throw Error('expected_regular_rehearsal_file')
    const bytes = Buffer.alloc(1024001)
    let used = 0
    while (used < bytes.length) {
      const { bytesRead } = await file.read(bytes, used, bytes.length - used)
      if (!bytesRead) break
      used += bytesRead
    }
    if (used === bytes.length) throw Error('transfer_rehearsal_file_over_bound')
    const { records, asOf, revision } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)))
    // @ts-expect-error This browser-safe projection also builds local rehearsal snapshots.
    const { buildRehearsalPack } = await import('../public/local-first/transfer-records.js')
    return await buildRehearsalPack(records, asOf, revision)
  } finally { await file.close() }
}
if (args[0] === '--transfer-snapshot') {
  if (args.length !== 2) throw Error('expected_one_private_rehearsal_file')
  console.log(JSON.stringify(await rehearsalPack(args[1]!), null, 2))
  process.exit(0)
}
const localFlags = args[0] === '--local-first' ? args.slice(1) : args
const demos = new Map([
  ['--reference-demo', '../packages/agentic-msme-mcp/demo.json'],
  ['--transfer-demo', '../config/transfer-rehearsal.json'],
])
const fixture = demos.get(localFlags[0] ?? '')
const local = !args.length || args[0] === '--local-first' || fixture !== undefined
const privateRehearsal = localFlags[0] === '--transfer-demo' && localFlags.length === 2 && !localFlags[1]!.startsWith('--')
if (local && localFlags.length !== Number(Boolean(fixture)) && !privateRehearsal || !local && args.some(arg => demos.has(arg)))
  throw Error('local_first_dev_arguments_invalid')
const requestedPort = local ? process.env.PORT : undefined
if (requestedPort !== undefined && (!/^[1-9]\d{0,4}$/u.test(requestedPort) || Number(requestedPort) > 65535)) throw Error('local_dev_port_invalid')
let demoOptions: string[] = []
if (fixture) {
  const data = privateRehearsal ? await rehearsalPack(localFlags[1]!) : JSON.parse(await readFile(new URL(fixture, import.meta.url), 'utf8'))
  const demo = localFlags[0] === '--transfer-demo'
    ? { schema: 'reference.demonstration/v1', synthetic: true, clock: data.descriptor.snapshot.retrievedAt,
      maxReviewAgeMs: 30 * 86400000, pack: data } : data
  demoOptions = ['--var', 'MSME_REFERENCE_DEMO:' + JSON.stringify(demo)]
}
const devRevision = local ? previewRevisionHeaders(process.cwd())['X-Agentic-Dev-Revision'] : undefined
if (local) prepareLocalFirstAssets()
if (pack) {
  if (args.length !== 1) throw Error('workspace_pack_dev_arguments_invalid')
  await build({ entryPoints: ['src/local-host/workspace-pack-host.ts'], bundle: true, platform: 'node',
    format: 'esm', target: 'node22', packages: 'external', outfile: 'node_modules/.cache/workspace-pack/host.mjs' })
}
// A fresh loopback origin prevents a previous offline cache from masking edited assets.
// The closeout check starts this command itself and names its port in PORT; a taken port fails here.
const localPort = local ? await new Promise<number>((resolve, reject) => {
  const server = createServer(); server.once('error', reject);
  server.listen(Number(requestedPort ?? 0), '127.0.0.1', () => {
    const address = server.address();
    if (!address || typeof address === 'string') { server.close(); reject(Error('local_dev_port_unavailable')); return }
    server.close(error => error ? reject(error) : resolve(address.port));
  });
}) : null
// Listen before the address is printed: a stop sent as soon as it appears must also reach the server being started.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { child.kill(signal) })
if (local) console.log('Local-first Dev: isolated loopback origin; use JSON export to retain drafts between sessions.')
if (local) console.log(`Open http://127.0.0.1:${localPort}/agentic-commerce-os/${localFlags[0] === '--transfer-demo' ? '#transfers' : ''}`)
const child = pack ? spawn(process.execPath, ['node_modules/.cache/workspace-pack/host.mjs'], {
  env: { ...process.env, COMMERCE_WORKSPACE_PACK_DEV: '1' }, stdio: 'inherit',
}) : local ? spawn(process.execPath, ['./node_modules/wrangler/bin/wrangler.js', 'dev',
  '-c', 'wrangler.local-first.jsonc', '--local', '--ip', '127.0.0.1', '--port', String(localPort), '--inspector-port', '0',
  ...demoOptions, ...(devRevision ? ['--var', 'ADLC_DEV_REVISION:' + devRevision] : [])],
{ env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false', CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false', WRANGLER_SEND_METRICS: 'false' }, stdio: 'inherit' })
: spawn(process.execPath, ['./node_modules/wrangler/bin/wrangler.js', 'dev',
  '-c', 'wrangler.edge.jsonc', '-c', 'wrangler.core.jsonc', '-c', 'wrangler.dev-provider.jsonc',
  '-c', 'wrangler.sandbox.jsonc', '--env', 'dev', ...args],
{ env: podmanRuntimeEnvironment(), stdio: 'inherit' })
child.once('error', () => { process.exitCode = 1 })
child.once('close', (code, signal) => { process.exitCode = code ?? (signal ? 128 : 1) })
