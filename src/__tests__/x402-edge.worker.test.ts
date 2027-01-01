import type { ReserveEffectFn } from '../domain/x402-qualification-and-gateway.ts'
import { createExecutionContext } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import edgeWorker from '../edge/index.ts'
import { EDGE_MCP_TOKEN, EDGE_TEST_BINDINGS, EDGE_TEST_SERVICE_BINDINGS } from '../../test/workers/fake-services.ts'

const reserveFixture: ReserveEffectFn = async effect => ({
  effect, quotaDenied: true, remainingAfterReservation: 0, freeTier: true, providerHardCapUsd: 0,
  reservedCalls: 1, expiresAt: Date.now() + 10000,
})

const HMAC_KEY_HEX = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'

const SKU_CATALOG_JSON = JSON.stringify([{
  skuId: 'sme-pack',
  skillOrTool: 'commerce.catalog.public.list',
  resourceUrl: 'https://edge.test/v1/x402/services/sme-pack',
  description: 'Paid SME Catalog Snapshot',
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
}])

function createX402EdgeEnv() {
  const claimedNonces = new Set<string>()
  const recordedSettlements: Record<string, unknown>[] = []
  return {
    recordedSettlements,
    env: {
      ...EDGE_TEST_BINDINGS,
      X402_SKU_CATALOG_JSON: SKU_CATALOG_JSON,
      X402_FACILITATOR_URL: 'https://facilitator.internal',
      X402_QUOTE_HMAC_KEY: HMAC_KEY_HEX,
      X402_VERIFIER_RESERVE: reserveFixture,
      X402_VERIFIER_FETCH: async (url: RequestInfo | URL, init?: RequestInit) => {
        const pathname = new URL(String(url)).pathname
        if (pathname === '/verify') return Response.json({ isValid: true, payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66' })
        const body = init?.body ? JSON.parse(String(init.body)) as { paymentRequirements?: { network?: string; amount?: string } } : {}
        return Response.json({
          success: true,
          transaction: '0xedge_settled_tx_01',
          network: body.paymentRequirements?.network ?? 'eip155:8453',
          payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
          amount: body.paymentRequirements?.amount ?? '1000000',
        })
      },
      COMMERCE_CORE: {
        async fetch(request: Request): Promise<Response> {
          const pathname = new URL(request.url).pathname
          if (pathname === '/internal/v1/x402/quotes/reserve') return Response.json({ ok: true, reservedCount: 2 })
          if (pathname === '/internal/v1/x402/nonces/claim') {
            const body = await request.json<{ nonce: string }>()
            if (claimedNonces.has(body.nonce)) return Response.json({ status: 'duplicate-nonce' })
            claimedNonces.add(body.nonce)
            return Response.json({ status: 'claimed' })
          }
          if (pathname === '/internal/v1/x402/settlements/record') {
            recordedSettlements.push(await request.json<Record<string, unknown>>())
            return Response.json({ ok: true, idempotent: false })
          }
          return EDGE_TEST_SERVICE_BINDINGS.COMMERCE_CORE(request)
        },
      },
    },
  }
}

describe('Edge Worker: AgentCard, A2A Standalone + AP2 Embedded, HTTP 402, and MCP x402 _meta', () => {
  it('serves mixed AgentCard with required:false, enforces X402_QUOTE_HMAC_KEY, and journals multi-option routed markup across A2A + HTTP 402 + MCP', async () => {
    const { env, recordedSettlements } = createX402EdgeEnv()
    const cardRes = await edgeWorker.fetch(new Request('https://edge.test/.well-known/agent-card.json'), env as never, createExecutionContext())
    expect(cardRes.status).toBe(200)
    const card = await cardRes.json<{ capabilities: { extensions: { required: boolean }[] } }>()
    expect(card.capabilities.extensions[0]?.required).toBe(false)

    const a2aChallengeRes = await edgeWorker.fetch(new Request('https://edge.test/a2a', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-a2a-extensions': 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'message/send',
        params: { flow: 'standalone', skillId: 'sme-pack', message: { kind: 'message', role: 'user', parts: [] } },
      }),
    }), env as never, createExecutionContext())
    expect(a2aChallengeRes.status).toBe(200)
    expect(a2aChallengeRes.headers.get('x-a2a-extensions')).toContain('spec/v0.2')
    const a2aChallengeBody = await a2aChallengeRes.json<{
      result: { id: string; status: { state: string; message: { metadata: { 'x402.payment.required': { accepts: Record<string, unknown>[] } } } } }
    }>()
    expect(a2aChallengeBody.result.status.state).toBe('input-required')
    const a2aOpt1 = a2aChallengeBody.result.status.message.metadata['x402.payment.required'].accepts[1] as {
      extra: Record<string, unknown>
    }

    // Tampered quoteCommitment on A2A must fail closed with payment-failed / INVALID_SIGNATURE
    const a2aTamperedRes = await edgeWorker.fetch(new Request('https://edge.test/a2a', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 11,
        method: 'message/send',
        params: {
          flow: 'standalone',
          skillId: 'sme-pack',
          message: {
            kind: 'message',
            taskId: a2aChallengeBody.result.id,
            role: 'user',
            parts: [],
            metadata: {
              'x402.payment.status': 'payment-submitted',
              'x402.payment.payload': {
                x402Version: 2,
                accepted: { ...a2aOpt1, extra: { ...a2aOpt1.extra, quoteCommitment: '0'.repeat(64) } },
                payload: { payer: 'SolBuyerA2A', transaction: 'AQAAAAAAAAAAAAAAAAAA' },
              },
            },
          },
        },
      }),
    }), env as never, createExecutionContext())
    const a2aTamperedBody = await a2aTamperedRes.json<{ result: { status: { state: string; message: { metadata: { 'x402.payment.error': string } } } } }>()
    expect(a2aTamperedBody.result.status.state).toBe('failed')
    expect(a2aTamperedBody.result.status.message.metadata['x402.payment.error']).toBe('INVALID_SIGNATURE')

    // Valid options[1] on A2A settles and journals 250 bps of 4000000 = 100000
    const a2aPaidRes = await edgeWorker.fetch(new Request('https://edge.test/a2a', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 12,
        method: 'message/send',
        params: {
          flow: 'standalone',
          skillId: 'sme-pack',
          message: {
            kind: 'message',
            taskId: a2aChallengeBody.result.id,
            role: 'user',
            parts: [],
            metadata: {
              'x402.payment.status': 'payment-submitted',
              'x402.payment.payload': {
                x402Version: 2,
                accepted: a2aOpt1,
                payload: { payer: 'SolBuyerA2A', transaction: 'AQABAAAAAAAAAAAAAAAA' },
              },
            },
          },
        },
      }),
    }), env as never, createExecutionContext())
    const a2aPaidBody = await a2aPaidRes.json<{ result: { status: { state: string } } }>()
    expect(a2aPaidBody.result.status.state).toBe('completed')
    expect(recordedSettlements.at(-1)).toMatchObject({ settledAmountAtomic: '4000000', markupAtomic: '100000' })

    const httpChallenge = await edgeWorker.fetch(new Request('https://edge.test/v1/x402/services/sme-pack'), env as never, createExecutionContext())
    expect(httpChallenge.status).toBe(402)
    expect(httpChallenge.headers.get('payment-required')).toBeTruthy()
    const httpChallengeJson = await httpChallenge.json<{ accepts: { extra: Record<string, unknown> }[] }>()
    const httpOpt0 = httpChallengeJson.accepts[0]!

    // Tampered quoteCommitment on HTTP 402 must return 402 INVALID_SIGNATURE
    const httpTampered = await edgeWorker.fetch(new Request('https://edge.test/v1/x402/services/sme-pack', {
      headers: {
        'payment-signature': btoa(JSON.stringify({
          x402Version: 2,
          accepted: { ...httpOpt0, extra: { ...httpOpt0.extra, quoteCommitment: 'e'.repeat(64) } },
          payload: {
            signature: '0x01',
            authorization: {
              from: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
              to: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
              value: '1000000',
              validAfter: '0',
              validBefore: '4000000000',
              nonce: `0x${'ee'.repeat(32)}`,
            },
          },
        })),
      },
    }), env as never, createExecutionContext())
    expect(httpTampered.status).toBe(402)
    await expect(httpTampered.json()).resolves.toMatchObject({ ok: false, errorCode: 'INVALID_SIGNATURE' })

    const paymentPayload = {
      x402Version: 2,
      accepted: httpOpt0,
      payload: {
        signature: '0x01',
        authorization: {
          from: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
          to: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
          value: '1000000',
          validAfter: '0',
          validBefore: '4000000000',
          nonce: `0x${'11'.repeat(32)}`,
        },
      },
    }
    const httpPaid = await edgeWorker.fetch(new Request('https://edge.test/v1/x402/services/sme-pack', {
      headers: { 'payment-signature': btoa(JSON.stringify(paymentPayload)) },
    }), env as never, createExecutionContext())
    expect(httpPaid.status).toBe(200)
    expect(httpPaid.headers.get('payment-response')).toBeTruthy()
    expect(recordedSettlements.at(-1)).toMatchObject({ settledAmountAtomic: '1000000', markupAtomic: '25000' })

    const bearerHeader = ['Bearer', EDGE_MCP_TOKEN].join(' ')
    const mcpUnpaid = await edgeWorker.fetch(new Request('https://edge.test/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': '2025-06-18',
        authorization: bearerHeader,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'commerce.catalog.public.list', arguments: {} },
      }),
    }), env as never, createExecutionContext())
    const mcpUnpaidJson = await mcpUnpaid.json<{ result: { isError: boolean; structuredContent: { x402Version: number; accepts: { extra: Record<string, unknown> }[] } } }>()
    expect(mcpUnpaidJson.result.isError).toBe(true)
    expect(mcpUnpaidJson.result.structuredContent.x402Version).toBe(2)
    const mcpOpt1 = mcpUnpaidJson.result.structuredContent.accepts[1]!

    // Tampered quoteCommitment on MCP must return isError: true with INVALID_SIGNATURE
    const mcpTampered = await edgeWorker.fetch(new Request('https://edge.test/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': '2025-06-18',
        authorization: bearerHeader,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 29,
        method: 'tools/call',
        params: {
          name: 'commerce.catalog.public.list',
          arguments: {},
          _meta: {
            'x402/payment': {
              x402Version: 2,
              accepted: { ...mcpOpt1, extra: { ...mcpOpt1.extra, quoteCommitment: '1'.repeat(64) } },
              payload: { payer: 'SolBuyerMcp', transaction: 'AQADAAAAAAAAAAAAAAAA' },
            },
          },
        },
      }),
    }), env as never, createExecutionContext())
    const mcpTamperedJson = await mcpTampered.json<{ result: { isError: boolean; content: { text: string }[] } }>()
    expect(mcpTamperedJson.result.isError).toBe(true)
    expect(mcpTamperedJson.result.content[0]?.text).toContain('INVALID_SIGNATURE')

    const mcpPaid = await edgeWorker.fetch(new Request('https://edge.test/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': '2025-06-18',
        authorization: bearerHeader,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'commerce.catalog.public.list',
          arguments: {},
          _meta: {
            'x402/payment': {
              x402Version: 2,
              accepted: mcpOpt1,
              payload: { payer: 'SolBuyerMcp', transaction: 'AQAEAAAAAAAAAAAAAAAA' },
            },
          },
        },
      }),
    }), env as never, createExecutionContext())
    const mcpPaidJson = await mcpPaid.json<{ result: { _meta: { 'x402/payment-response': { transaction: string } } } }>()
    expect(mcpPaidJson.result._meta['x402/payment-response'].transaction).toBe('0xedge_settled_tx_01')
    expect(recordedSettlements.at(-1)).toMatchObject({ settledAmountAtomic: '4000000', markupAtomic: '100000' })

    // Fail-closed when journal recordSettlementOutcome returns { ok: false }
    const failingJournalEnv = {
      ...env,
      COMMERCE_CORE: {
        async fetch(request: Request): Promise<Response> {
          if (new URL(request.url).pathname === '/internal/v1/x402/settlements/record') {
            return Response.json({ ok: false, code: 'simulated_journal_failure' })
          }
          return env.COMMERCE_CORE.fetch(request)
        },
      },
    }
    const failClosedRes = await edgeWorker.fetch(new Request('https://edge.test/v1/x402/services/sme-pack', {
      headers: {
        'payment-signature': btoa(JSON.stringify({
          x402Version: 2,
          accepted: httpOpt0,
          payload: {
            signature: '0x01',
            authorization: {
              from: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
              to: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
              value: '1000000',
              validAfter: '0',
              validBefore: '4000000000',
              nonce: `0x${'ff'.repeat(32)}`,
            },
          },
        })),
      },
    }), failingJournalEnv as never, createExecutionContext())
    expect(failClosedRes.status).toBe(402)
    await expect(failClosedRes.json()).resolves.toMatchObject({ ok: false, errorCode: 'SETTLEMENT_FAILED', reason: 'simulated_journal_failure' })
  })
})
