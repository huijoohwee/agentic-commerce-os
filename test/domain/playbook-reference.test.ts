import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import rows from '../../config/capability-token-map.json' with {type:'json'}
import { playbookOperations, readCapabilityMap } from '../../src/invocation/capability-map.ts'
import { loadPlaybook } from '../../src/domain/playbook-pack.ts'
import { evaluatePlaybook, type Context } from '../../src/domain/playbook-evaluator.ts'
import { referenceFind, referencePriorRead } from '../../src/domain/reference-answer.ts'
import { openReferenceReader } from '../../src/domain/reference-reader.ts'

test('playbook-join records only a KNOWN read in the current host facts and never supplies a seller join', async () => {
  const { descriptor, snapshotText } = JSON.parse(readFileSync(new URL('../fixtures/reference/XA-premises.json', import.meta.url), 'utf8'))
  const reader = openReferenceReader([JSON.stringify(descriptor)], new Map([[descriptor.snapshot.digest, snapshotText]]),
    { maxDescriptorBytes: 32768, maxSnapshotBytes: 65536, maxAnswerBytes: 65536, maxReviewAgeMs: 7 * 86400000 })
  const operations = playbookOperations(readCapabilityMap(rows)!)
  assert.equal(operations.get(referenceFind), 'read')
  const pack = loadPlaybook(readFileSync(new URL('../fixtures/playbook/reference.json', import.meta.url), 'utf8'),
    operations, { maxBytes: 16000, maxRules: 8 })
  const now = Date.parse('2026-11-30T00:00:00Z')
  const context: Context = { nowMs: now, operation: 'commerce.merchant.theme.stage', operationClass: 'stage',
    phase: 'stage', sessionDigest: '1'.repeat(64), operationDigest: '2'.repeat(64), principal: 'host' }
  for (const [id, expected] of [['XA/premises', 'PASS'], ['unadmitted', 'UNKNOWN']]) {
    const answer = await reader.find({ sourceId: id }, now)
    const facts = { sessionDigest: context.sessionDigest, operationDigest: context.operationDigest,
      observedAtMs: now, validUntilMs: now + 1000, priorReadAtMs: referencePriorRead(answer, now) }
    const decision = evaluatePlaybook(pack, context, facts)
    assert.deepEqual(decision.rules.map(r => r.state), [expected, 'UNKNOWN'])
    if (answer.state === 'KNOWN') assert.equal(evaluatePlaybook(pack, { ...context, nowMs: now + 101 }, facts).rules[0]!.state, 'FAIL')
  }
})
