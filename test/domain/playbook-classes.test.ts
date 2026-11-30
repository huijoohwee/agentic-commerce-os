import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import rows from '../../config/capability-token-map.json' with {type:'json'}
import { browserOperationClasses, playbookOperations, readCapabilityMap } from '../../src/invocation/capability-map.ts'

import { SME_PACK_TOOLS } from '../../src/local-first/sme-reference-tools.ts'

const source=(file:string)=>readFileSync(new URL('../../'+file,import.meta.url),'utf8')
test('operation-classes covers every registered MCP and buyer/merchant WebMCP name exactly once',()=>{
  const map=readCapabilityMap(rows)!, ops=playbookOperations(map)
  const server=source('src/edge/mcp.ts')
  const group=(side:string)=>{
    const block=server.match(new RegExp(side+'_MCP_TOOL_NAMES = Object.freeze\\(\\[([\\s\\S]*?)\\]\\)'))?.[1]
    assert.ok(block)
    return [...block.matchAll(/'(commerce\.[\w.-]+)'/gu)].map(m=>m[1]!)
  }
  const browser=(file:string)=>[...source(file).matchAll(/\bname: '(commerce\.[\w.-]+)'/gu)].map(m=>m[1]!)
  const publicTools=group('PUBLIC'), operator=group('OPERATOR')
  const web=[...browser('src/edge/client/webmcp-tools.ts'),...browser('src/edge/client/merchant.client.js')]
  assert.deepEqual(web.sort(),Object.keys(browserOperationClasses).sort())
  const reference = SME_PACK_TOOLS.filter(tool => tool.name.startsWith('reference.')).map(tool => tool.name)
  const listed=[...publicTools,...operator,...web,...reference]
  assert.deepEqual([...ops.keys()].sort(),listed.sort())
  const writes=[...ops].filter(([,c])=>c==='apply').map(([op])=>op).sort()
  // CPB-Q1 reserves the credentials used by these existing handlers for human-operated hosts.
  assert.deepEqual(writes,['commerce.agent.register','commerce.agent.deregister','commerce.vendor.transition',
    'commerce.theme.deploy','commerce.authoring.claim.acquire','commerce.authoring.claim.release'].sort())
  assert.ok(writes.every(op=>operator.includes(op)))
  assert.equal(ops.get('commerce.authoring.claim.admit'),'read')
  assert.equal(ops.get('commerce.intent.route'),'read')
  const legacy=readCapabilityMap(rows.map(({operationClass: _class,...row})=>row))
  assert.ok(legacy)
  assert.throws(()=>playbookOperations(legacy),/operation_class_invalid/)
  assert.equal(readCapabilityMap([{...rows[0],operationClass:'execute'}]),null)
})
