import {
  executeMonetizedX402Submission,
  type X402JournalBackend,
} from '../domain/x402-journal-port.ts'
import {
  buildServiceChallengeRequirements,
  readX402SkuCatalog,
  type X402ServiceCapabilitySku,
} from '../domain/x402-price-policy.ts'
import {
  appendA2aSettlementReceipt,
  attachMcpPaymentReceipt,
  buildA2aPaymentRequiredTask,
  buildAgentCardX402Extension,
  buildMcpPaymentRequiredResult,
  canonicalJsonSha256Hex,
  createX402VerifierGateway,
  decodeHttpPaymentSignature,
  encodeHttp402Challenge,
  encodeHttpPaymentResponse,
  extractA2aPaymentSubmission,
  extractMcpPaymentSubmission,
  negotiateA2aX402Header,
} from '../domain/x402-protocol-contract.ts'
import { isHttpFailure, isRecord, jsonResponse, readJsonObject } from '../shared/http'
import type { McpToolCallEnvelope, McpToolInterceptor } from './mcp'
import type { CoreCaller } from './public-routes'

export type X402EdgeEnv = Readonly<{
  X402_SKU_CATALOG_JSON?: string
  X402_FACILITATOR_URL?: string
  X402_VERIFIER_MODE?: 'facilitator' | 'json-rpc' | 'xrpl-rpc'
  X402_QUOTE_HMAC_KEY?: string
  X402_VERIFIER_FETCH?: typeof fetch
}>

export async function handleEdgeX402PublicRoute(input: Readonly<{
  request: Request
  url: URL
  basePath: string
  env: X402EdgeEnv
  requestId: string
  coreCall: CoreCaller
}>): Promise<Response | null> {
  const { request, url, basePath, env, requestId, coreCall } = input
  if (request.method === 'GET' && url.pathname === '/.well-known/agent-card.json') {
    const skus = configuredSkus(env) ?? []
    const cardUrl = `${url.origin}${basePath}/a2a`
    return jsonResponse({
      name: 'agentic-commerce-os',
      description: 'Governed agentic commerce discovery, catalog, and optional x402 service monetization.',
      url: cardUrl,
      version: '0.1.0',
      defaultInputModes: ['application/json', 'text/plain'],
      defaultOutputModes: ['application/json', 'text/plain'],
      capabilities: {
        streaming: false,
        extensions: [buildAgentCardX402Extension({ version: 'v0.2', required: false })],
      },
      skills: [
        { id: 'commerce.catalog.public.list', name: 'Public Agent Catalog', tags: ['free', 'catalog'] },
        ...skus.map(sku => ({ id: sku.skillOrTool, name: sku.description, tags: ['x402', 'paid'] })),
      ],
    })
  }

  if (url.pathname === '/a2a') {
    if (request.method !== 'POST') return jsonResponse({ ok: false, code: 'method_not_allowed' }, 405)
    return handleA2aRpcRequest(request, env, requestId, coreCall)
  }

  const httpServiceMatch = url.pathname.match(/^\/v1\/x402\/services\/([^/]+)$/u)
  if (httpServiceMatch?.[1]) {
    if (request.method !== 'POST' && request.method !== 'GET') {
      return jsonResponse({ ok: false, code: 'method_not_allowed' }, 405)
    }
    return handleHttp402ServiceRequest(request, decodeURIComponent(httpServiceMatch[1]), env, requestId, coreCall)
  }

  return null
}

