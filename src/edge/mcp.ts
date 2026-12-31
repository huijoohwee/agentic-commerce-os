import { isHttpFailure, isRecord, readJsonObject } from '../shared/http'
import {
  readAuthoringClaimHeaders,
  type AuthoringClaimHeaderVerdict,
} from './authoring-headers'
import { capabilityBoundCore } from './capability-authorization'
import { CATALOG_MAX_BYTES, readPublicCatalogArtifact } from '../core/public-catalog.ts'

export const CATALOG_SERVICE_TOOL = 'commerce.catalog.public.list'
export const CATALOG_REQUEST_BYTES = 16_384

const LATEST_MCP_PROTOCOL_VERSION = '2025-11-25'
const SUPPORTED_MCP_PROTOCOL_VERSIONS: readonly string[] = Object.freeze([
  LATEST_MCP_PROTOCOL_VERSION,
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
  '2024-10-07',
])

class McpInvalidParamsError extends Error {
  readonly code = -32_602
}

type JsonSchemaObject = Readonly<{
  type: 'object'
  properties?: Readonly<Record<string, unknown>>
  required?: readonly string[]
  additionalProperties?: boolean
}>

type ToolSpec = Readonly<{
  name: string
  title: string
  description: string
  inputSchema: JsonSchemaObject
  annotations: Readonly<{
    readOnlyHint: boolean
    destructiveHint: boolean
    idempotentHint: boolean
    openWorldHint: boolean
  }>
  invoke: (args: Record<string, unknown>, meta: Record<string, unknown> | undefined) => Promise<McpToolCallEnvelope>
}>

export type McpToolCallEnvelope = Readonly<{
  content: readonly Readonly<{ type: 'text'; text: string }>[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
  _meta?: Record<string, unknown>
}>

export type McpToolInterceptor = (input: Readonly<{
  name: string
  arguments: Record<string, unknown>
  meta: Record<string, unknown> | undefined
  execute: () => Promise<McpToolCallEnvelope>
}>) => Promise<McpToolCallEnvelope>

const EMPTY_OBJECT_SCHEMA: JsonSchemaObject = Object.freeze({
  type: 'object',
  properties: {},
  additionalProperties: false,
})

/** A separate public profile: no Core transport, operator authority or provider dispatcher. */
export async function handleCatalogMcpRequest(
  request: Request, readArtifact: () => Promise<unknown>, requestId: string,
): Promise<Response> {
  const error = (status: number, message: string, code = -32600, id: string | number | null = null) =>
    Response.json({ jsonrpc: '2.0', error: { code, message }, id }, {
      status, headers: { 'cache-control': 'no-store', 'x-request-id': requestId },
    })
  if (request.method !== 'POST') {
    const response = error(405, 'method_not_allowed'); response.headers.set('allow', 'POST'); return response
  }
  const origin = request.headers.get('origin')
  if ((origin !== null && origin !== new URL(request.url).origin)
    || request.headers.has('authorization') || request.headers.has('cookie') || request.headers.has('content-encoding')) {
    return error(403, 'public_service_credentials_or_origin_refused')
  }
  const body = await readJsonObject(request, CATALOG_REQUEST_BYTES)
  if (isHttpFailure(body)) return error(body.code === 'body_too_large' ? 413 : 400, body.code, -32700)
  const id = typeof body.id === 'string' || typeof body.id === 'number' ? body.id : null
  if (body.jsonrpc !== '2.0' || typeof body.method !== 'string') return error(400, 'invalid_request')
  if (!['initialize', 'notifications/initialized', 'ping', 'tools/list', 'tools/call'].includes(body.method)) {
    return error(400, 'unsupported_method', -32601, id)
  }
  if (body.method === 'tools/call') {
    const params = body.params
    if (!isRecord(params) || params.name !== CATALOG_SERVICE_TOOL) return error(400, 'unsupported_tool', -32602, id)
    if (params.arguments === undefined) params.arguments = {}
    if (!isRecord(params.arguments) || Object.keys(params.arguments).length !== 0
      || Object.keys(params).some(key => !['name', 'arguments', '_meta'].includes(key))) {
      return error(400, 'empty_arguments_required', -32602, id)
    }
  }
  let artifact
  try { artifact = await readPublicCatalogArtifact(await readArtifact()) } catch (cause) {
    const message = cause instanceof Error && /^catalog_(?:artifact|snapshot)_[a-z_]+$/u.test(cause.message)
      ? cause.message : 'catalog_unavailable'
    return error(503, message, -32001, id)
  }
  const catalogTool: ToolSpec = Object.freeze({
    name: CATALOG_SERVICE_TOOL,
    title: 'List Public Commerce Agents',
    description: 'Read operator-published capability declarations. Declared trust is not verified quality or live pricing.',
    inputSchema: EMPTY_OBJECT_SCHEMA,
    annotations: Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }),
    invoke: async () => toolResult({ ...artifact, requestId }),
  })
  const response = await dispatchMcpHttpPost(request, body, 'agentic-commerce-os-catalog', [catalogTool])
  const text = await response.text()
  if (new TextEncoder().encode(text).length > CATALOG_MAX_BYTES) return error(503, 'catalog_response_too_large', -32001, id)
  const headers = new Headers(response.headers)
  headers.set('x-request-id', requestId); headers.set('cache-control', 'no-store')
  return new Response(text || null, { status: response.status, headers })
}

