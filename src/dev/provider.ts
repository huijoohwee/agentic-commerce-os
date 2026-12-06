import capabilityMapJson from '../../config/capability-token-map.json' with { type: 'json' }
import { readCapabilityMap } from '../invocation/capability-map.js'
import {
  CHECKOUT_PROVIDER_CONTRACT,
  DISCOVERY_PROVIDER_CONTRACT,
  MARKETPLACE_PROVIDER_CONTRACT,
} from '../core/provider-contract.js'
import {
  ACOS_ADMISSION_PATH,
  ACOS_ADMISSION_PROVIDER_CONTRACT,
  ACOS_ADMISSION_RECEIPT_SCHEMA,
} from '../core/acos-admission.js'
import { DOCS_INVOCATION_ENDPOINT } from '../invocation/index.js'
import { vendorTransitionClaim } from '../domain/authoring-claim-policy.js'
import { admitDevAuthoringMutation } from './authoring-fence.js'
import {
  bodyRecord,
  checkoutConfirmResponse,
  checkoutPrepareResponse,
  checkoutStatusResponse,
  offerObservationResponse,
  providerError,
  providerJson,
} from './provider-checkout-fixture.js'
import {
  DEV_CHECKOUT_EVIDENCE_PIN,
  DEV_DISCOVERY_EVIDENCE_PIN,
  DEV_MARKETPLACE_EVIDENCE_PIN,
  devRuntimeEvidenceResponse,
  marketplaceOperationBinding,
  providerControlAuthenticated,
} from './provider-evidence.js'
import { mcpResponse } from './provider-mcp-fixture.js'
import {
  DEV_AGENTIC_OS_ADMISSION_AUTH_SECRET,
  DEV_ACOS_DEPLOYMENT_IDENTITY,
  DEV_AGENTIC_GRAPH_ADMISSION_AUTHORITY,
  devAcosAdmissionResponse,
} from './acos-admission-provider.js'
import { verifyAcosAdmissionRequestAuthentication } from '../shared/acos-admission-auth.js'

const INVOCATION_PATH = new URL(DOCS_INVOCATION_ENDPOINT).pathname
const DEMO_CONTRACT = 'commerce.dev-provider/v1'

const DEV_CAPABILITY_MAP = readCapabilityMap(capabilityMapJson)
if (!DEV_CAPABILITY_MAP) throw new Error('dev_capability_map_invalid')

const CATALOG = Object.freeze([
  Object.freeze({
    token: '/tool.route',
    kind: 'command',
    label: 'Route tool',
    summary: 'Route one canonical tool invocation.',
    sourcePath: 'docs/commands/tool-route.md',
    semantics: Object.freeze(['#mcp']),
    bindings: Object.freeze(['@mcp-gateway']),
    mcpTools: Object.freeze(DEV_CAPABILITY_MAP.map(({ mcpTool }) => mcpTool)),
  }),
  Object.freeze({
    token: '#mcp',
    kind: 'semantic',
    label: 'MCP semantic',
    summary: 'Select the canonical MCP semantic.',
    sourcePath: 'docs/semantics/mcp.md',
  }),
  Object.freeze({
    token: '@mcp-gateway',
    kind: 'binding',
    label: 'MCP gateway',
    summary: 'Bind the canonical MCP gateway.',
    sourcePath: 'docs/bindings/mcp-gateway.md',
  }),
])

const DEV_INVOCATION_METADATA = Object.freeze({
  sourceRevision: 'a'.repeat(40),
  catalogDigest: '7402c37fc46de9914a6fd9ccff48ccfaae2e975ec66bb6e81530c8c599e376d1',
  routingSchema: 'agentic-canvas-os-docs-routing/v1',
  routingDigest: '0795134d7d3380096c6cb4a3014255b63bcc843b3399a33bd287a10f159bad9d',
  counts: Object.freeze({ command: 1, semantic: 1, binding: 1 }),
})
export const DEV_ACOS_DEPLOYMENT_PIN = Object.freeze({
  sourceRevision: 'a'.repeat(40),
  candidateDigest: 'f'.repeat(64),
})

export const DEV_PROVIDER_PINS = Object.freeze({
  ...DEV_INVOCATION_METADATA,
  requiredTokens: Object.freeze(CATALOG.map(({ token }) => token)),
  releaseCandidateSha: 'b'.repeat(40),
  acosDeployment: DEV_ACOS_DEPLOYMENT_PIN,
  discoveryEvidence: DEV_DISCOVERY_EVIDENCE_PIN,
  checkoutEvidence: DEV_CHECKOUT_EVIDENCE_PIN,
  marketplaceEvidence: DEV_MARKETPLACE_EVIDENCE_PIN,
})

type DevProviderEnv = Readonly<{ DEMO_ONLY: string }>

export default {
  async fetch(request: Request, env: DevProviderEnv): Promise<Response> {
    if (env.DEMO_ONLY !== 'true') {
      return Response.json({ ok: false, code: 'demo_provider_disabled' }, { status: 503 })
    }
    return devProviderFetch(request)
  },
} satisfies ExportedHandler<DevProviderEnv>

