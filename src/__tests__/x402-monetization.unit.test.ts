import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createDemandEvidenceVerifier, paymentAttestationMessage } from '../../scripts/demand-evidence-verifier.mjs'
import { createSqliteX402Journal } from '../../scripts/durable-fulfillment/x402-sqlite-journal.mjs'
import { computeAtomicMarkup, readFeeBasisPointsForMode, takeRateConfigurationFailure } from '../core/take-rate.ts'
import { DEFAULT_SELECTION_POLICY, selectAgent } from '../domain/selection-policy.ts'
import { executeMonetizedX402Submission } from '../domain/x402-journal-port.ts'
import { buildServiceChallengeRequirements, readX402SkuCatalog } from '../domain/x402-price-policy.ts'
import {
  admitWebMcpPaymentSubmission,
  appendA2aSettlementReceipt,
  attachMcpPaymentReceipt,
  buildA2aPaymentRequiredTask,
  buildAgentCardX402Extension,
  buildMcpPaymentRequiredResult,
  canonicalJsonSha256Hex,
  createX402VerifierGateway,
  decodeHttpPaymentResponse,
  decodeHttpPaymentSignature,
  encodeHttp402Challenge,
  encodeHttpPaymentResponse,
  extractA2aPaymentChallenge,
  extractA2aPaymentSubmission,
  extractMcpPaymentSubmission,
  negotiateA2aX402Header,
  parseCaip2Network,
  qualifyOutboundSpend,
  qualifyPaymentSubmission,
  selectAcceptableRequirement,
  signQuoteCommitment,
  verifyQuoteCommitment,
  type SpendMandateGrantV1,
} from '../domain/x402-protocol-contract.ts'
import { handleLocalFirstX402 } from '../local-first/x402-gate.ts'

const QUOTE_KEY_HEX = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'
const EXPECTED_INPUT_DIGEST = 'bf40745fc3c0d6031f7e98063d4d5783aec10a93fe25a2a141e2ac365b102703'
const EXPECTED_COMMITMENT_HEX = '6639ff03698f0f576f1efc72ec81edb55b3266988115a696c66efb143a789641'