export const PUBLIC_MCP_TOOL_NAMES = Object.freeze([
  'commerce.runtime.status',
  'commerce.invocation.resolve',
  'commerce.registry.list',
  'commerce.catalog.public.list',
  'commerce.catalog.merchant.read',
  'commerce.intent.route',
  'commerce.sync.merge',
  'commerce.checkout.prepare',
  'commerce.checkout.confirm',
  'commerce.revenue.period.read',
  'commerce.revenue.demand-evidence.read',
  'commerce.vendor.list',
  'commerce.settlement.get',
])

export const OPERATOR_MCP_TOOL_NAMES = Object.freeze([
  'commerce.agent.register',
  'commerce.agent.deregister',
  'commerce.registry.events',
  'commerce.vendor.transition',
  'commerce.theme.deploy',
  'commerce.release.boundary.read',
  'commerce.authoring.claim.acquire',
  'commerce.authoring.claim.release',
  'commerce.authoring.claim.admit',
])

export type CorePayload = (
  path: string,
  body?: Readonly<Record<string, unknown>>,
  method?: 'GET' | 'POST' | 'DELETE',
) => Promise<unknown>

export async function handleMcpRequest(
  request: Request,
  _context: Pick<ExecutionContext, 'waitUntil'>,
  requestId: string,
  corePayload: CorePayload,
  authority: 'agent' | 'operator',
  interceptToolCall?: McpToolInterceptor,
): Promise<Response> {
  const body = await readJsonObject(request)
  if (isHttpFailure(body)) {
    return Response.json({
      jsonrpc: '2.0',
      error: { code: -32_700, message: body.message },
      id: null,
    }, { status: 400 })
  }
  const core = capabilityBoundCore(corePayload)
  const authoringClaim = readAuthoringClaimHeaders(request)
  const tools = authority === 'operator'
    ? buildOperatorTools(core, authoringClaim)
    : buildAgentTools(core, corePayload)
  const serverName = authority === 'operator' ? 'agentic-commerce-os-operator' : 'agentic-commerce-os'
  const response = await dispatchMcpHttpPost(request, body, serverName, tools, interceptToolCall)
  response.headers.set('x-request-id', requestId)
  return response
}