export function createEdgeMcpX402Interceptor(
  env: X402EdgeEnv,
  requestId: string,
  coreCall: CoreCaller,
): McpToolInterceptor | undefined {
  const skus = configuredSkus(env)
  if (!skus || skus.length === 0) return undefined
  const byTool = new Map(skus.map(sku => [sku.skillOrTool, sku]))
  return async ({ name, arguments: args, meta, execute }) => {
    const sku = byTool.get(name)
    if (!sku) return execute()
    const inputDigest = await canonicalJsonSha256Hex({ tool: name, arguments: args })
    const taskId = `mcp-${sku.skuId}-${inputDigest.slice(0, 16)}`
    const submission = extractMcpPaymentSubmission(meta)
    const built = await buildServiceChallengeRequirements({
      sku,
      taskId,
      quoteIdPrefix: `qt-${taskId}`,
      inputDigest,
      ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
    })
    const journal = createCoreJournalBackend(coreCall, requestId)
    if (!submission) {
      await journal.reserveQuotes(built.quotes)
      return buildMcpPaymentRequiredResult(built.challenge) as unknown as McpToolCallEnvelope
    }
    const verifier = configuredVerifier(env)
    if (!verifier) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ ok: false, code: 'x402_facilitator_unconfigured' }) }],
      }
    }
    const outcome = await executeMonetizedX402Submission({
      skuId: sku.skuId,
      agentId: 'edge-mcp-service',
      feeMode: sku.feeMode,
      rateBasisPoints: sku.rateBasisPoints,
      taskId,
      requestDigest: inputDigest,
      offered: built.challenge.accepts,
      submission,
      ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
      journal,
      verifier,
      fulfill: execute,
    })
    if (!outcome.ok) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ ok: false, errorCode: outcome.errorCode, reason: outcome.reason }) }],
      }
    }
    const baseResult = outcome.output ?? { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, state: outcome.state }) }] }
    return attachMcpPaymentReceipt(baseResult, outcome.receipt) as unknown as McpToolCallEnvelope
  }
}

