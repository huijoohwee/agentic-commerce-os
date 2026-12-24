import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { includeOfflineOwnerAssets, reconcileOwnerAssets } from '../../scripts/local-first-release/reconcile-owner-assets.mjs'

test('offline inventories include owner modules once and reject ambiguous anchors', () => {
  const source = "const files = ['exchange.mjs', 'formula.mjs']"
  const updated = includeOfflineOwnerAssets(source, ['csv.mjs', 'csv.mjs', 'formula.mjs'])
  assert.equal(updated, "const files = ['exchange.mjs', 'csv.mjs', 'formula.mjs']")
  assert.equal(includeOfflineOwnerAssets(updated, ['csv.mjs']), updated)
  assert.throws(() => includeOfflineOwnerAssets('', ['csv.mjs']), /anchor/u)
  assert.throws(() => includeOfflineOwnerAssets(source, ['../other.mjs']), /Invalid/u)
})

test('unregistered paths do not change offline inventories', () => {
  assert.deepEqual(reconcileOwnerAssets(process.cwd(), ['public/local-first/not-enrolled.mjs']), [])
})

test('registered modules enter every offline inventory in one idempotent operation', t => {
  const root = mkdtempSync(join(tmpdir(), 'commerce-owner-assets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const files = ['scripts/local-first-release/artifact.mjs', 'src/local-first/worker.ts', 'public/local-first/sw.js']
  for (const file of files) put(file, "const files = ['exchange.mjs']")
  put('.agentic-os/owner-projections.json', JSON.stringify({
    'public/local-first/csv.mjs': { pin: 'a'.repeat(40) },
  }))
  const paths = ['public/local-first/csv.mjs']
  assert.deepEqual(reconcileOwnerAssets(root, paths), files)
  assert.equal(readFileSync(join(root, files[0]), 'utf8'), "const files = ['exchange.mjs']")
  assert.deepEqual(reconcileOwnerAssets(root, paths, true), files)
  assert.deepEqual(reconcileOwnerAssets(root, paths, true), [])
  for (const file of files) assert.match(readFileSync(join(root, file), 'utf8'), /'csv\.mjs'/u)
})