async function dispatchMcpHttpPost(
  request: Request,
  body: Record<string, unknown>,
  serverName: string,
  tools: readonly ToolSpec[],
  interceptToolCall?: McpToolInterceptor,
): Promise<Response> {
  const accept = request.headers.get('accept') ?? ''
  if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
    return Response.json({
      jsonrpc: '2.0',
      error: { code: -32_000, message: 'Not Acceptable: Client must accept both application/json and text/event-stream' },
      id: null,
    }, { status: 406 })
  }
  const contentType = (request.headers.get('content-type') ?? '').split(';', 1)[0]?.trim().toLowerCase()
  if (contentType !== 'application/json') {
    return Response.json({
      jsonrpc: '2.0',
      error: { code: -32_000, message: 'Unsupported Media Type: Content-Type must be application/json' },
      id: null,
    }, { status: 415 })
  }
  if (body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return Response.json({
      jsonrpc: '2.0',
      error: { code: -32_700, message: 'Parse error: Invalid JSON-RPC message' },
      id: null,
    }, { status: 400 })
  }
  const method = body.method
  if (method !== 'initialize') {
    const versionHeader = request.headers.get('mcp-protocol-version')
    if (versionHeader !== null && !SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(versionHeader)) {
      return Response.json({
        jsonrpc: '2.0',
        error: { code: -32_000, message: `Bad Request: Unsupported protocol version: ${versionHeader}` },
        id: null,
      }, { status: 400 })
    }
  }
  if (body.id === undefined) {
    return new Response(null, { status: 202 })
  }
  if (typeof body.id !== 'string' && typeof body.id !== 'number') {
    return Response.json({
      jsonrpc: '2.0',
      error: { code: -32_600, message: 'Invalid Request' },
      id: null,
    }, { status: 400 })
  }
  const id = body.id
  if (method === 'initialize') {
    const params = isRecord(body.params) ? body.params : {}
    const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
    const protocolVersion = SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : LATEST_MCP_PROTOCOL_VERSION
    return Response.json({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: serverName, version: '0.1.0' },
      },
    })
  }
  if (method === 'ping') {
    return Response.json({ jsonrpc: '2.0', id, result: {} })
  }
  if (method === 'tools/list') {
    return Response.json({
      jsonrpc: '2.0',
      id,
      result: {
        tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({
          name, title, description, inputSchema, annotations,
        })),
      },
    })
  }
  if (method === 'tools/call') {
    if (!isRecord(body.params) || typeof body.params.name !== 'string') {
      return Response.json({ jsonrpc: '2.0', id, error: { code: -32_602, message: 'Invalid params' } })
    }
    const toolName = body.params.name
    const tool = tools.find(entry => entry.name === toolName)
    if (!tool) {
      return Response.json({ jsonrpc: '2.0', id, error: { code: -32_602, message: `Unknown tool: ${toolName}` } })
    }
    const args = body.params.arguments === undefined ? {} : body.params.arguments
    if (!isRecord(args)) {
      return Response.json({ jsonrpc: '2.0', id, error: { code: -32_602, message: 'Invalid tool arguments' } })
    }
    const meta = isRecord(body.params._meta) ? body.params._meta : undefined
    try {
      const execute = () => tool.invoke(args, meta)
      const result = interceptToolCall
        ? await interceptToolCall({ name: tool.name, arguments: args, meta, execute })
        : await execute()
      return Response.json({ jsonrpc: '2.0', id, result })
    } catch (error) {
      if (error instanceof McpInvalidParamsError) {
        return Response.json({ jsonrpc: '2.0', id, error: { code: error.code, message: error.message } })
      }
      throw error
    }
  }
  return Response.json({ jsonrpc: '2.0', id, error: { code: -32_601, message: 'Method not found' } })
}

