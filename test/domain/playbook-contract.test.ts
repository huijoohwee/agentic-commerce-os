import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadPlaybook } from '../../src/domain/playbook-pack.ts'
import { playbookOperations, readCapabilityMap } from '../../src/invocation/capability-map.ts'
import rows from '../../config/capability-token-map.json' with {type:'json'}

const ops = playbookOperations(readCapabilityMap(rows)!)
const text = readFileSync(new URL('../fixtures/playbook/shopping.json', import.meta.url), 'utf8')
const limits = {maxBytes:16000, maxRules:8}
const read = (doc: unknown) => loadPlaybook(JSON.stringify(doc), ops, limits)

test('pack-contract validates each section and refuses malformed, oversized and unbound input', () => {
  const valid = loadPlaybook(text,ops,limits)
  assert.ok(Object.isFrozen(valid.rules[0]!.parameters))
  assert.throws(() => loadPlaybook('{',ops,limits), /invalid_json/)
  assert.throws(() => loadPlaybook(text,ops,{...limits,maxBytes:12}), /invalid_size/)
  assert.throws(() => loadPlaybook(text,ops,{...limits,maxRules:7}), /invalid_rules/)
  const raw = JSON.parse(text)
  const rule = raw.rules[2]
  for (const doc of [
    {...raw, code:true}, {...raw, schema:'v2'}, {...raw, identity:{...raw.identity,asOf:'2026-02-30'}},
    {...raw,sides:{...raw.sides,buyer:{...raw.sides.buyer,unexpected:true}}},
    {...raw,sides:{...raw.sides,buyer:{enabled:'yes',capabilities:{}}}},
    {...raw,plays:[{...raw.plays[0],operations:['commerce.offer.select']}]},
    {...raw,plays:[{...raw.plays[0],operations:['commerce.theme.deploy','commerce.checkout.initiate']}]},
    {...raw,approvals:[{...raw.approvals[0],expiryMs:10}]}, {...raw,halts:['x','x']},
    {...raw,retention:{maxAgeMs:null,categories:[]}},
  ]) assert.throws(() => read(doc), /playbook_invalid_/)
  for (const bad of [
    {...rule,kind:'arbitrary'}, {...rule,operations:['missing']}, {...rule,phase:'always'},
    {...rule,parameters:{...rule.parameters,field:'units'}},
    {...rule,parameters:{...rule.parameters,field:{value:'units',source:''}}},
    {...rule,parameters:{...rule.parameters,maximum:{source:'fixture',value:-10}}},
    {...rule,parameters:{...rule.parameters,script:null}}, {...rule,parameters:{}},
  ]) assert.throws(() => read({...raw,rules:[bad]}), /invalid_rules/)
  assert.throws(() => read({...raw,rules:[rule,rule]}), /invalid_rules/)
  const empty = read({...raw,rules:[{...rule,parameters:{field:null,minimum:null,maximum:null}}],
    sides:{...raw.sides,buyer:{enabled:false,capabilities:{offers:false}}}})
  assert.equal(empty.rules[0]!.parameters.minimum,null)
  assert.equal(empty.sides.buyer.enabled,false)
})

