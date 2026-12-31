import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { test } from 'node:test'
import { PACK } from '../../public/local-first/sme-pack-business-plan.js'

const index = JSON.parse(readFileSync(new URL(import.meta.resolve('agentic-gateway/references/index.json')), 'utf8'))
const guide = readFileSync(new URL('../../docs/sme-business-pack-codebook-and-data-dictionary.md', import.meta.url), 'utf8')

test('the data dictionary names the guideline files and versions the pack records', () => {
  const section = guide.split('## Canonical guideline alignment\n')[1].split('Support labels describe')[0]
  const listed = [...section.matchAll(/^\| `([^`]+\.md)` \| ([\d.]+) \|/gmu)].map(([, file, version]) => `${file} ${version}`)
  const recorded = PACK.guideline_sources.map(source => {
    const entry = index.entries.find(item => item.id === source.reference_id)
    assert.equal(entry?.version, source.version, source.reference_id)
    return `${basename(entry.path)} ${source.version}`
  })
  assert.deepEqual(listed.sort(), recorded.sort())
})