function buildAgentTools(core: CorePayload, rawCore: CorePayload): readonly ToolSpec[] {
  return [
    spec('commerce.runtime.status', 'Commerce Runtime Status', 'Read the dependency-readiness report.',
      EMPTY_OBJECT_SCHEMA, true, async (args) => {
        requireExactKeys(args, [])
        return toolResult(await core('/internal/readyz'))
      }),
    spec('commerce.invocation.resolve', 'Resolve Canonical Invocation Tokens',
      'Resolve exact /, #, and @ tokens through the pinned catalog.',
      schema({ tokens: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'string', minLength: 2, maxLength: 128 } } }, ['tokens']),
      true, async (args) => {
        requireExactKeys(args, ['tokens'])
        if (!Array.isArray(args.tokens) || args.tokens.length < 1 || args.tokens.length > 500
          || args.tokens.some(t => !boundedString(t, 2, 128))) invalidParams('tokens')
        return toolResult(await core('/internal/v1/invocations/resolve', { tokens: args.tokens }, 'POST'))
      }),
    spec('commerce.registry.list', 'List Registered Commerce Agents', 'Read the authority-bearing agent registry snapshot.',
      EMPTY_OBJECT_SCHEMA, true, async (args) => {
        requireExactKeys(args, [])
        return toolResult(await core('/internal/v1/agents'))
      }),
    spec('commerce.catalog.public.list', 'List Public Commerce Agents', 'Read the allowlisted public active-agent projection.',
      EMPTY_OBJECT_SCHEMA, true, async (args) => {
        requireExactKeys(args, [])
        return toolResult(await core('/internal/v1/public/agents'))
      }),
    spec('commerce.catalog.merchant.read', 'Read Merchant Catalog', 'Read the scope-filtered listing projection for one merchant.',
      schema({ merchantId: { type: 'string', minLength: 1, maxLength: 128 } }, ['merchantId']),
      true, async (args) => {
        requireExactKeys(args, ['merchantId'])
        const merchantId = requireString(args.merchantId, 1, 128, 'merchantId')
        return toolResult(await core(`/internal/v1/merchants/${encodeURIComponent(merchantId)}/catalog`))
      }),
    spec('commerce.intent.route', 'Route a Commerce Intent', 'Select and invoke at most one registered discovery tool.',
      schema({
        intentId: { type: 'string', minLength: 1, maxLength: 256 },
        category: { type: 'string', minLength: 1, maxLength: 64 },
        constraints: { type: 'object' },
        merchantId: { type: 'string', minLength: 1, maxLength: 128 },
        listingId: { type: 'string', minLength: 1, maxLength: 128 },
      }, ['intentId', 'category', 'constraints']),
      false, async (args) => {
        requireAllowedKeys(args, ['intentId', 'category', 'constraints', 'merchantId', 'listingId'])
        requireString(args.intentId, 1, 256, 'intentId')
        requireString(args.category, 1, 64, 'category')
        if (!isRecord(args.constraints)) invalidParams('constraints')
        if (args.merchantId !== undefined) requireString(args.merchantId, 1, 128, 'merchantId')
        if (args.listingId !== undefined) requireString(args.listingId, 1, 128, 'listingId')
        return toolResult(await core('/internal/v1/intents/route', args, 'POST'))
      }),
    spec('commerce.sync.merge', 'Merge Local Changes', 'Merge bounded local-first changes using the canonical convergence contract.',
      schema({ base: { type: 'object' }, left: { type: 'array', maxItems: 500 }, right: { type: 'array', maxItems: 500 } }, ['base', 'left', 'right']),
      false, async (args) => {
        requireExactKeys(args, ['base', 'left', 'right'])
        if (!isRecord(args.base) || !hasExactKeys(args.base, ['fields', 'eventLog'])
          || !validFieldArray(args.base.fields) || !validFieldArray(args.base.eventLog)
          || !validFieldArray(args.left) || !validFieldArray(args.right)) invalidParams('sync.merge')
        return toolResult(await core('/internal/v1/sync/merge', args, 'POST'))
      }),
    spec('commerce.checkout.prepare', 'Prepare a Guarded Checkout', 'Hand checkout preparation to the visual storefront without exposing a proof.',
      schema({
        checkoutId: { type: 'string', minLength: 1, maxLength: 128 },
        intentId: { type: 'string', minLength: 1, maxLength: 128 },
        agentId: { type: 'string', minLength: 1, maxLength: 128 },
        offerId: { type: 'string', minLength: 1, maxLength: 128 },
        offerReceiptDigest: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        amountMinor: { type: 'integer', minimum: 1 },
        budgetMinor: { type: 'integer', minimum: 1 },
        currency: { type: 'string', pattern: '^[A-Z]{3}$' },
      }, ['checkoutId', 'intentId', 'agentId', 'offerId', 'offerReceiptDigest', 'amountMinor', 'budgetMinor', 'currency']),
      false, async (args) => {
        requireExactKeys(args, ['checkoutId', 'intentId', 'agentId', 'offerId', 'offerReceiptDigest', 'amountMinor', 'budgetMinor', 'currency'])
        for (const key of ['checkoutId', 'intentId', 'agentId', 'offerId']) requireString(args[key], 1, 128, key)
        if (typeof args.offerReceiptDigest !== 'string' || !/^[0-9a-f]{64}$/u.test(args.offerReceiptDigest)) invalidParams('offerReceiptDigest')
        if (!positiveInt(args.amountMinor) || !positiveInt(args.budgetMinor)) invalidParams('amountMinor')
        if (typeof args.currency !== 'string' || !/^[A-Z]{3}$/u.test(args.currency)) invalidParams('currency')
        return toolResult(await visualOnlyCheckout(rawCore, 'checkout.prepare', 'visual_handoff_required'))
      }),
    spec('commerce.checkout.confirm', 'Confirm a Guarded Checkout',
      'Require the shopper to confirm through the visual storefront; MCP cannot substitute a proof.',
      schema({ checkoutId: { type: 'string', minLength: 1, maxLength: 128 } }, ['checkoutId']),
      false, async (args) => {
        requireExactKeys(args, ['checkoutId'])
        requireString(args.checkoutId, 1, 128, 'checkoutId')
        return toolResult(await visualOnlyCheckout(rawCore, 'checkout.confirm', 'human_confirmation_required'))
      }),
    spec('commerce.revenue.period.read', 'Read Revenue Period', 'Read ordered markup lines and a recomputed period total.',
      schema({ startInclusiveMs: { type: 'integer', minimum: 0 }, endExclusiveMs: { type: 'integer', minimum: 0 },
        currency: { type: 'string', pattern: '^[A-Z]{3}$' } }, ['startInclusiveMs', 'endExclusiveMs']),
      true, async (args) => {
        requireAllowedKeys(args, ['startInclusiveMs', 'endExclusiveMs', 'currency'])
        if (args.currency !== undefined && (typeof args.currency !== 'string' || !/^[A-Z]{3}$/u.test(args.currency))) invalidParams('currency')
        const filter = args.currency === undefined ? '' : '&currency=' + args.currency
        if (!nonNegativeInt(args.startInclusiveMs) || !nonNegativeInt(args.endExclusiveMs)) invalidParams('period')
        return toolResult(await core(`/internal/v1/revenue?start=${args.startInclusiveMs}&end=${args.endExclusiveMs}${filter}`))
      }),
    spec('commerce.revenue.demand-evidence.read', 'Read Revenue Demand Evidence',
      'Read the capability-scoped count without claiming unproven paying demand.',
      EMPTY_OBJECT_SCHEMA, true, async (args) => {
        requireExactKeys(args, [])
        return toolResult(await core('/internal/v1/revenue/demand-evidence'))
      }),
    spec('commerce.vendor.list', 'List Marketplace Vendors', 'Read the private vendor-owner projection.',
      EMPTY_OBJECT_SCHEMA, true, async (args) => {
        requireExactKeys(args, [])
        return toolResult(await core('/internal/v1/vendors'))
      }),
    spec('commerce.settlement.get', 'Read a Settlement', 'Reconstruct one vendor split and payout state from stored evidence.',
      schema({ splitId: { type: 'string', minLength: 1, maxLength: 128 } }, ['splitId']),
      true, async (args) => {
        requireExactKeys(args, ['splitId'])
        const splitId = requireString(args.splitId, 1, 128, 'splitId')
        return toolResult(await core(`/internal/v1/settlements/${encodeURIComponent(splitId)}`))
      }),
  ]
}

