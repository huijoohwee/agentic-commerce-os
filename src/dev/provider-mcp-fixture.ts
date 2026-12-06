import {
  DISCOVERY_OFFER_SCHEMA,
  DISCOVERY_RECEIPT_CONTRACT,
  digestDiscoveryOffer,
  type DiscoveryOfferReceipt,
} from '../core/discovery-receipt.js'
import { DISCOVERY_PROVIDER_CONTRACT } from '../core/provider-contract.js'
import { operationalEvidenceResponseHeaders } from '../core/provider-operation-gate.js'
import { DOCS_INVOCATION_TOOL, MCP_PROTOCOL_VERSION } from '../invocation/index.js'
import { isRecord } from '../shared/http.js'
import { bodyRecord, validIdentifier, validSha256 } from './provider-checkout-fixture.js'
import { DEV_CHECKOUT_EVIDENCE_PIN, discoveryOperationBinding } from './provider-evidence.js'

export async function mcpResponse(
  request: Request,
  catalog: readonly Readonly<{ token: string } & Record<string, unknown>>[],
  metadata: Readonly<Record<string, unknown>>,
): Promise<Response> {
  if (request.method === 'DELETE') return new Response(null, { status: 204 })
  const discoveryOperation = request.headers.get('x-commerce-contract') === DISCOVERY_PROVIDER_CONTRACT
    ? await discoveryOperationBinding(request)
    : null
  if (request.headers.get('x-commerce-contract') === DISCOVERY_PROVIDER_CONTRACT && !discoveryOperation) {
    return rpcError(null, -32_003, 'Discovery operational evidence binding invalid')
  }
  if (discoveryOperation) request = discoveryOperation.request
  const discoveryBinding = discoveryOperation?.binding ?? null
  const rpc = await bodyRecord(request)
  if (!rpc) return rpcError(null, -32_700, 'Parse error')
  if (rpc.method === 'notifications/initialized') return new Response(null, { status: 204 })
  if (rpc.method === 'initialize') {
    return rpcResult(rpc.id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: 'commerce-dev-provider', version: '1.0.0' },
    }, { 'mcp-session-id': 'commerce-dev-session' })
  }
  if (rpc.method === 'tools/list') {
    return rpcResult(rpc.id, { tools: [
      { name: DOCS_INVOCATION_TOOL },
      { name: 'commerce.flight.discover' },
      { name: 'commerce.shopping.discover' },
    ] })
  }
  if (rpc.method !== 'tools/call' || !isRecord(rpc.params)) {
    return rpcError(rpc.id, -32_601, 'Method not found')
  }
  const args = isRecord(rpc.params.arguments) ? rpc.params.arguments : {}
  const invocationCall = rpc.params.name === DOCS_INVOCATION_TOOL
  if (!invocationCall && !discoveryBinding) {
    return rpcError(rpc.id, -32_003, 'Discovery operational evidence binding invalid')
  }
  const payload = invocationCall
    ? invocationPayload(args, catalog, metadata)
    : await discoveryPayload(rpc.params.name, args)
  return rpcResult(rpc.id, {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
    isError: payload.ok === false,
  }, discoveryBinding ? operationalEvidenceResponseHeaders(discoveryBinding) : {})
}

function invocationPayload(
  args: Record<string, unknown>,
  catalog: readonly Readonly<{ token: string } & Record<string, unknown>>[],
  metadata: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  if (typeof args.query === 'string') {
    return {
      ok: true,
      ...metadata,
      truncated: false,
      catalog: catalog.filter((entry) => entry.token.startsWith(args.query as string)),
    }
  }
  const token = typeof args.token === 'string' ? args.token : ''
  const invocation = catalog.find((entry) => entry.token === token) ?? null
  return {
    ok: invocation !== null,
    ...metadata,
    token,
    invocation,
    truncated: false,
    catalog: [],
  }
}

async function discoveryPayload(toolName: unknown, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (toolName !== 'commerce.flight.discover' && toolName !== 'commerce.shopping.discover') {
    return { ok: false, code: 'unknown_tool' }
  }
  const context = isRecord(args.commerceContext) ? args.commerceContext : null
  if (!context
    || !validIdentifier(context.intentId)
    || !validSha256(context.intentDigest)
    || !validIdentifier(context.agentId)) {
    return { ok: false, code: 'discovery_context_invalid' }
  }
  const partial: Omit<DiscoveryOfferReceipt, 'receiptDigest'> = Object.freeze({
    schema: DISCOVERY_OFFER_SCHEMA,
    intentId: context.intentId,
    intentDigest: context.intentDigest,
    agentId: context.agentId,
    offerId: 'offer-1',
    amountMinor: 12_500,
    currency: 'USD',
    providerRevision: DEV_CHECKOUT_EVIDENCE_PIN.sourceRevision,
  })
  const offer: DiscoveryOfferReceipt = Object.freeze({
    ...partial,
    receiptDigest: await digestDiscoveryOffer(partial),
  })
  return { contract: DISCOVERY_RECEIPT_CONTRACT, ok: true, offers: [offer] }
}

function rpcResult(id: unknown, result: unknown, headers: HeadersInit = {}): Response {
  return Response.json({ jsonrpc: '2.0', id, result }, { headers })
}

function rpcError(id: unknown, code: number, message: string): Response {
  return Response.json({ jsonrpc: '2.0', id, error: { code, message } }, { status: 400 })
}
