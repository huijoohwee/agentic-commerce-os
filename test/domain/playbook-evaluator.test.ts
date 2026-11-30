import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { loadPlaybook } from '../../src/domain/playbook-pack.ts'
import { evaluatePlaybook, type Context, type Facts } from '../../src/domain/playbook-evaluator.ts'
import { playbookOperations, readCapabilityMap } from '../../src/invocation/capability-map.ts'
import rows from '../../config/capability-token-map.json' with {type:'json'}

const operations = playbookOperations(readCapabilityMap(rows)!)
const load = (data: unknown) => loadPlaybook(JSON.stringify(data),operations,{maxBytes:16_000,maxRules:8})
const fixture = (id: string) => JSON.parse(readFileSync(new URL('../fixtures/playbook/' + id + '.json', import.meta.url),'utf8'))
const ctx: Context = {operation:'commerce.offer.select',operationClass:'prepare',phase:'stage',nowMs:150,
  principal:'agent',operationDigest:'a'.repeat(64),sessionDigest:'b'.repeat(64)}
const good: Facts = {sessionDigest:ctx.sessionDigest,operationDigest:ctx.operationDigest,observedAtMs:145,validUntilMs:160,
  identifiers:{offer:['offer-a']},sessionIdentifiers:[],readIdentifiers:{catalog:['offer-a']},priorReadAtMs:{catalog:100},
  numbers:{units:2,seats:2,hours:2},changedFields:['headline'],
  sourceJoins:Object.fromEntries(['catalog','fare','service-terms'].map(name=>[name,{sellerRevision:'r1',joinedRevisions:['r1'],complete:true}])),
  openPreparations:{target:0},reviewedBaseDigest:'c'.repeat(64),liveBaseDigest:'c'.repeat(64),
  approval:{operationDigest:ctx.operationDigest,role:'reviewer',atMs:125},haltFacts:{suspended:false}}

test('evaluator-kinds returns PASS, FAIL and UNKNOWN for every kind', () => {
  const all = fixture('shopping')
  const fail: Partial<Facts>[] = [
    {identifiers:{offer:['unseen']}},{priorReadAtMs:{catalog:1}},{numbers:{units:5}},{changedFields:['owner']},
    {sourceJoins:{catalog:{sellerRevision:'r2',joinedRevisions:['r1'],complete:true}}},{openPreparations:{target:1}},
    {liveBaseDigest:'d'.repeat(64)},{approval:{operationDigest:'d'.repeat(64),role:'reviewer',atMs:125}},
  ]
  for (const [index,rule] of all.rules.entries()) {
    const pack = load({...all,rules:[rule]})
    const check = (facts: Facts | null) => evaluatePlaybook(pack,ctx,facts)
    assert.equal(check(good).rules[0]?.state,'PASS',rule.kind)
    assert.equal(check({...good,...fail[index]}).rules[0]?.state,'FAIL',rule.kind)
    assert.equal(check({...good,validUntilMs:149}).rules[0]?.state,'UNKNOWN',rule.kind)
    const missing = {sessionDigest:ctx.sessionDigest,operationDigest:ctx.operationDigest,observedAtMs:145,validUntilMs:160}
    assert.equal(check(missing).rules[0]?.state,'UNKNOWN',rule.kind)
    for (const key of Object.keys(rule.parameters)) {
      const unset = load({...all,rules:[{...rule,parameters:{...rule.parameters,[key]:null}}]})
      assert.equal(evaluatePlaybook(unset,ctx,good).outcome,'REVIEW',rule.kind + '.' + key)
    }
  }
})

test('outcome precedence, phase selection, digest binding and mandatory human host approval', () => {
  const data=fixture('shopping'), pack=load(data)
  const apply: Context={...ctx,operation:'commerce.theme.deploy',operationClass:'apply',phase:'apply',principal:'host'}
  assert.equal(evaluatePlaybook(pack,apply,good).outcome,'PASS')
  assert.equal(evaluatePlaybook(pack,{...apply,principal:'agent'},good).outcome,'FAIL')
  assert.equal(evaluatePlaybook(pack,{...apply,principal:null},good).outcome,'REVIEW')
  assert.equal(evaluatePlaybook(pack,apply,{...good,approval:{...good.approval!,role:'other'}}).outcome,'FAIL')
  assert.equal(evaluatePlaybook(pack,apply,{...good,approval:{...good.approval!,atMs:0}}).outcome,'FAIL')
  assert.equal(evaluatePlaybook(pack,apply,{...good,haltFacts:{}}).outcome,'HALT')
  assert.equal(evaluatePlaybook(pack,apply,{...good,haltFacts:{suspended:true},numbers:{units:10}}).outcome,'HALT')
  assert.equal(evaluatePlaybook(pack,ctx,{...good,numbers:{units:10},priorReadAtMs:{}}).outcome,'FAIL')
  for (const drift of [{sessionDigest:'d'.repeat(64)},{operationDigest:'d'.repeat(64)},{observedAtMs:151}]) {
    assert.equal(evaluatePlaybook(pack,ctx,{...good,...drift}).outcome,'REVIEW')
  }
  assert.equal(evaluatePlaybook(load({...data,approvals:[]}),apply,good).outcome,'REVIEW')
  assert.equal(evaluatePlaybook(null,apply,good).outcome,'REVIEW')
  assert.equal(evaluatePlaybook(null,{...ctx,operation:'commerce.catalog.search',operationClass:'read'},null).outcome,'PASS')
  const limited=load({...data,rules:[{...data.rules[0],phase:'apply'}]})
  assert.equal(evaluatePlaybook(limited,ctx,null).rules.length,0)
})

test('sector-fixtures evaluate with the same unmodified contract and local facts', () => {
  for (const sector of ['shopping','flight','services']) {
    const pack=load(fixture(sector))
    assert.equal(evaluatePlaybook(pack,ctx,good).outcome,sector === 'services' ? 'REVIEW' : 'PASS',sector)
    assert.equal(evaluatePlaybook(pack,ctx,null).outcome,'REVIEW',sector)
    assert.equal(readFileSync(new URL('../../src/domain/playbook-evaluator.ts',import.meta.url),'utf8')
      .includes("'" + sector + "'"),false)
  }
})