function buildOperatorTools(core: CorePayload, authoringClaim: AuthoringClaimHeaderVerdict): readonly ToolSpec[] {
  const claimActions = (['acquire', 'release', 'admit'] as const).map(action =>
    spec(`commerce.authoring.claim.${action}`, `${capitalize(action)} Authoring Claim`,
      `${capitalize(action)} one authority-bearing authoring claim.`,
      schema({ claim: { type: 'object' } }, ['claim']), false, async (args) => {
        requireExactKeys(args, ['claim'])
        if (!isRecord(args.claim)) invalidParams('claim')
        return toolResult(await (
          action === 'release'
            ? claimedOperatorAction(authoringClaim, () => core(`/internal/v1/operator/claims/${action}`, args.claim as Record<string, unknown>, 'POST'))
            : core(`/internal/v1/operator/claims/${action}`, args.claim as Record<string, unknown>, 'POST')
        ))
      }),
  )
  return [
    spec('commerce.agent.register', 'Register Commerce Agent', 'Submit one bounded agent registration.',
      schema({ registration: { type: 'object' } }, ['registration']), false, async (args) => {
        requireExactKeys(args, ['registration'])
        if (!isRecord(args.registration)) invalidParams('registration')
        return toolResult(await claimedOperatorAction(authoringClaim, () => core('/internal/v1/agents', args.registration as Record<string, unknown>, 'POST')))
      }),
    spec('commerce.agent.deregister', 'Deregister Commerce Agent', 'Deregister one exact agent identifier.',
      schema({ agentId: { type: 'string', minLength: 1, maxLength: 128 }, expectedContentHash: { type: 'string', pattern: '^[0-9a-f]{64}$' } }, ['agentId', 'expectedContentHash']),
      false, async (args) => {
        requireExactKeys(args, ['agentId', 'expectedContentHash'])
        const agentId = requireString(args.agentId, 1, 128, 'agentId')
        if (typeof args.expectedContentHash !== 'string' || !/^[0-9a-f]{64}$/u.test(args.expectedContentHash)) invalidParams('expectedContentHash')
        return toolResult(await claimedOperatorAction(authoringClaim, () => core(
          `/internal/v1/agents/${encodeURIComponent(agentId)}`, { expectedContentHash: args.expectedContentHash }, 'DELETE',
        )))
      }),
    spec('commerce.registry.events', 'Read Registry Events', 'Read ordered registration evidence.',
      schema({ afterSequence: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 500 } }, []),
      true, async (args) => {
        requireAllowedKeys(args, ['afterSequence', 'limit'])
        const query = new URLSearchParams()
        if (args.afterSequence !== undefined) {
          if (!nonNegativeInt(args.afterSequence)) invalidParams('afterSequence')
          query.set('after', String(args.afterSequence))
        }
        if (args.limit !== undefined) {
          if (!positiveInt(args.limit) || args.limit > 500) invalidParams('limit')
          query.set('limit', String(args.limit))
        }
        return toolResult(await core(`/internal/v1/registry/events${query.size ? `?${query}` : ''}`))
      }),
    spec('commerce.vendor.transition', 'Transition Vendor State', 'Apply one authority-checked vendor state transition.',
      schema({ vendorId: { type: 'string', minLength: 1, maxLength: 128 }, transition: { type: 'object' } }, ['vendorId', 'transition']),
      false, async (args) => {
        requireExactKeys(args, ['vendorId', 'transition'])
        const vendorId = requireString(args.vendorId, 1, 128, 'vendorId')
        if (!isRecord(args.transition)) invalidParams('transition')
        return toolResult(await claimedOperatorAction(authoringClaim, () => core(
          `/internal/v1/vendors/${encodeURIComponent(vendorId)}/transition`, args.transition as Record<string, unknown>, 'POST',
        )))
      }),
    spec('commerce.theme.deploy', 'Deploy Merchant Theme', 'Validate and activate one merchant-scoped theme manifest.',
      schema({ merchantId: { type: 'string', minLength: 1, maxLength: 128 }, manifest: { type: 'object' } }, ['merchantId', 'manifest']),
      false, async (args) => {
        requireExactKeys(args, ['merchantId', 'manifest'])
        const merchantId = requireString(args.merchantId, 1, 128, 'merchantId')
        if (!isRecord(args.manifest)) invalidParams('manifest')
        return toolResult(await claimedOperatorAction(authoringClaim, () => core(
          `/internal/v1/operator/merchants/${encodeURIComponent(merchantId)}/theme`, args.manifest as Record<string, unknown>, 'POST',
        )))
      }),
    spec('commerce.release.boundary.read', 'Read Release Boundaries', 'Read the closed or open state without advancing a boundary.',
      EMPTY_OBJECT_SCHEMA, true, async (args) => {
        requireExactKeys(args, [])
        return toolResult(await core('/internal/v1/release-boundaries'))
      }),
    ...claimActions,
  ]
}

