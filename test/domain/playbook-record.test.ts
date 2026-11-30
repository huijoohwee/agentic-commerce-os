import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createDecisionJournal, createRecordOnlyObserver, observeNative, recordDecision, type Host } from '../../src/domain/playbook-record.ts'
import { loadPlaybook } from '../../src/domain/playbook-pack.ts'
import { playbookOperations, readCapabilityMap } from '../../src/invocation/capability-map.ts'
import rows from '../../config/capability-token-map.json' with {type:'json'}

const operations = playbookOperations(readCapabilityMap(rows)!)
const raw = JSON.parse(readFileSync(new URL('../fixtures/playbook/shopping.json',import.meta.url),'utf8'))
const pack = loadPlaybook(JSON.stringify({...raw,rules:[raw.rules[2]]}),operations,{maxBytes:16_000,maxRules:8})
const journal = () => createDecisionJournal(3)
const hostFor = (log: ReturnType<typeof journal>): Host => ({
  operations, pack:()=>pack,sessionDigest:()=>'a'.repeat(64),principal:()=>'agent',nowMs:()=>100,
  facts:c=>({operationDigest:c.operationDigest,sessionDigest:c.sessionDigest,observedAtMs:100,validUntilMs:100,numbers:{units:9}}),
  append:log.append,
})

test('decision-record appends frozen, deterministic, privacy-preserving evidence for each evaluation', async () => {
  const log=journal(), host=hostFor(log)
  const base={operation:'commerce.offer.select',phase:'stage',native:'PASS',payload:{offer:'buyer private words',quantity:1}} as const
  const first=await recordDecision(host,base)
  const second=await recordDecision(host,{...base,payload:{quantity:1,offer:'buyer private words'}})
  assert.equal(first.digest,second.digest)
  assert.equal(first.disagreement,'native_guard_disagreement')
  const changed=await recordDecision(host,{...base,payload:{quantity:2,offer:'buyer private words'}})
  assert.notEqual(changed.operationDigest,first.operationDigest)
  assert.notEqual(changed.digest,first.digest)
  assert.equal(log.records().length,3)
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.decision.rules[0]) && Object.isFrozen(log.records()))
  assert.ok(!JSON.stringify(log.records()).includes('buyer private words'))
  await assert.rejects(recordDecision(host,base),/journal_full/)
  await assert.rejects(recordDecision(host,{...base,operation:'missing'}),/unknown_operation/)
  for (const payload of [{n:NaN},{n:undefined},new Date(0),Array(2)]) {
    await assert.rejects(recordDecision(host,{...base,payload}),/invalid_payload/)
  }
  assert.equal(log.records().length,3)
})

test('native behavior survives disagreement, recorder failure and concurrent journal capacity', async () => {
  const log=createDecisionJournal(1), host=hostFor(log), errors:unknown[]=[]
  const observer=createRecordOnlyObserver(host,e=>{errors.push(e)})
  let calls=0
  const run=()=>observeNative(observer,'commerce.offer.select','stage',{id:1},async()=>{calls++;return {ok:true}})
  assert.deepEqual(await Promise.all([run(),run()]),[{ok:true},{ok:true}])
  assert.equal(calls,2)
  assert.equal(log.records()[0]!.decision.outcome,'FAIL')
  assert.match(String(errors[0]),/journal_full/)
  const error=new Error('original native refusal')
  await assert.rejects(observeNative(observer,'commerce.offer.select','stage',{},async()=>{throw error}), e=>e===error)
  assert.equal(errors.length,2)
})