async function handleA2aRpcRequest(
  request: Request,
  env: X402EdgeEnv,
  requestId: string,
  coreCall: CoreCaller,
): Promise<Response> {
  const negotiation = negotiateA2aX402Header(request.headers, { required: false })
  const body = await readJsonObject(request)
  if (isHttpFailure(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32_600, message: 'Invalid A2A JSON-RPC request' } }, {
      status: 400, headers: negotiation.responseHeaders,
    })
  }
  const rpcId = typeof body.id === 'string' || typeof body.id === 'number' ? body.id : null
  const skus = configuredSkus(env)
  if (!skus || skus.length === 0) {
    return Response.json({ jsonrpc: '2.0', id: rpcId, error: { code: -32_001, message: 'x402 SKU catalog unconfigured' } }, {
      status: 503, headers: negotiation.responseHeaders,
    })
  }
  if (body.method !== 'message/send' || !isRecord(body.params) || !isRecord(body.params.message)) {
    return Response.json({ jsonrpc: '2.0', id: rpcId, error: { code: -32_601, message: 'Method not found' } }, {
      status: 400, headers: negotiation.responseHeaders,
    })
  }
  const message = body.params.message
  const skillId = typeof body.params.skillId === 'string' ? body.params.skillId : skus[0]!.skillOrTool
  const sku = skus.find(entry => entry.skillOrTool === skillId || entry.skuId === skillId)
  if (!sku) {
    return Response.json({ jsonrpc: '2.0', id: rpcId, error: { code: -32_602, message: 'Unknown skill' } }, {
      status: 404, headers: negotiation.responseHeaders,
    })
  }
  const inputPayload = isRecord(body.params.input) ? body.params.input : { skillId }
  const inputDigest = await canonicalJsonSha256Hex(inputPayload)
  const taskId = typeof message.taskId === 'string' && message.taskId ? message.taskId : `task-${sku.skuId}-${inputDigest.slice(0, 12)}`
  const flow = body.params.flow === 'embedded' ? 'embedded' : 'standalone'
  const built = await buildServiceChallengeRequirements({
    sku,
    taskId,
    quoteIdPrefix: `qt-${taskId}`,
    inputDigest,
    ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
  })
  const journal = createCoreJournalBackend(coreCall, requestId)
  const metadata = isRecord(message.metadata) ? message.metadata : {}
  const hasSubmission = metadata['x402.payment.status'] === 'payment-submitted' || metadata['x402.payment.status'] === 'payment-rejected'
  if (!hasSubmission) {
    await journal.reserveQuotes(built.quotes)
    const cartMandate = flow === 'embedded'
      ? {
        contents: {
          id: `cart-${taskId}`,
          user_cart_confirmation_required: false,
          payment_request: {
            method_data: [{ supported_methods: 'https://www.x402.org/', data: built.challenge }],
            details: { id: `order-${taskId}`, total: { label: sku.description, amount: { currency: 'USD', value: 0 } } },
          },
          merchant_name: 'agentic-commerce-os',
        },
      }
      : undefined
    const task = buildA2aPaymentRequiredTask({
      taskId,
      messageText: 'Payment is required to execute this skill.',
      challenge: built.challenge,
      flow,
      ...(cartMandate ? { cartMandate } : {}),
    })
    return Response.json({ jsonrpc: '2.0', id: rpcId, result: task }, { headers: negotiation.responseHeaders })
  }

  let parsedSub
  try {
    parsedSub = extractA2aPaymentSubmission(message, { expectedTaskId: taskId })
  } catch {
    return Response.json({ jsonrpc: '2.0', id: rpcId, error: { code: -32_602, message: 'INVALID_SIGNATURE' } }, {
      status: 400, headers: negotiation.responseHeaders,
    })
  }
  if (parsedSub.status === 'payment-rejected' || !parsedSub.payload) {
    return Response.json({
      jsonrpc: '2.0',
      id: rpcId,
      result: { kind: 'task', id: taskId, status: { state: 'canceled' } },
    }, { headers: negotiation.responseHeaders })
  }

  const verifier = configuredVerifier(env)
  if (!verifier) {
    return Response.json({ jsonrpc: '2.0', id: rpcId, error: { code: -32_001, message: 'x402 facilitator unconfigured' } }, {
      status: 503, headers: negotiation.responseHeaders,
    })
  }
  const outcome = await executeMonetizedX402Submission({
    skuId: sku.skuId,
    agentId: 'edge-a2a-service',
    feeMode: sku.feeMode,
    rateBasisPoints: sku.rateBasisPoints,
    taskId,
    requestDigest: inputDigest,
    offered: built.challenge.accepts,
    submission: parsedSub.payload,
    ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
    journal,
    verifier,
    fulfill: async () => Object.freeze({ skuId: sku.skuId, fulfilled: true, inputDigest }),
  })
  const baseTask = buildA2aPaymentRequiredTask({ taskId, messageText: sku.description, challenge: built.challenge, flow })
  if (!outcome.ok) {
    const fallbackNet = parsedSub.payload.accepted?.network ?? parsedSub.payload.network ?? sku.options[0]!.network
    const failedTask = appendA2aSettlementReceipt({
      task: baseTask,
      receipt: outcome.receipt ?? { success: false, transaction: '', network: fallbackNet, errorReason: outcome.reason },
      status: 'payment-failed',
      taskState: 'failed',
      errorCode: outcome.errorCode,
    })
    return Response.json({ jsonrpc: '2.0', id: rpcId, result: failedTask }, { headers: negotiation.responseHeaders })
  }
  const finalTask = appendA2aSettlementReceipt({
    task: baseTask,
    receipt: outcome.receipt,
    status: outcome.state === 'settlement_pending' ? 'payment-verified' : 'payment-completed',
    taskState: outcome.state === 'settlement_pending' ? 'working' : 'completed',
    ...(outcome.output ? { artifacts: [{ artifactId: `out-${taskId}`, parts: [{ kind: 'data', data: outcome.output }] }] } : {}),
  })
  return Response.json({ jsonrpc: '2.0', id: rpcId, result: finalTask }, { headers: negotiation.responseHeaders })
}

