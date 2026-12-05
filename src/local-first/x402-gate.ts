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
  buildAgentCardX402Extension,
  canonicalJsonSha256Hex,
  createX402VerifierGateway,
  decodeHttpPaymentSignature,
  encodeHttp402Challenge,
  encodeHttpPaymentResponse,
} from '../domain/x402-protocol-contract.ts'
import { PRODUCTION_STOREFRONT_PREFIX } from '../edge/production-prefix.ts'
import { isHttpFailure, readJsonObject } from '../shared/http.ts'

export type LocalFirstX402Env = Readonly<{
  X402_SKU_CATALOG_JSON?: string
  X402_FACILITATOR_URL?: string
  X402_VERIFIER_MODE?: 'facilitator' | 'json-rpc' | 'xrpl-rpc'
  X402_QUOTE_HMAC_KEY?: string
  X402_VERIFIER_FETCH?: typeof fetch
}>

export async function handleLocalFirstX402(
  request: Request,
  env: LocalFirstX402Env,
  journal?: X402JournalBackend,
): Promise<Response | null> {
  const url = new URL(request.url)
  const prefix = PRODUCTION_STOREFRONT_PREFIX
  if (!url.pathname.startsWith(`${prefix}/`)) return null
  const relative = url.pathname.slice(prefix.length)

  if (request.method === 'GET' && relative === '/.well-known/agent-card.json') {
    const skus = readSkus(env) ?? []
    return Response.json({
      name: 'agentic-commerce-os-local-first',
      description: 'Local-first commerce workspace with optional device-hosted x402 service capabilities.',
      url: `${url.origin}${prefix}/a2a`,
      version: '0.1.0',
      defaultInputModes: ['application/json', 'text/plain'],
      defaultOutputModes: ['application/json', 'text/plain'],
      capabilities: {
        streaming: false,
        extensions: [buildAgentCardX402Extension({ version: 'v0.2', required: false })],
      },
      skills: [
        { id: 'commerce.workspace.projects.list', name: 'Local Workspace Projects', tags: ['free', 'local-first'] },
        ...skus.map(sku => ({ id: sku.skillOrTool, name: sku.description, tags: ['x402', 'paid'] })),
      ],
    })
  }

  const match = relative.match(/^\/services\/x402\/([^/]+)$/u)
  if (!match?.[1]) return null
  if (request.method !== 'GET' && request.method !== 'POST') {
    return Response.json({ ok: false, code: 'method_not_allowed' }, { status: 405 })
  }
  const skus = readSkus(env)
  if (!skus) {
    return Response.json({ ok: false, code: 'x402_sku_catalog_unconfigured' }, { status: 503 })
  }
  const skuId = decodeURIComponent(match[1])
  const sku = skus.find(entry => entry.skuId === skuId)
  if (!sku) {
    return Response.json({ ok: false, code: 'x402_sku_not_found' }, { status: 404 })
  }
  const body = request.method === 'POST' ? await readJsonObject(request) : { skuId }
  if (isHttpFailure(body)) {
    return Response.json(body, { status: 400 })
  }
  const inputDigest = await canonicalJsonSha256Hex(body)
  const taskId = request.headers.get('idempotency-key') ?? `lf-x402-${sku.skuId}-${inputDigest.slice(0, 12)}`
  const built = await buildServiceChallengeRequirements({
    sku,
    taskId,
    quoteIdPrefix: `qt-${taskId}`,
    inputDigest,
    ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
  })

  let decoded
  try {
    decoded = decodeHttpPaymentSignature(request.headers)
  } catch {
    return Response.json({ ok: false, errorCode: 'INVALID_SIGNATURE' }, { status: 400 })
  }

  if (!decoded) {
    if (journal) await journal.reserveQuotes(built.quotes)
    const challenge = encodeHttp402Challenge(built.challenge, { version: 2 })
    return new Response(challenge.body, { status: 402, headers: challenge.headers })
  }

  // Browser-only mode without a durable FulfillmentRuntime host refuses real-value settlement.
  if (!journal) {
    return Response.json({ ok: false, code: 'x402_settlement_host_unavailable' }, { status: 503 })
  }
  if (!env.X402_FACILITATOR_URL) {
    return Response.json({ ok: false, code: 'x402_facilitator_unconfigured' }, { status: 503 })
  }
  const verifier = createX402VerifierGateway(
    {
      ...(env.X402_VERIFIER_MODE ? { mode: env.X402_VERIFIER_MODE } : {}),
      endpoint: env.X402_FACILITATOR_URL,
      reserve: async () => Object.freeze({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }),
    },
    env.X402_VERIFIER_FETCH ? { fetchImpl: env.X402_VERIFIER_FETCH } : undefined,
  )
  const outcome = await executeMonetizedX402Submission({
    skuId: sku.skuId,
    agentId: 'local-first-x402-service',
    feeMode: sku.feeMode,
    rateBasisPoints: sku.rateBasisPoints,
    taskId,
    requestDigest: inputDigest,
    offered: built.challenge.accepts,
    submission: decoded.payload,
    ...(env.X402_QUOTE_HMAC_KEY ? { hmacKey: env.X402_QUOTE_HMAC_KEY } : {}),
    journal,
    verifier,
    fulfill: async () => Object.freeze({ ok: true, profile: 'local-first', skuId: sku.skuId, inputDigest }),
  })
  if (!outcome.ok) {
    return Response.json({ ok: false, errorCode: outcome.errorCode, reason: outcome.reason }, { status: 402 })
  }
  const receiptHeaders = encodeHttpPaymentResponse(outcome.receipt, { version: decoded.version })
  return new Response(JSON.stringify(outcome.output ?? { ok: true, state: outcome.state }), {
    status: outcome.state === 'settlement_pending' ? 202 : 200,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...receiptHeaders },
  })
}

function readSkus(env: LocalFirstX402Env): readonly X402ServiceCapabilitySku[] | null {
  if (!env.X402_SKU_CATALOG_JSON) return null
  try {
    return readX402SkuCatalog(JSON.parse(env.X402_SKU_CATALOG_JSON) as unknown)
  } catch {
    return null
  }
}
