#!/usr/bin/env node
/**
 * Deterministic `$0` loopback rehearsal for governed `a2a-x402` monetization:
 * AgentCard (`required: false`) -> `402` challenge -> `$0` loopback JSON-RPC `upfront` settlement ->
 * SQLite `X402SettlementJournal` receipt -> signed `'commerce-demand-payment/v2'` attestation.
 */
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import {
  X402_A2A_EXTENSION_URIS,
  decodeHttp402Challenge,
  decodeHttpPaymentResponse,
  encodeHttpPaymentSignature,
} from 'agentic-gateway/connectors/x402-wire'
import { bytesToHex, canonicalJson, xrplTransactionHash } from 'agentic-gateway/connectors/x402-qualification'
import { createDemandEvidenceVerifier, paymentAttestationMessage } from './demand-evidence-verifier.mjs'
import { createSqliteX402Journal } from './durable-fulfillment/x402-sqlite-journal.mjs'
import { executeGovernedOutboundX402Purchase } from '../src/domain/x402-qualification-and-gateway.ts'
import { handleLocalFirstX402 } from '../src/local-first/x402-gate.ts'

const QUOTE_HMAC_KEY = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'
const SIGNED_TX_BLOB = '120000228000000024000000016140000000000f424068400000000000000a'
const PAYER_ACCOUNT = 'rBuyerLoopback11111111111111111111'
const PAYEE_ACCOUNT = 'rMerchantLoopback22222222222222222'
const INVOICE_ID_RAW = 'rehearsal-invoice-a2a-x402-v1'
const FIXED_NOW_MS = 1_765_000_050_000