async function handleHttp402ServiceRequest(
  request: Request,
  skuId: string,
  env: X402EdgeEnv,
  requestId: string,
  coreCall: CoreCaller,
): Promise<Response> {
  const skus = configuredSkus(env)
  if (!skus) return jsonResponse({ ok: false, code: 'x402_sku_catalog_unconfigured' }, 503)
  const sku = skus.find(entry => entry.skuId === skuId)
  if (!sku) return jsonResponse({ ok: false, code: 'x402_sku_not_found' }, 404)
  const payloadInput = request.method === 'POST' ? await readJsonObject(request) : { skuId }
  if (isHttpFailure(payloadInput)) return jsonResponse(payloadInput, 400)
  const inputDigest = await canonicalJsonSha256Hex(payloadInput)
  const taskId = request.headers.get('idempotency-key') ?? `http402-${sku.skuId}-${inputDigest.slice(0, 12)}`
  const built = await buildServiceChallengeRequirements({
    sku,
    taskId,
    quoteIdPrefix: `qt-${taskId}`,
    inputDigest,
    ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
  })
  const journal = createCoreJournalBackend(coreCall, requestId)
  let decoded
  try {
    decoded = decodeHttpPaymentSignature(request.headers)
  } catch {
    return jsonResponse({ ok: false, errorCode: 'INVALID_SIGNATURE' }, 400)
  }
  if (!decoded) {
    await journal.reserveQuotes(built.quotes)
    const challengeRes = encodeHttp402Challenge(built.challenge, { version: 2 })
    return new Response(challengeRes.body, { status: 402, headers: challengeRes.headers })
  }
  const verifier = configuredVerifier(env)
  if (!verifier) return jsonResponse({ ok: false, code: 'x402_facilitator_unconfigured' }, 503)
  const outcome = await executeMonetizedX402Submission({
    skuId: sku.skuId,
    agentId: 'edge-http402-service',
    feeMode: sku.feeMode,
    rateBasisPoints: sku.rateBasisPoints,
    taskId,
    requestDigest: inputDigest,
    offered: built.challenge.accepts,
    submission: decoded.payload,
    ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
    journal,
    verifier,
    fulfill: async () => Object.freeze({ ok: true, skuId: sku.skuId, state: 'fulfilled', inputDigest }),
  })
  if (!outcome.ok) {
    return jsonResponse({ ok: false, errorCode: outcome.errorCode, reason: outcome.reason }, 402)
  }
  const receiptHeaders = encodeHttpPaymentResponse(outcome.receipt, { version: decoded.version })
  return new Response(JSON.stringify(outcome.output ?? { ok: true, state: outcome.state }), {
    status: outcome.state === 'settlement_pending' ? 202 : 200,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...receiptHeaders },
  })
}

function configuredSkus(env: X402EdgeEnv): readonly X402ServiceCapabilitySku[] | null {
  if (!env.X402_SKU_CATALOG_JSON) return null
  try {
    return readX402SkuCatalog(JSON.parse(env.X402_SKU_CATALOG_JSON) as unknown)
  } catch {
    return null
  }
}

function configuredVerifier(env: X402EdgeEnv) {
  if (!env.X402_FACILITATOR_URL) return null
  return createX402VerifierGateway(
    {
      ...(env.X402_VERIFIER_MODE ? { mode: env.X402_VERIFIER_MODE } : {}),
      endpoint: env.X402_FACILITATOR_URL,
      reserve: async () => Object.freeze({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }),
    },
    env.X402_VERIFIER_FETCH ? { fetchImpl: env.X402_VERIFIER_FETCH } : undefined,
  )
}

function createCoreJournalBackend(coreCall: CoreCaller, requestId: string): X402JournalBackend {
  return {
    async reserveQuotes(quotes) {
      await coreCall('/internal/v1/x402/quotes/reserve', { method: 'POST', body: JSON.stringify({ quotes }) }, requestId)
      return Object.freeze({ ok: true as const, reservedCount: quotes.length })
    },
    async claimSubmissionNonce(claimInput) {
      const res = await coreCall('/internal/v1/x402/nonces/claim', { method: 'POST', body: JSON.stringify(claimInput) }, requestId)
      return res.payload as Awaited<ReturnType<X402JournalBackend['claimSubmissionNonce']>>
    },
    async recordSettlementOutcome(recordInput) {
      const res = await coreCall('/internal/v1/x402/settlements/record', { method: 'POST', body: JSON.stringify(recordInput) }, requestId)
      return res.payload as Awaited<ReturnType<X402JournalBackend['recordSettlementOutcome']>>
    },
    async readAssetPeriod(startInclusiveMs, endExclusiveMs) {
      const res = await coreCall(`/internal/v1/x402/periods?start=${startInclusiveMs}&end=${endExclusiveMs}`, { method: 'GET' }, requestId)
      return res.payload as Awaited<ReturnType<X402JournalBackend['readAssetPeriod']>>
    },
  }
}
