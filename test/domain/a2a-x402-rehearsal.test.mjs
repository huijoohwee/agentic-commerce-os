import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runA2aX402Rehearsal } from '../../scripts/rehearse-a2a-x402.mjs'

test('zero-cost loopback a2a-x402 rehearsal proves AgentCard, 0n mandate deny, upfront RPC settlement, SQLite journal, and demand-payment/v2', async () => {
  const receipt = await runA2aX402Rehearsal()
  assert.equal(receipt.schema, 'commerce.a2a-x402-rehearsal-receipt/v1')
  assert.equal(receipt.ok, true)
  assert.equal(receipt.providerCostUsd, 0)
  assert.equal(receipt.agentCardExtensionRequired, false)
  assert.equal(receipt.defaultZeroSpendDenied, 'OUTBOUND_SPEND_DISABLED')
  assert.equal(receipt.paymentFlow, 'upfront')
  assert.equal(receipt.verifierMode, 'xrpl-rpc')
  assert.deepEqual(receipt.rpcMethodsCalled, ['server_info', 'tx'])
  assert.equal(receipt.network, 'xrpl:1')
  assert.equal(receipt.asset, 'XRP')
  assert.equal(receipt.settledAmountAtomic, '1000000')
  assert.equal(receipt.markupAtomic, '0')
  assert.match(receipt.txHash, /^[0-9A-F]{64}$/u)
  assert.equal(receipt.journalLineCount, 1)
  assert.deepEqual(receipt.demandPaymentV2, {
    verified: true,
    verifier: 'commerce-x402-rehearsal-verifier',
    receipt: 'x402-rehearsal-rcpt-01',
  })
})