async function claimedOperatorAction(
  authoringClaim: AuthoringClaimHeaderVerdict,
  action: () => Promise<unknown>,
): Promise<unknown> {
  if (!authoringClaim.ok) return Object.freeze({ ok: false, code: authoringClaim.code })
  return action()
}

async function visualOnlyCheckout(core: CorePayload, capabilityAction: string, code: string): Promise<unknown> {
  const authorization = await core('/internal/v1/invocations/authorize', { capabilityAction }, 'POST')
  if (!isRecord(authorization) || authorization.ok !== true) return authorization
  return Object.freeze({ ok: false, status: 'rejected', code, storefrontPath: '/' })
}

function spec(
  name: string,
  title: string,
  description: string,
  inputSchema: JsonSchemaObject,
  readOnly: boolean,
  invoke: ToolSpec['invoke'],
): ToolSpec {
  return Object.freeze({
    name,
    title,
    description,
    inputSchema,
    annotations: Object.freeze({
      readOnlyHint: readOnly,
      destructiveHint: false,
      idempotentHint: readOnly,
      openWorldHint: true,
    }),
    invoke,
  })
}

function schema(properties: Readonly<Record<string, unknown>>, required: readonly string[]): JsonSchemaObject {
  return Object.freeze({ type: 'object', properties, required, additionalProperties: false })
}

