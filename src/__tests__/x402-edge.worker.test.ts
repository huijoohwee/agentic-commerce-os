import { createExecutionContext } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import edgeWorker from '../edge/index.ts'
import { EDGE_MCP_TOKEN, EDGE_TEST_BINDINGS, EDGE_TEST_SERVICE_BINDINGS } from '../../test/workers/fake-services.ts'

const SKU_CATALOG_JSON = JSON.stringify([{
  skuId: 'sme-pack',
  skillOrTool: 'commerce.catalog.public.list',
  resourceUrl: 'https://edge.test/v1/x402/services/sme-pack',
  description: 'Paid SME Catalog Snapshot',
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

function createX402EdgeEnv() {
  const claimedNonces = new Set<string>()
  return {
    ...EDGE_TEST_BINDINGS,
    X402_SKU_CATALOG_JSON: SKU_CATALOG_JSON,
    X402_FACILITATOR_URL: 'https://facilitator.internal',
    X402_VERIFIER_FETCH: async (url: RequestInfo | URL) => {
      const pathname = new URL(String(url)).pathname
      if (pathname === '/verify') return Response.json({ isValid: true, payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66' })
      return Response.json({
        success: true,
        transaction: '0xedge_settled_tx_01',
        network: 'eip155:8453',
        payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
        amount: '1000000',
      })
    },
    COMMERCE_CORE: {
      async fetch(request: Request): Promise<Response> {
        const pathname = new URL(request.url).pathname
        if (pathname === '/internal/v1/x402/quotes/reserve') return Response.json({ ok: true, reservedCount: 1 })
        if (pathname === '/internal/v1/x402/nonces/claim') {
          const body = await request.json<{ nonce: string }>()
          if (claimedNonces.has(body.nonce)) return Response.json({ status: 'duplicate-nonce' })
          claimedNonces.add(body.nonce)
          return Response.json({ status: 'claimed' })
        }
        if (pathname === '/internal/v1/x402/settlements/record') return Response.json({ ok: true, idempotent: false })
        return EDGE_TEST_SERVICE_BINDINGS.COMMERCE_CORE(request)
      },
    },
  }
}

describe('Edge Worker: AgentCard, A2A Standalone + AP2 Embedded, HTTP 402, and MCP x402 _meta', () => {
  it('serves mixed AgentCard with required:false and negotiates A2A + HTTP 402 + MCP _meta end-to-end', async () => {
    const env = createX402EdgeEnv()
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
        params: { flow: 'embedded', skillId: 'sme-pack', message: { kind: 'message', role: 'user', parts: [] } },
      }),
    }), env as never, createExecutionContext())
    expect(a2aChallengeRes.status).toBe(200)
    expect(a2aChallengeRes.headers.get('x-a2a-extensions')).toContain('spec/v0.2')
    const a2aChallengeBody = await a2aChallengeRes.json<{ result: { id: string; status: { state: string } } }>()
    expect(a2aChallengeBody.result.status.state).toBe('input-required')

    const httpChallenge = await edgeWorker.fetch(new Request('https://edge.test/v1/x402/services/sme-pack'), env as never, createExecutionContext())
    expect(httpChallenge.status).toBe(402)
    expect(httpChallenge.headers.get('payment-required')).toBeTruthy()

    const paymentPayload = {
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
          nonce: '0xedge_http_nonce_1',
        },
      },
    }
    const httpPaid = await edgeWorker.fetch(new Request('https://edge.test/v1/x402/services/sme-pack', {
      headers: { 'payment-signature': btoa(JSON.stringify(paymentPayload)) },
    }), env as never, createExecutionContext())
    expect(httpPaid.status).toBe(200)
    expect(httpPaid.headers.get('payment-response')).toBeTruthy()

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
    const mcpUnpaidJson = await mcpUnpaid.json<{ result: { isError: boolean; structuredContent: { x402Version: number } } }>()
    expect(mcpUnpaidJson.result.isError).toBe(true)
    expect(mcpUnpaidJson.result.structuredContent.x402Version).toBe(2)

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
              ...paymentPayload,
              payload: {
                ...paymentPayload.payload,
                authorization: { ...paymentPayload.payload.authorization, nonce: '0xedge_mcp_nonce_1' },
              },
            },
          },
        },
      }),
    }), env as never, createExecutionContext())
    const mcpPaidJson = await mcpPaid.json<{ result: { _meta: { 'x402/payment-response': { transaction: string } } } }>()
    expect(mcpPaidJson.result._meta['x402/payment-response'].transaction).toBe('0xedge_settled_tx_01')
  })
})