export async function runA2aX402Rehearsal() {
  const expectedTxHash = await xrplTransactionHash(SIGNED_TX_BLOB)
  const expectedInvoiceHash = createHash('sha256').update(INVOICE_ID_RAW).digest('hex').toUpperCase()
  const rpcMethodsCalled = []

  const rpcServer = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', chunk => { raw += chunk })
    req.on('end', () => {
      const rpc = JSON.parse(raw)
      rpcMethodsCalled.push(rpc.method)
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' })
      if (rpc.method === 'server_info') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { info: { network_id: 1 } } }))
        return
      }
      if (rpc.method === 'tx') {
        res.end(JSON.stringify({
          jsonrpc: '2.0', id: rpc.id,
          result: {
            hash: expectedTxHash, validated: true,
            tx_json: { TransactionType: 'Payment', Account: PAYER_ACCOUNT, Destination: PAYEE_ACCOUNT, Amount: '1000000', InvoiceID: expectedInvoiceHash },
            meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1000000' },
          },
        }))
        return
      }
      res.writeHead(400)
      res.end(JSON.stringify({ error: 'unsupported_rpc_method' }))
    })
  })

  await new Promise((resolve, reject) => {
    rpcServer.once('error', reject)
    rpcServer.listen(0, '127.0.0.1', resolve)
  })
  const address = rpcServer.address()
  const loopbackRpcUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
  const journal = createSqliteX402Journal({ directory: ':memory:' })

  try {
    const pendingRpc = ['server_info', 'tx']
    const resourceUrl = 'http://127.0.0.1/agentic-commerce-os/services/x402/rehearsal-pack'
    const env = {
      X402_SKU_CATALOG_JSON: JSON.stringify([{
        skuId: 'rehearsal-pack', skillOrTool: 'commerce.rehearsal.export', resourceUrl,
        description: 'Zero-cost loopback x402 rehearsal capability', mimeType: 'application/json',
        feeMode: 'direct-first-party', rateBasisPoints: 0,
        options: [{
          scheme: 'exact', network: 'xrpl:1', asset: 'XRP', payTo: PAYEE_ACCOUNT,
          amountAtomic: '1000000', maxTimeoutSeconds: 600, paymentFlow: 'upfront', extra: { invoiceId: INVOICE_ID_RAW },
        }],
      }]),
      X402_FACILITATOR_URL: loopbackRpcUrl,
      X402_VERIFIER_MODE: 'xrpl-rpc',
      X402_VERIFIER_RESERVE: async effect => {
        assert.equal(effect.endpoint, new URL(loopbackRpcUrl).href)
        assert.equal(effect.mode, 'xrpl-rpc')
        assert.equal(effect.operation, pendingRpc.shift())
        return {
          effect, quotaDenied: true, remainingAfterReservation: pendingRpc.length,
          freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 10_000,
        }
      },
      X402_QUOTE_HMAC_KEY: QUOTE_HMAC_KEY,
    }

    const cardRes = await handleLocalFirstX402(new Request('http://127.0.0.1/agentic-commerce-os/.well-known/agent-card.json'), env, journal)
    assert.equal(cardRes?.status, 200)
    const card = await cardRes.json()
    assert.equal(card.capabilities.extensions[0]?.uri, X402_A2A_EXTENSION_URIS.v0_2)
    assert.equal(card.capabilities.extensions[0]?.required, false)

    const sendServiceHttp = async (paymentPayload) => {
      const headers = {
        'content-type': 'application/json', 'idempotency-key': 'idem-rehearsal-0001',
        ...(paymentPayload ? encodeHttpPaymentSignature(paymentPayload, { version: 2 }) : {}),
      }
      const res = await handleLocalFirstX402(new Request(resourceUrl, { method: 'POST', headers, body: JSON.stringify({ rehearsal: true }) }), env, journal)
      assert.ok(res)
      if (res.status === 402) return { type: 'challenge', challenge: decodeHttp402Challenge({ status: 402, headers: res.headers, bodyText: await res.text() }) }
      assert.equal(res.status, 200)
      const receipt = decodeHttpPaymentResponse(res.headers)
      assert.ok(receipt)
      return { type: 'result', receipt, result: await res.json() }
    }

    const signer = {
      async sign({ accepted }) {
        return {
          nonce: expectedTxHash, validBeforeSec: Math.floor(FIXED_NOW_MS / 1_000) + 600,
          payload: { x402Version: 2, accepted, payload: { signedTxBlob: SIGNED_TX_BLOB, txHash: expectedTxHash, account: PAYER_ACCOUNT } },
        }
      },
    }

    const tier0Outcome = await executeGovernedOutboundX402Purchase({ intentKey: 'rehearsal-intent-0n', nowMs: () => FIXED_NOW_MS, sendRequest: sendServiceHttp, signer })
    assert.deepEqual(tier0Outcome, { status: 'denied', code: 'OUTBOUND_SPEND_DISABLED' })
    assert.deepEqual(rpcMethodsCalled, [])

    const edPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
    const ownerPublicJwk = await crypto.subtle.exportKey('jwk', edPair.publicKey)
    const grant = {
      schema: 'agentic-x402-spend-grant/v1', grantId: 'spg-rehearsal-01', ownerSubjectId: 'owner-rehearsal',
      delegateKeyId: 'delegate-rehearsal', userCartConfirmationRequired: false,
      allowedNetworks: ['xrpl:1'], allowedAssets: ['XRP'], allowedPayees: [PAYEE_ACCOUNT],
      maxPerCallAtomic: '2000000', maxWindowAtomic: '10000000', allowUpfrontFlow: true,
      issuedAt: FIXED_NOW_MS - 10_000, expiresAt: FIXED_NOW_MS + 86_400_000,
    }
    const grantSigHex = bytesToHex(new Uint8Array(
      await crypto.subtle.sign({ name: 'Ed25519' }, edPair.privateKey, new TextEncoder().encode(canonicalJson(grant))),
    ))

    const paidOutcome = await executeGovernedOutboundX402Purchase({
      intentKey: 'rehearsal-intent-paid', grant, grantSignatureHex: grantSigHex,
      ownerPublicKey: ownerPublicJwk, nowMs: () => FIXED_NOW_MS, sendRequest: sendServiceHttp, signer,
    })
    assert.equal(paidOutcome.status, 'completed')
    assert.equal(paidOutcome.paid, true)
    assert.equal(paidOutcome.receipt?.transaction, expectedTxHash)
    assert.deepEqual(rpcMethodsCalled, ['server_info', 'tx'])

    const period = await journal.readAssetPeriod(0, Date.now() + 60_000)
    assert.equal(period.ok, true)
    assert.equal(period.lineCount, 1)
    assert.deepEqual(period.totalsByAsset['xrpl:1:XRP'], {
      network: 'xrpl:1', asset: 'XRP', lineCount: 1, settledAmountAtomic: '1000000', summedMarkupAtomic: '0',
    })

    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const demandReceipt = {
      schema: 'agentic-os-demand-evidence/v1', status: 'verified', observedAt: '2026-12-06T00:00:00.000Z',
      provider: 'x402-xrpl-loopback-rehearsal', providerReceipt: expectedTxHash, payer: PAYER_ACCOUNT,
      paidArtifact: 'rehearsal-pack', candidate: { id: 'a2a-x402-rehearsal', claimDigest: `sha256:${'1'.repeat(64)}` },
    }
    const demandContext = {
      candidateId: 'a2a-x402-rehearsal', claimDigest: `sha256:${'1'.repeat(64)}`,
      evidenceDigest: `sha256:${'2'.repeat(64)}`, evaluatedAt: '2026-12-06T00:05:00.000Z',
    }
    const unsignedAttestation = {
      rail: 'x402', receipt: 'x402-rehearsal-rcpt-01', status: 'collected', scheme: 'exact', network: 'xrpl:1',
      asset: 'XRP', amountAtomic: '1000000', payTo: PAYEE_ACCOUNT, payer: PAYER_ACCOUNT, txHash: expectedTxHash,
      acceptanceNote: 'Deterministic $0 loopback JSON-RPC upfront rehearsal',
    }
    const attestationSig = Buffer.from(
      sign(null, paymentAttestationMessage('commerce-x402-rehearsal-verifier', demandReceipt, demandContext, unsignedAttestation), privateKey),
    ).toString('base64')
    const verifyDemand = createDemandEvidenceVerifier({
      verifierId: 'commerce-x402-rehearsal-verifier',
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
      readPaymentAttestation: () => ({ ...unsignedAttestation, signature: attestationSig }),
      readDemandEvidence: () => ({ ok: true, principalsWithTwoOrMoreSettlements: 0, principalIdentityBasis: 'registered-agent-identifier', externalPrincipalDistinction: 'unvalidated', reportedAs: 'capability' }),
    })
    const attestationVerdict = verifyDemand(demandReceipt, demandContext)
    assert.deepEqual(attestationVerdict, { verified: true, verifier: 'commerce-x402-rehearsal-verifier', receipt: 'x402-rehearsal-rcpt-01' })

    return Object.freeze({
      schema: 'commerce.a2a-x402-rehearsal-receipt/v1', ok: true, providerCostUsd: 0,
      agentCardExtensionRequired: card.capabilities.extensions[0].required, defaultZeroSpendDenied: tier0Outcome.code,
      paymentFlow: 'upfront', verifierMode: 'xrpl-rpc', rpcMethodsCalled, network: 'xrpl:1', asset: 'XRP',
      settledAmountAtomic: '1000000', markupAtomic: '0', txHash: expectedTxHash,
      journalLineCount: period.lineCount, demandPaymentV2: attestationVerdict,
    })
  } finally {
    journal.close()
    rpcServer.closeAllConnections?.()
    await new Promise(resolve => rpcServer.close(resolve))
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.stdout.write(`${JSON.stringify(await runA2aX402Rehearsal())}\n`)
}