export function toolResult(result: unknown): McpToolCallEnvelope {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result) }],
    structuredContent: { result },
    ...(isRecord(result) && result.ok === false ? { isError: true } : {}),
  }
}

function invalidParams(detail: string): never {
  throw new McpInvalidParamsError(`Invalid parameter: ${detail}`)
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value)
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function requireExactKeys(value: Record<string, unknown>, keys: readonly string[]): void {
  if (!hasExactKeys(value, keys)) invalidParams('arguments')
}

function requireAllowedKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(value).some(key => !allowed.includes(key))) invalidParams('arguments')
}

function boundedString(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max
}

function requireString(value: unknown, min: number, max: number, label: string): string {
  if (!boundedString(value, min, max)) invalidParams(label)
  return value
}

function nonNegativeInt(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0
}

function positiveInt(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 1
}

function validFieldArray(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 500 && value.every(entry =>
    isRecord(entry) && hasExactKeys(entry, ['scope', 'field', 'value', 'origin'])
    && boundedString(entry.scope, 1, 256) && boundedString(entry.field, 1, 256)
    && isRecord(entry.origin) && hasExactKeys(entry.origin, ['deviceId', 'sequence', 'recordedAtMs'])
    && boundedString(entry.origin.deviceId, 1, 256)
    && nonNegativeInt(entry.origin.sequence) && nonNegativeInt(entry.origin.recordedAtMs),
  )
}

function capitalize(value: string): string {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`
}
