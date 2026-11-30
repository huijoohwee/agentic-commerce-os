import { env, runInDurableObject } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { ThemeDeployment, themeActivationMutationIntent, type ActivatedTheme } from '../../src/core/theme-deployment-store'
import { authoringMutationRequestDigest, merchantThemeClaim, type ClaimMutationPermit } from '../../src/domain/authoring-claim-policy'
import { THEME_MANIFEST_DEFAULTS } from '../../src/shared/theme-manifest'
import { activatePreparedTheme } from '../../src/core/theme-deployment'
import { createDecisionJournal, createRecordOnlyObserver } from '../../src/domain/playbook-record'
import { loadPlaybook } from '../../src/domain/playbook-pack'
import shopping from '../fixtures/playbook/shopping.json'

it('binds the reviewed version to the permit and atomically refuses stale concurrent proposals', async () => {
  const stub = env.THEME_DEPLOYMENT.get(env.THEME_DEPLOYMENT.newUniqueId())
  const evidence = await runInDurableObject(stub, async instance => {
    const store = instance as ThemeDeployment
    const now = Date.now(), merchantId = 'reviewed-store'
    const record = (letter: string): ActivatedTheme => ({
      merchantId, manifestDigest: letter.repeat(64), manifest: { ...THEME_MANIFEST_DEFAULTS, merchantId },
      resolvedCatalogScope: [], defaultedFields: [], deployedAtMs: now, deployedAt: new Date(now).toISOString(),
    })
    const a = record('a'), b = record('b'), c = record('c')
    const permit = async (value: ActivatedTheme, expected: string | null, sequence: number): Promise<ClaimMutationPermit> => {
      const binding = merchantThemeClaim(merchantId)
      const requestDigest = await authoringMutationRequestDigest(binding, themeActivationMutationIntent(value, expected))
      return { schema: 'agentic-graph-authoring-mutation-permit/v2',
        mutationId: `mutation:1:${sequence}:${requestDigest.slice(0, 32)}`, operationId: `operation:${requestDigest}`,
        requestDigest, mutationSequence: sequence, semanticScope: binding.semanticScope, claimId: 'claim-review',
        leaseEpoch: 1, leaseExpiresAtMs: now + 60000, fenceRevision: 'review-1', requiredWriteTarget: binding.writeTarget, reservedAtMs: now }
    }
    const create = await store.activate(a, await permit(a, null, 1), null)
    const boundPermit = await permit(b, a.manifestDigest, 2)
    const tampered = await store.activate(b, boundPermit, null)
    const update = await store.activate(b, boundPermit, a.manifestDigest)
    const stale = await store.activate(c, await permit(c, a.manifestDigest, 3), a.manifestDigest)
    const repeat = await store.activate(b, await permit(b, a.manifestDigest, 4), a.manifestDigest)
    return { create, tampered, update, stale, repeat, current: await store.current() }
  })
  expect(evidence.create).toMatchObject({ ok: true, idempotent: false })
  expect(evidence.tampered).toMatchObject({ ok: false, code: 'mutation_request_mismatch' })
  expect(evidence.update).toMatchObject({ ok: true, idempotent: false })
  expect(evidence.stale).toMatchObject({ ok: false, code: 'theme_review_stale' })
  expect(evidence.repeat).toMatchObject({ ok: true, idempotent: true })
  expect(evidence.current.record?.manifestDigest).toBe('b'.repeat(64))
})

it('appends the apply decision while the native store independently refuses a stale base', async () => {
  const merchantId = 'playbook-review-test', now = Date.now()
  const record: ActivatedTheme = { merchantId, manifestDigest: 'b'.repeat(64), manifest: { ...THEME_MANIFEST_DEFAULTS, merchantId },
    resolvedCatalogScope: [], defaultedFields: [], deployedAtMs: now, deployedAt: new Date(now).toISOString() }
  const expected = 'a'.repeat(64), binding = merchantThemeClaim(merchantId)
  const requestDigest = await authoringMutationRequestDigest(binding, themeActivationMutationIntent(record, expected))
  const permit: ClaimMutationPermit = { schema: 'agentic-graph-authoring-mutation-permit/v2',
    mutationId: `mutation:1:1:${requestDigest.slice(0,32)}`, operationId: `operation:${requestDigest}`,
    requestDigest, mutationSequence: 1, semanticScope: binding.semanticScope, claimId: 'playbook-review',
    leaseEpoch: 1, leaseExpiresAtMs: now + 60_000, fenceRevision: 'review-1', requiredWriteTarget: binding.writeTarget, reservedAtMs: now }
  const op = 'commerce.theme.deploy'
  const operations = new Map([[op, 'apply' as const]])
  const pack = loadPlaybook(JSON.stringify({ ...shopping, plays: [], rules: [
    { id: 'base', kind: 'base-match', phase: 'apply', operations: [op], parameters: {} },
  ] }), operations, {maxBytes: 8000, maxRules: 1})
  const log = createDecisionJournal(1)
  const errors: unknown[] = []
  const observer = createRecordOnlyObserver({ operations, pack: () => pack, nowMs: () => now, principal: () => 'host',
    sessionDigest: () => 'c'.repeat(64), facts: c => ({sessionDigest:c.sessionDigest, operationDigest:c.operationDigest,
      observedAtMs:now, validUntilMs:now, reviewedBaseDigest:expected, liveBaseDigest:null, haltFacts:{suspended:false}}),
    append: log.append }, error => errors.push(error))
  const result = await activatePreparedTheme(env as unknown as CoreEnv, {ok:true, record, expectedPreviousManifestDigest:expected}, permit, observer)
  expect(result).toMatchObject({ok:false, code:'theme_review_stale'})
  expect(log.records()).toMatchObject([{operation:op, phase:'apply', native:'FAIL', decision:{outcome:'REVIEW'}}])
  expect(errors).toEqual([])
})