describe('a2a-x402 protocol vectors, domain fixes, and SQLite journal parity', () => {
  it('matches canonical SHA-256 input digest and HMAC-SHA256 quote commitment bit-for-bit', async () => {
    const inputDigest = await canonicalJsonSha256Hex({ sku: 'sme-pack-v1', locale: 'en-SG' })
    expect(inputDigest).toBe(EXPECTED_INPUT_DIGEST)
    const claims = {
      amount: '1000000',
      asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      expiresAt: 1765000600000,
      inputDigest: EXPECTED_INPUT_DIGEST,
      issuedAt: 1765000000000,
      network: 'eip155:8453',
      payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
      quoteId: 'qt_det_0001',
      resource: 'https://commerce.example/services/sme-pack',
      scheme: 'exact',
      taskId: 'task-det-0001',
    }
    const mac = await signQuoteCommitment(claims, QUOTE_KEY_HEX)
    expect(mac).toBe(EXPECTED_COMMITMENT_HEX)
    await expect(verifyQuoteCommitment(claims, EXPECTED_COMMITMENT_HEX, QUOTE_KEY_HEX)).resolves.toBe(true)
    await expect(verifyQuoteCommitment(claims, '00'.repeat(32), QUOTE_KEY_HEX)).resolves.toBe(false)
  })

  it('verifies Ed25519 SpendMandateGrantV1 across Tier 0 (0n default), Tier 1 (autonomous), and Tier 2 (review)', async () => {
    const publicJwk = { kty: 'OKP', crv: 'Ed25519', x: 'ebVWLo_mVPlAeLES6KmLp5AfhTrmlb7X4OORC60ElmQ' }
    const grant: SpendMandateGrantV1 = {
      schema: 'agentic-x402-spend-grant/v1',
      grantId: 'spg_det_0001',
      ownerSubjectId: 'usr_owner_01',
      delegateKeyId: 'del_agent_01',
      userCartConfirmationRequired: false,
      allowedNetworks: ['eip155:8453', 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'],
      allowedAssets: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
      allowedPayees: ['0x209693Bc6afc0C5328bA36FaF03C514EF312287C', '2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4'],
      maxPerCallAtomic: '2000000',
      maxWindowAtomic: '10000000',
      allowUpfrontFlow: false,
      issuedAt: 1765000000000,
      expiresAt: 1765086400000,
    }
    const sigHex = '7ad079ddbdb95ce989c7d6b4a0947874d1f05eb1b34cb2b2b5bd580a50b9fcac07ec8a2f524ea69f767a4a3be014b38574db0712bf9a8cad79d6b92c6024e409'
    const baseReq = {
      scheme: 'exact',
      network: 'eip155:8453',
      amount: '1000000',
      asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
      maxTimeoutSeconds: 600,
      extra: { paymentFlow: 'authorization' },
    }

    await expect(qualifyOutboundSpend({
      accepted: baseReq,
      callerType: 'direct',
      nowMs: 1765000050000,
      quoteExpiresAtMs: 1765000600000,
      intentKey: 'intent-tier0',
    })).resolves.toEqual({ decision: 'deny', code: 'OUTBOUND_SPEND_DISABLED' })

    await expect(qualifyOutboundSpend({
      accepted: baseReq,
      grant,
      grantSignatureHex: sigHex,
      ownerPublicKey: publicJwk,
      callerType: 'direct',
      nowMs: 1765000050000,
      quoteExpiresAtMs: 1765000600000,
      intentKey: 'intent-tier1',
    })).resolves.toEqual({
      decision: 'allow_autonomous',
      grantId: 'spg_det_0001',
      delegateKeyId: 'del_agent_01',
    })

    await expect(qualifyOutboundSpend({
      accepted: { ...baseReq, amount: '2500000' },
      grant,
      grantSignatureHex: sigHex,
      ownerPublicKey: publicJwk,
      callerType: 'direct',
      nowMs: 1765000050000,
      quoteExpiresAtMs: 1765000600000,
      intentKey: 'intent-tier2',
    })).resolves.toMatchObject({ decision: 'require_human_review', reason: 'exceeds_per_call_cap' })

    expect(selectAcceptableRequirement([
      { ...baseReq, amount: '50000', extra: { paymentFlow: 'upfront' } },
      baseReq,
    ], grant)).toEqual(baseReq)
  })

  it('normalizes Standalone and AP2 v0.2 Embedded A2A flows, HTTP 402 headers, MCP _meta, and WebMCP gates', () => {
    expect(buildAgentCardX402Extension()).toMatchObject({ required: false })
    expect(negotiateA2aX402Header({ 'x-a2a-extensions': 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2' }))
      .toMatchObject({ active: true })
    expect(parseCaip2Network('xrpl:0')).toEqual({ caip2: 'xrpl:0', namespace: 'xrpl', reference: '0' })

    const challenge = {
      x402Version: 2 as const,
      accepts: [{
        scheme: 'exact',
        network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
        amount: '1000000',
        asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        payTo: '2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4',
        maxTimeoutSeconds: 60,
      }],
    }
    const embeddedTask = buildA2aPaymentRequiredTask({
      taskId: 'task-ap2-1',
      messageText: 'Cart requires payment.',
      challenge,
      flow: 'embedded',
      cartMandate: {
        contents: {
          id: 'cart-1',
          payment_request: {
            method_data: [{ supported_methods: 'https://www.x402.org/', data: { 'x402.payment.required': challenge } }],
            details: { total: { amount: { currency: 'USD', value: 1.0 } } },
          },
        },
      },
    })
    const extracted = extractA2aPaymentChallenge(embeddedTask)
    expect(extracted?.flow).toBe('embedded')
    expect(extracted?.challenge.accepts[0]?.amount).toBe('1000000')

    const submitted = extractA2aPaymentSubmission({
      kind: 'message',
      taskId: 'task-ap2-1',
      metadata: { 'x402.payment.status': 'payment-submitted' },
      parts: [{
        kind: 'data',
        data: {
          'ap2.mandates.PaymentMandate': {
            payment_mandate_contents: {
              payment_response: {
                details: {
                  x402Version: 2,
                  accepted: challenge.accepts[0],
                  payload: { transaction: 'AQAAAA==' },
                },
              },
            },
          },
        },
      }],
    })
    expect(submitted.flow).toBe('embedded')
    expect(submitted.payload?.accepted?.amount).toBe('1000000')

    const completedTask = appendA2aSettlementReceipt({
      task: embeddedTask,
      receipt: { success: true, transaction: '5xSolTx', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' },
      status: 'payment-completed',
    })
    expect((completedTask.status as { state: string }).state).toBe('completed')

    const http402 = encodeHttp402Challenge(challenge)
    expect(http402.status).toBe(402)
    expect(http402.headers['payment-required']).toBeTruthy()
    const paymentRes = encodeHttpPaymentResponse({ success: true, transaction: '0xabc', network: 'eip155:8453' })
    expect(decodeHttpPaymentResponse(paymentRes)).toEqual({ success: true, transaction: '0xabc', network: 'eip155:8453' })

    const mcpChallenge = buildMcpPaymentRequiredResult(challenge)
    expect(mcpChallenge.isError).toBe(true)
    expect(extractMcpPaymentSubmission({ 'x402/payment': { x402Version: 2, accepted: challenge.accepts[0], payload: { transaction: 'tx1' } } }))
      .toMatchObject({ x402Version: 2 })
    expect(attachMcpPaymentReceipt({ content: [] }, { success: true, transaction: '0x1', network: 'eip155:8453' })._meta['x402/payment-response'])
      .toMatchObject({ transaction: '0x1' })
    expect(() => admitWebMcpPaymentSubmission({ confirmed: true, store: true })).toThrow('webmcp_credential_storage_forbidden')
    expect(admitWebMcpPaymentSubmission({ confirmed: true })).toEqual({ admitted: true, mode: 'confirmed' })
  })

  it('blocks tier confusion, enforces 0 bps first-party vs 1..1000 bps marketplace, and rejects mixed priceUnits', async () => {
    expect(takeRateConfigurationFailure('0')).toMatchObject({ condition: 'zero' })
    expect(readFeeBasisPointsForMode(0, 'direct-first-party')).toBe(0)
    expect(readFeeBasisPointsForMode(0, 'routed-marketplace')).toBeNull()
    expect(computeAtomicMarkup('1000000000000000000', 0, 'direct-first-party')).toBe('0')
    expect(computeAtomicMarkup('1000000000000000000', 250, 'routed-marketplace')).toBe('25000000000000000')

    expect(selectAgent([
      { agentId: 'usd-agent', attributes: { priceMinor: 100, qualityScore: 80, latencyMs: 50, priceUnit: 'iso4217:USD:2' } },
      { agentId: 'usdc-agent', attributes: { priceMinor: 1_000_000, qualityScore: 80, latencyMs: 50, priceUnit: 'caip19:eip155:8453/erc20:usdc:6' } },
    ], DEFAULT_SELECTION_POLICY)).toBeNull()

    expect(selectAgent([
      { agentId: 'wei-expensive', attributes: { priceMinor: 0, priceAtomic: '2000000000000000000', priceUnit: 'eip155:1/native:18', qualityScore: 80, latencyMs: 50 } },
      { agentId: 'wei-cheap', attributes: { priceMinor: 0, priceAtomic: '1000000000000000000', priceUnit: 'eip155:1/native:18', qualityScore: 80, latencyMs: 50 } },
    ], DEFAULT_SELECTION_POLICY)?.selectedAgentId).toBe('wei-cheap')

    const offered = [
      { scheme: 'exact', network: 'eip155:8453', amount: '3000000', asset: '0xUSDC', payTo: '0xMerchant', maxTimeoutSeconds: 600 },
    ]
    const tierMismatch = await qualifyPaymentSubmission({
      offered,
      submission: {
        x402Version: 2,
        accepted: { scheme: 'exact', network: 'eip155:8453', amount: '1000000', asset: '0xUSDC', payTo: '0xMerchant', maxTimeoutSeconds: 600 },
        payload: { authorization: { from: '0xBuyer', to: '0xMerchant', value: '1000000', validAfter: '0', validBefore: '9999999999', nonce: '0x01' } },
      },
      nowMs: 1_765_000_000_000,
      reserveNonce: async () => true,
    })
    expect(tierMismatch).toEqual({
      ok: false,
      errorCode: 'INVALID_AMOUNT',
      reason: 'submitted payment tuple does not match offered tier amount/asset/payTo',
    })
  })

  it('executes SQLite X402JournalBackend, local-first fail-closed/hosted modes, and commerce-demand-payment/v2', async () => {
    const journal = createSqliteX402Journal({ directory: ':memory:' })
    const skus = readX402SkuCatalog([{
      skuId: 'sme-pack',
      skillOrTool: 'commerce.sme.export',
      resourceUrl: 'https://commerce.example/services/sme-pack',
      description: 'SME Pack Export',
      mimeType: 'application/json',
      feeMode: 'direct-first-party',
      rateBasisPoints: 0,
      options: [{
        scheme: 'exact',
        network: 'eip155:8453',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
        amountAtomic: '1000000',
        maxTimeoutSeconds: 600,
        paymentFlow: 'authorization',
      }],
    }])
    expect(skus).toHaveLength(1)

    const catalogJson = JSON.stringify(skus)
    const challengeRes = await handleLocalFirstX402(
      new Request('https://local.example/agentic-commerce-os/services/x402/sme-pack'),
      { X402_SKU_CATALOG_JSON: catalogJson },
    )
    expect(challengeRes?.status).toBe(402)
    const sigPayload = {
      x402Version: 2,
      accepted: {
        scheme: 'exact',
        network: 'eip155:8453',
        amount: '1000000',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
        maxTimeoutSeconds: 600,
      },
      payload: {
        signature: '0x01',
        authorization: {
          from: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
          to: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
          value: '1000000',
          validAfter: '0',
          validBefore: '4000000000',
          nonce: '0xnonce1',
        },
      },
    }
    const sigHeader = btoa(JSON.stringify(sigPayload))
    expect(decodeHttpPaymentSignature({ 'payment-signature': sigHeader })?.version).toBe(2)

    const browserOnlyRefusal = await handleLocalFirstX402(
      new Request('https://local.example/agentic-commerce-os/services/x402/sme-pack', {
        headers: { 'payment-signature': sigHeader },
      }),
      { X402_SKU_CATALOG_JSON: catalogJson },
    )
    expect(browserOnlyRefusal?.status).toBe(503)

    const hostedOk = await handleLocalFirstX402(
      new Request('https://local.example/agentic-commerce-os/services/x402/sme-pack', {
        headers: { 'payment-signature': sigHeader, 'idempotency-key': 'idem-lf-1' },
      }),
      {
        X402_SKU_CATALOG_JSON: catalogJson,
        X402_FACILITATOR_URL: 'https://facilitator.example',
        X402_VERIFIER_FETCH: async (url) => {
          const path = new URL(String(url)).pathname
          if (path === '/verify') return Response.json({ isValid: true, payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66' })
          return Response.json({ success: true, transaction: '0xtx_settled_1', network: 'eip155:8453', payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66' })
        },
      },
      journal,
    )
    expect(hostedOk?.status).toBe(200)
    expect(hostedOk?.headers.get('payment-response')).toBeTruthy()

    let fulfillCount = 0
    const built = await buildServiceChallengeRequirements({
      sku: skus![0]!,
      taskId: 'pending-task-1',
      quoteIdPrefix: 'qt-p1',
      inputDigest: EXPECTED_INPUT_DIGEST,
      nowMs: 1_765_000_000_000,
    })
    const pendingVerifier = createX402VerifierGateway(
      {
        endpoint: 'https://facilitator.example',
        reserve: async () => ({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }),
      },
      {
        fetchImpl: async (url) => new URL(String(url)).pathname === '/verify'
          ? Response.json({ isValid: true })
          : Response.json({ success: false, errorReason: 'settlement_pending', transaction: '0xpendingtx', network: 'eip155:8453' }),
      },
    )
    const pendingRun = await executeMonetizedX402Submission({
      skuId: 'sme-pack',
      agentId: 'agent-1',
      feeMode: 'direct-first-party',
      rateBasisPoints: 0,
      markupAtomic: '0',
      taskId: 'pending-task-1',
      requestDigest: EXPECTED_INPUT_DIGEST,
      offered: built.challenge.accepts,
      submission: { ...sigPayload, x402Version: 2, payload: { ...sigPayload.payload, authorization: { ...sigPayload.payload.authorization, nonce: '0xpendingnonce' } } },
      nowMs: 1_765_000_000_000,
      journal,
      verifier: pendingVerifier,
      fulfill: async () => { fulfillCount += 1; return { ready: true } },
    })
    expect(pendingRun).toMatchObject({ ok: true, state: 'settlement_pending', replayed: false })
    const replayRun = await executeMonetizedX402Submission({
      skuId: 'sme-pack',
      agentId: 'agent-1',
      feeMode: 'direct-first-party',
      rateBasisPoints: 0,
      markupAtomic: '0',
      taskId: 'pending-task-1',
      requestDigest: EXPECTED_INPUT_DIGEST,
      offered: built.challenge.accepts,
      submission: { ...sigPayload, x402Version: 2, payload: { ...sigPayload.payload, authorization: { ...sigPayload.payload.authorization, nonce: '0xpendingnonce' } } },
      nowMs: 1_765_000_000_000,
      journal,
      verifier: pendingVerifier,
      fulfill: async () => { fulfillCount += 1; return { ready: true } },
    })
    expect(replayRun).toMatchObject({ ok: true, state: 'settlement_pending', replayed: true })
    expect(fulfillCount).toBe(1)

    // Promote settlement_pending -> settled in SQLite journal and verify readAssetPeriod includes it
    const beforePromote = await journal.readAssetPeriod(0, 2_000_000_000_000)
    expect(beforePromote.lineCount).toBe(1) // only hostedOk's settled line so far
    const promoted = await journal.recordSettlementOutcome({
      settlementId: `x402-pending-task-1-${'0xpendingnonce'.slice(0, 24)}`,
      taskId: 'pending-task-1',
      skuId: 'sme-pack',
      agentId: 'agent-1',
      scheme: 'exact',
      network: 'eip155:8453',
      asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
      payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
      nonce: '0xpendingnonce',
      requestDigest: EXPECTED_INPUT_DIGEST,
      settledAmountAtomic: '1000000',
      feeMode: 'direct-first-party',
      appliedRateBasisPoints: 0,
      markupAtomic: '0',
      txHash: '0xpendingtx',
      state: 'settled',
      settleResponse: { success: true, transaction: '0xpendingtx', network: 'eip155:8453' },
      recordedAtMs: 1_765_000_005_000,
    })
    expect(promoted).toEqual({ ok: true, idempotent: false })
    const afterPromote = await journal.readAssetPeriod(0, 2_000_000_000_000)
    expect(afterPromote.lineCount).toBe(2)

    // Live HMAC quote enforcement, cross-SKU replay rejection, and multi-option routed-marketplace markup
    const multiCatalogJson = JSON.stringify([
      {
        skuId: 'sku-alpha',
        skillOrTool: 'commerce.alpha.run',
        resourceUrl: 'https://local.example/agentic-commerce-os/services/x402/sku-alpha',
        description: 'Alpha routed SKU',
        mimeType: 'application/json',
        feeMode: 'routed-marketplace',
        rateBasisPoints: 250,
        options: [
          {
            scheme: 'exact',
            network: 'eip155:8453',
            asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
            payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
            amountAtomic: '1000000',
            maxTimeoutSeconds: 600,
            paymentFlow: 'authorization',
          },
          {
            scheme: 'exact',
            network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
            asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
            payTo: '2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4',
            amountAtomic: '4000000',
            maxTimeoutSeconds: 600,
            paymentFlow: 'authorization',
          },
        ],
      },
      {
        skuId: 'sku-beta',
        skillOrTool: 'commerce.beta.run',
        resourceUrl: 'https://local.example/agentic-commerce-os/services/x402/sku-beta',
        description: 'Beta routed SKU sharing payment tuple',
        mimeType: 'application/json',
        feeMode: 'routed-marketplace',
        rateBasisPoints: 250,
        options: [{
          scheme: 'exact',
          network: 'eip155:8453',
          asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
          payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
          amountAtomic: '1000000',
          maxTimeoutSeconds: 600,
          paymentFlow: 'authorization',
        }],
      },
    ])
    const hmacEnv = {
      X402_SKU_CATALOG_JSON: multiCatalogJson,
      X402_FACILITATOR_URL: 'https://facilitator.example',
      X402_QUOTE_HMAC_KEY: QUOTE_KEY_HEX,
      X402_VERIFIER_FETCH: async (url: RequestInfo | URL) => {
        const path = new URL(String(url)).pathname
        if (path === '/verify') return Response.json({ isValid: true, payer: 'SolPayer111' })
        return Response.json({ success: true, transaction: '5xSolMultiOpt', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', payer: 'SolPayer111' })
      },
    }
    const alphaChallengeRes = await handleLocalFirstX402(
      new Request('https://local.example/agentic-commerce-os/services/x402/sku-alpha', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'idem-hmac-multi' },
        body: JSON.stringify({ run: 1 }),
      }),
      hmacEnv,
      journal,
    )
    expect(alphaChallengeRes?.status).toBe(402)
    const alphaChallenge = await alphaChallengeRes!.json() as { accepts: typeof built.challenge.accepts }
    const opt0 = alphaChallenge.accepts[0]!
    const opt1 = alphaChallenge.accepts[1]!

    // Tampered quoteCommitment must fail closed with 402 INVALID_SIGNATURE
    const tamperedSub = btoa(JSON.stringify({
      x402Version: 2,
      accepted: { ...opt1, extra: { ...opt1.extra, quoteCommitment: 'f'.repeat(64) } },
      payload: { payer: 'SolPayer111', transaction: 'AQAAAA==' },
    }))
    const tamperedRes = await handleLocalFirstX402(
      new Request('https://local.example/agentic-commerce-os/services/x402/sku-alpha', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'idem-hmac-multi', 'payment-signature': tamperedSub },
        body: JSON.stringify({ run: 1 }),
      }),
      hmacEnv,
      journal,
    )
    expect(tamperedRes?.status).toBe(402)
    await expect(tamperedRes!.json()).resolves.toMatchObject({ ok: false, errorCode: 'INVALID_SIGNATURE' })

    // Cross-SKU replay (sku-alpha quote submitted to sku-beta with resource stripped) must fail closed
    const crossSkuSub = btoa(JSON.stringify({
      x402Version: 2,
      accepted: { ...opt0, extra: { quoteId: opt0.extra?.quoteId, issuedAt: opt0.extra?.issuedAt, expiresAt: opt0.extra?.expiresAt, quoteCommitment: opt0.extra?.quoteCommitment } },
      payload: { signature: '0x01', authorization: { from: '0x857b06519E91e3A54538791bDbb0E22373e36b66', to: opt0.payTo, value: opt0.amount, validAfter: '0', validBefore: '4000000000', nonce: '0xcrosssku1' } },
    }))
    const crossSkuRes = await handleLocalFirstX402(
      new Request('https://local.example/agentic-commerce-os/services/x402/sku-beta', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'idem-hmac-multi', 'payment-signature': crossSkuSub },
        body: JSON.stringify({ run: 1 }),
      }),
      hmacEnv,
      journal,
    )
    expect(crossSkuRes?.status).toBe(402)
    await expect(crossSkuRes!.json()).resolves.toMatchObject({ ok: false, errorCode: 'INVALID_SIGNATURE' })

    // Valid options[1] routed-marketplace submission (omitting optional top-level resource) succeeds and journals 250 bps of 4000000 = 100000
    const validOpt1Sub = btoa(JSON.stringify({
      x402Version: 2,
      accepted: opt1,
      payload: { payer: 'SolPayer111', transaction: 'AQAAAA==' },
    }))
    const validOpt1Res = await handleLocalFirstX402(
      new Request('https://local.example/agentic-commerce-os/services/x402/sku-alpha', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'idem-hmac-multi', 'payment-signature': validOpt1Sub },
        body: JSON.stringify({ run: 1 }),
      }),
      hmacEnv,
      journal,
    )
    expect(validOpt1Res?.status).toBe(200)
    const solKey = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
    const finalPeriod = await journal.readAssetPeriod(0, Date.now() + 60_000)
    expect(finalPeriod.totalsByAsset[solKey]).toEqual({
      network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
      asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      lineCount: 1,
      settledAmountAtomic: '4000000',
      summedMarkupAtomic: '100000',
    })
    journal.close()

    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const receipt = {
      schema: 'agentic-os-demand-evidence/v1',
      status: 'verified',
      observedAt: '2026-12-05T12:00:00.000Z',
      provider: 'x402-onchain',
      providerReceipt: '0xtx_settled_1',
      payer: 'Acme Buyer',
      paidArtifact: 'sme-pack-v1',
      candidate: { id: 'feat-x402', claimDigest: `sha256:${'a'.repeat(64)}` },
    }
    const context = {
      candidateId: 'feat-x402',
      claimDigest: `sha256:${'a'.repeat(64)}`,
      evidenceDigest: `sha256:${'b'.repeat(64)}`,
      evaluatedAt: '2026-12-05T13:00:00.000Z',
    }
    const unsignedPayment = {
      rail: 'x402',
      receipt: 'x402-rcpt-1',
      status: 'collected',
      scheme: 'exact',
      network: 'eip155:8453',
      asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      amountAtomic: '1000000',
      payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
      payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
      txHash: '0xtx_settled_1',
      acceptanceNote: 'Settled on Base mainnet',
    }
    const msgBytes = paymentAttestationMessage('commerce-x402-verifier', receipt, context, unsignedPayment)
    const sigB64 = Buffer.from(sign(null, msgBytes, privateKey)).toString('base64')
    const verifyDemand = createDemandEvidenceVerifier({
      verifierId: 'commerce-x402-verifier',
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
      readPaymentAttestation: () => ({ ...unsignedPayment, signature: sigB64 }),
      readDemandEvidence: () => ({
        ok: true,
        principalsWithTwoOrMoreSettlements: 0,
        principalIdentityBasis: 'registered-agent-identifier',
        externalPrincipalDistinction: 'unvalidated',
        reportedAs: 'capability',
      }),
    })
    expect(verifyDemand(receipt, context)).toEqual({
      verified: true,
      verifier: 'commerce-x402-verifier',
      receipt: 'x402-rcpt-1',
    })
  })
})