export async function devProviderFetch(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === INVOCATION_PATH) return mcpResponse(request, CATALOG, DEV_INVOCATION_METADATA)
  if (request.method === 'GET' && url.pathname === `${ACOS_ADMISSION_PATH}/readyz`) {
    if (!await verifyAcosAdmissionRequestAuthentication(
      request, ACOS_ADMISSION_PROVIDER_CONTRACT, DEV_AGENTIC_OS_ADMISSION_AUTH_SECRET,
    )) return Response.json({ ok: false, code: 'acos_admission_authentication_invalid' }, { status: 401 })
    return Response.json({
      ok: true,
      contract: ACOS_ADMISSION_PROVIDER_CONTRACT,
      receiptSchema: ACOS_ADMISSION_RECEIPT_SCHEMA,
      operations: ['register-fenced'],
      productionReady: true,
      deploymentIdentity: DEV_ACOS_DEPLOYMENT_IDENTITY,
      authority: DEV_AGENTIC_GRAPH_ADMISSION_AUTHORITY,
    })
  }
  if (request.method === 'POST' && url.pathname === ACOS_ADMISSION_PATH) {
    return devAcosAdmissionResponse(request, CATALOG.map(({ token }) => token))
  }
  if (request.method === 'GET' && url.pathname === '/readyz') {
    return Response.json({ ok: true, contract: DEMO_CONTRACT, demo: true })
  }
  if (request.method === 'GET' && url.pathname === '/v1/capabilities') {
    if (!await providerControlAuthenticated(request)) {
      return providerError(providerContract(url.hostname), 'provider_authentication_invalid', 401)
    }
    return capabilityResponse(url.hostname)
  }
  if (request.method === 'GET' && url.pathname === '/v1/runtime-evidence') {
    if (!await providerControlAuthenticated(request)) {
      return providerError(providerContract(url.hostname), 'provider_authentication_invalid', 401)
    }
    return devRuntimeEvidenceResponse(url.hostname)
  }
  if (request.method === 'POST' && url.pathname === '/internal/v1/checkouts/prepare') {
    return checkoutPrepareResponse(request)
  }
  if (request.method === 'POST' && url.pathname === '/internal/v1/checkouts/confirm') {
    return checkoutConfirmResponse(request)
  }
  if (request.method === 'GET' && url.pathname === '/internal/v1/checkouts/status') {
    return checkoutStatusResponse(request)
  }
  if (request.method === 'GET' && /^\/internal\/v1\/offers\/[^/]+\/observe$/u.test(url.pathname)) {
    return offerObservationResponse(request)
  }
  if (request.method === 'GET' && url.pathname === '/v1/vendors') {
    const operation = await marketplaceOperationBinding(request)
    if (!operation) return providerError(MARKETPLACE_PROVIDER_CONTRACT, 'provider_authentication_invalid', 401)
    return providerJson({
      ok: true,
      contract: MARKETPLACE_PROVIDER_CONTRACT,
      vendors: [],
    }, 200, operation.binding)
  }
  if (request.method === 'GET' && /^\/v1\/settlements\/[^/]+$/u.test(url.pathname)) {
    const operation = await marketplaceOperationBinding(request)
    if (!operation) return providerError(MARKETPLACE_PROVIDER_CONTRACT, 'operational_evidence_binding_invalid', 409)
    request = operation.request
    return providerJson({
      ok: true,
      contract: MARKETPLACE_PROVIDER_CONTRACT,
      splitId: url.pathname.split('/').at(-1),
      state: 'settled',
      amountMinor: 0,
      currency: 'USD',
    }, 200, operation.binding)
  }
  if (request.method === 'POST' && /^\/v1\/vendors\/[^/]+\/transition$/u.test(url.pathname)) {
    const operation = await marketplaceOperationBinding(request)
    if (!operation) return providerError(MARKETPLACE_PROVIDER_CONTRACT, 'operational_evidence_binding_invalid', 409)
    request = operation.request
    const binding = operation.binding
    const body = await bodyRecord(request)
    const vendorId = decodeURIComponent(url.pathname.split('/')[3] ?? '')
    const fenced = admitDevAuthoringMutation(request, vendorTransitionClaim(vendorId))
    if (!fenced.ok) {
      return providerError(MARKETPLACE_PROVIDER_CONTRACT, fenced.code, 409, binding, fenced.permit)
    }
    if (!body || typeof body.state !== 'string') {
      return providerError(MARKETPLACE_PROVIDER_CONTRACT, 'vendor_transition_malformed', 400, binding, fenced.permit)
    }
    return providerJson({
      ok: true,
      contract: MARKETPLACE_PROVIDER_CONTRACT,
      vendorId,
      actorId: request.headers.get('x-operator-id'),
      state: body.state,
      mutationId: fenced.permit.mutationId,
    }, 200, binding, fenced.permit)
  }
  return Response.json({ ok: false, contract: DEMO_CONTRACT, code: 'not_found' }, { status: 404 })
}

function capabilityResponse(hostname: string): Response {
  if (hostname === 'discovery-provider.internal') {
    return Response.json({
      ok: true,
      contract: DISCOVERY_PROVIDER_CONTRACT,
      demo: true,
      operations: ['mcp-dispatch-evidence-bound'],
    })
  }
  if (hostname === 'checkout-provider.internal') {
    return Response.json({
      ok: true,
      contract: CHECKOUT_PROVIDER_CONTRACT,
      demo: true,
      operations: ['prepare', 'confirm', 'status', 'offer-observe'],
    })
  }
  if (hostname === 'marketplace-provider.internal') {
    return Response.json({
      ok: true,
      contract: MARKETPLACE_PROVIDER_CONTRACT,
      demo: true,
      operations: ['vendor-list', 'vendor-transition-fenced', 'settlement-read'],
    })
  }
  return Response.json({ ok: false, contract: DEMO_CONTRACT, code: 'provider_unknown' }, { status: 404 })
}

function providerContract(hostname: string): string {
  if (hostname === 'checkout-provider.internal') return CHECKOUT_PROVIDER_CONTRACT
  if (hostname === 'marketplace-provider.internal') return MARKETPLACE_PROVIDER_CONTRACT
  return DISCOVERY_PROVIDER_CONTRACT
}
