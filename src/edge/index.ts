import { routeToCore } from './core-routes'
import { bearerAuthorized, originAllowed, validateSecretConfiguration } from '../shared/auth'
import { coreRequestTimeoutMs } from '../shared/registration-budget'
import { isHttpFailure, isRecord, jsonResponse, readJsonObject, readJsonResponse } from '../shared/http'
import { rejectLegacyIdentity, type LegacyIdentity } from '../shared/terminology-guard'
import {
  edgeExternalHumanPresenceRequired,
  edgeLoopbackAllowed,
  readEdgeDeployLane,
} from './deploy-lane'
import { createEdgeMcpX402Interceptor, handleEdgeX402PublicRoute, type X402EdgeEnv } from './a2a-x402'
import { finalizeCorsResponse, preflightResponse } from './cors'
import { handleMcpRequest, type CorePayload } from './mcp'
import { prefixedPath, projectEdgeRoute } from './production-prefix'
import { readAuthoringClaimHeaders } from './authoring-headers'
import { confirmHumanCheckout } from './checkout-confirmation-handler'
import { issueHumanConfirmation } from './human-confirmation'
import { readHumanPresenceTrustAnchor } from './human-presence'
import { routePublicAssetOrConsole, type PublicRouteEnv } from './public-routes'
import {
  authorizeStorefrontSession,
  issueStorefrontSession,
  validateStorefrontSessionSecret,
  type StorefrontSession,
} from './session'

const EDGE_CORE_CONTRACT = 'commerce.edge-core/v1'
const RUNTIME_LEGACY_IDENTITIES: readonly LegacyIdentity[] = Object.freeze([])
type EdgeRuntimeEnv = PublicRouteEnv & X402EdgeEnv

export default {
  async fetch(request: Request, env: EdgeRuntimeEnv, context: ExecutionContext): Promise<Response> {
    const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID()
    const route = projectEdgeRoute(new URL(request.url))
    const url = route.url
    try {
      const publicResponse = await routePublic(request, url, env, requestId, route.basePath)
      if (publicResponse) return finalizeCorsResponse(publicResponse, requestId, request, env.ALLOWED_ORIGINS_JSON)

      if (!originAllowed(request, env.ALLOWED_ORIGINS_JSON)) {
        return finalizeCorsResponse(jsonResponse({ ok: false, code: 'origin_forbidden' }, 403), requestId, request, env.ALLOWED_ORIGINS_JSON)
      }
      if (request.method === 'OPTIONS') return preflightResponse(request, env.ALLOWED_ORIGINS_JSON, requestId)
      const legacy = rejectLegacyIdentity(url.pathname, RUNTIME_LEGACY_IDENTITIES)
      if (legacy) return finalizeCorsResponse(jsonResponse(legacy, 409), requestId, request, env.ALLOWED_ORIGINS_JSON)

      const x402Response = await handleEdgeX402PublicRoute({
        request,
        url,
        basePath: route.basePath,
        env,
        requestId,
        coreCall: (path, init, id) => coreCall(env, path, init, id),
      })
      if (x402Response) return finalizeCorsResponse(x402Response, requestId, request, env.ALLOWED_ORIGINS_JSON)

      const configuration = operationalConfiguration(env)
      if (!configuration.ok) {
        const response = url.pathname === '/mcp' || url.pathname === '/mcp/operator'
          ? Response.json({
            jsonrpc: '2.0',
            error: { code: -32_003, message: 'Runtime configuration is not ready.' },
            id: null,
          }, { status: 503 })
          : jsonResponse({ ok: false, code: 'runtime_configuration_invalid' }, 503)
        return finalizeCorsResponse(response, requestId, request, env.ALLOWED_ORIGINS_JSON)
      }

      if (request.method === 'POST' && url.pathname === '/v1/session') {
        const payload = await readJsonObject(request)
        if (isHttpFailure(payload)
          || payload.purpose !== 'storefront-checkout-preparation'
          || Object.keys(payload).length !== 1) {
          return finalizeCorsResponse(jsonResponse({ ok: false, code: 'storefront_session_request_invalid' }, 400), requestId, request, env.ALLOWED_ORIGINS_JSON)
        }
        const issued = await issueStorefrontSession(
          request,
          env.STOREFRONT_SESSION_SECRET,
          Date.now(),
          edgeLoopbackAllowed(env.DEPLOY_LANE),
        )
        if (!issued) {
          return finalizeCorsResponse(jsonResponse({ ok: false, code: 'storefront_session_refused' }, 403), requestId, request, env.ALLOWED_ORIGINS_JSON)
        }
        const response = jsonResponse({
          ok: true,
          contract: 'agentic-graph-storefront-session/v1',
          expiresAt: new Date(issued.session.expiresAt * 1_000).toISOString(),
          scopes: issued.session.scopes,
        }, 201)
        response.headers.set('set-cookie', issued.cookie)
        return finalizeCorsResponse(response, requestId, request, env.ALLOWED_ORIGINS_JSON)
      }

      const humanConfirmation = url.pathname.match(/^\/v1\/human\/checkouts\/([^/]+)\/confirm$/u)
      if (request.method === 'POST' && humanConfirmation?.[1]) {
        const response = await confirmHumanCheckout(
          request,
          env,
          requestId,
          decodeURIComponent(humanConfirmation[1]),
          (capabilityAction, path, init, id) => authorizedCoreCall(env, capabilityAction, path, init, id),
        )
        return finalizeCorsResponse(response, requestId, request, env.ALLOWED_ORIGINS_JSON)
      }

      if (url.pathname === '/mcp' || url.pathname === '/mcp/operator') {
        const operator = url.pathname === '/mcp/operator'
        const secret = operator ? env.OPERATOR_BEARER_TOKEN : env.MCP_BEARER_TOKEN
        if (!await bearerAuthorized(request, secret)) {
          return finalizeCorsResponse(Response.json({
            jsonrpc: '2.0',
            error: { code: -32_001, message: 'Unauthorized' },
            id: null,
          }, { status: 401 }), requestId, request, env.ALLOWED_ORIGINS_JSON)
        }
        if (request.method !== 'POST') {
          return finalizeCorsResponse(jsonResponse({ ok: false, code: 'method_not_allowed' }, 405), requestId, request, env.ALLOWED_ORIGINS_JSON)
        }
        const interceptor = operator
          ? undefined
          : createEdgeMcpX402Interceptor(env, requestId, (path, init, id) => coreCall(env, path, init, id))
        const response = await handleMcpRequest(
          request,
          context,
          requestId,
          createCorePayload(env, requestId, request, operator),
          operator ? 'operator' : 'agent',
          interceptor,
        )
        return finalizeCorsResponse(response, requestId, request, env.ALLOWED_ORIGINS_JSON)
      }

      const target = routeToCore(request, url)
      if (!target) return finalizeCorsResponse(jsonResponse({ ok: false, code: 'not_found' }, 404), requestId, request, env.ALLOWED_ORIGINS_JSON)
      const authorized = await routeAuthorized(request, env, target.authority)
      if (!authorized.ok) {
        return finalizeCorsResponse(jsonResponse({ ok: false, code: authorized.code }, 401), requestId, request, env.ALLOWED_ORIGINS_JSON)
      }
      const authoringClaim = target.authoringClaimRequired ? readAuthoringClaimHeaders(request) : null
      if (authoringClaim && !authoringClaim.ok) {
        return finalizeCorsResponse(jsonResponse({ ok: false, code: authoringClaim.code }, 409), requestId, request, env.ALLOWED_ORIGINS_JSON)
      }
      const body = request.method === 'GET' ? undefined : await readJsonObject(request)
      if (body && isHttpFailure(body)) {
        return finalizeCorsResponse(jsonResponse(body, 400), requestId, request, env.ALLOWED_ORIGINS_JSON)
      }
      const capabilityAuthorization = await authorizeCoreAction(env, target.capabilityAction, requestId)
      if (!capabilityAuthorization.response.ok
        || !isRecord(capabilityAuthorization.payload)
        || capabilityAuthorization.payload.ok !== true) {
        return finalizeCorsResponse(
          jsonResponse(capabilityAuthorization.payload, capabilityAuthorization.response.status),
          requestId,
          request,
          env.ALLOWED_ORIGINS_JSON,
        )
      }
      if (target.checkoutAction === 'confirm') {
        return finalizeCorsResponse(jsonResponse({ ok: false, code: 'human_confirmation_required' }, 409), requestId, request, env.ALLOWED_ORIGINS_JSON)
      }
      if (target.checkoutAction === 'prepare' && authorized.mode === 'agent') {
        return finalizeCorsResponse(jsonResponse({
          ok: false,
          code: 'visual_handoff_required',
          storefrontPath: prefixedPath(route.basePath, '/'),
        }, 409), requestId, request, env.ALLOWED_ORIGINS_JSON)
      }
      const core = await coreCall(env, `${target.path}${target.copySearch ? url.search : ''}`, {
        method: request.method,
        ...(body ? { body: JSON.stringify(body) } : {}),
        ...(target.authority === 'operator' && authoringClaim?.ok
          ? { forwardedHeaders: authoringClaim.headers }
          : {}),
      }, requestId)
      if (target.checkoutAction === 'prepare' && authorized.mode === 'session' && core.response.ok) {
        const trustAnchor = readHumanPresenceTrustAnchor(env.HUMAN_CONFIRMATION_TRUST_ANCHOR_JSON)
        const issued = await issueHumanConfirmation(
          request,
          env.STOREFRONT_SESSION_SECRET,
          body,
          core.payload,
          { sessionNonce: authorized.session.nonce, trustAnchor },
          Date.now(),
          edgeLoopbackAllowed(env.DEPLOY_LANE),
        )
        if (!issued || !isRecord(core.payload)) {
          return finalizeCorsResponse(
            jsonResponse({ ok: false, code: 'human_confirmation_proof_unavailable' }, 502),
            requestId,
            request,
            env.ALLOWED_ORIGINS_JSON,
          )
        }
        const response = jsonResponse(issued.publicResult, core.response.status)
        response.headers.set('set-cookie', issued.cookie)
        return finalizeCorsResponse(response, requestId, request, env.ALLOWED_ORIGINS_JSON)
      }
      return finalizeCorsResponse(jsonResponse(core.payload, core.response.status), requestId, request, env.ALLOWED_ORIGINS_JSON)
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'commerce_edge_request_failed',
        requestId,
        method: request.method,
        path: url.pathname,
        code: error instanceof Error ? error.name : 'unknown_error',
      }))
      return finalizeCorsResponse(jsonResponse({ ok: false, code: 'internal_error' }, 500), requestId, request, env.ALLOWED_ORIGINS_JSON)
    }
  },
} satisfies ExportedHandler<EdgeRuntimeEnv>

async function routePublic(
  request: Request,
  url: URL,
  env: EdgeRuntimeEnv,
  requestId: string,
  basePath: string,
): Promise<Response | null> {
  if (request.method === 'GET' && url.pathname === '/v1/public/agents') {
    const core = await authorizedCoreCall(env, 'catalog.public.read', `/internal/v1/public/agents${url.search}`, { method: 'GET' }, requestId)
    return jsonResponse(core.payload, core.response.status)
  }
  const merchantCatalog = url.pathname.match(/^\/v1\/public\/merchants\/([^/]+)\/catalog$/u)
  if (request.method === 'GET' && merchantCatalog?.[1]) {
    const merchantPath = `/internal/v1/merchants/${encodeURIComponent(decodeURIComponent(merchantCatalog[1]))}/catalog${url.search}`
    const core = await authorizedCoreCall(env, 'catalog.merchant.read', merchantPath, { method: 'GET' }, requestId)
    return jsonResponse(core.payload, core.response.status)
  }
  return routePublicAssetOrConsole({
    request,
    url,
    env,
    requestId,
    basePath,
    configurationOk: operationalConfiguration(env).ok,
    coreCall: (path, init, id) => coreCall(env, path, init, id),
    authorizedCoreCall: (action, path, init, id) => authorizedCoreCall(env, action, path, init, id),
  })
}

async function routeAuthorized(
  request: Request,
  env: EdgeRuntimeEnv,
  authority: 'agent' | 'operator' | 'session-or-agent' | 'storefront-read-or-agent',
): Promise<
  | Readonly<{ ok: true; mode: 'agent' | 'operator' }>
  | Readonly<{ ok: true; mode: 'session'; session: StorefrontSession }>
  | Readonly<{ ok: false; code: string }>
> {
  if (authority === 'operator') {
    return await bearerAuthorized(request, env.OPERATOR_BEARER_TOKEN)
      ? { ok: true, mode: 'operator' }
      : { ok: false, code: 'unauthorized' }
  }
  if (authority === 'session-or-agent' || authority === 'storefront-read-or-agent') {
    if (await bearerAuthorized(request, env.MCP_BEARER_TOKEN)) return { ok: true, mode: 'agent' }
    const session = await authorizeStorefrontSession(
      request,
      env.STOREFRONT_SESSION_SECRET,
      authority === 'session-or-agent' ? 'checkout:prepare' : 'storefront:read',
      Date.now(),
      edgeLoopbackAllowed(env.DEPLOY_LANE),
    )
    return session.ok
      ? { ok: true, mode: 'session', session: session.session }
      : { ok: false, code: session.code }
  }
  return await bearerAuthorized(request, env.MCP_BEARER_TOKEN)
    ? { ok: true, mode: 'agent' }
    : { ok: false, code: 'unauthorized' }
}

function createCorePayload(env: EdgeRuntimeEnv, requestId: string, request: Request, operator: boolean): CorePayload {
  return async (path, body, method = body ? 'POST' : 'GET') => {
    const authoringClaim = readAuthoringClaimHeaders(request)
    const result = await coreCall(env, path, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
      ...(operator && authoringClaim.ok
        ? { forwardedHeaders: authoringClaim.headers }
        : {}),
    }, requestId)
    return result.payload
  }
}

async function coreCall(
  env: EdgeRuntimeEnv,
  path: string,
  init: Readonly<{ method: string; body?: string; forwardedHeaders?: Readonly<Record<string, string>> }>,
  requestId: string,
): Promise<Readonly<{ response: Response; payload: unknown }>> {
  const response = await env.COMMERCE_CORE.fetch(new Request(new URL(path, 'https://commerce-core.internal'), {
    method: init.method,
    headers: {
      'content-type': 'application/json',
      'x-commerce-contract': EDGE_CORE_CONTRACT,
      'x-commerce-release-candidate': env.RELEASE_CANDIDATE_SHA,
      'x-commerce-release-candidate-digest': env.RELEASE_CANDIDATE_DIGEST,
      'x-request-id': requestId,
      ...init.forwardedHeaders,
    },
    ...(init.body ? { body: init.body } : {}),
    signal: AbortSignal.timeout(coreRequestTimeoutMs(path, init.method)),
  }))
  const payload = await readJsonResponse(response, 1_000_000)
  return Object.freeze({ response, payload })
}

async function authorizeCoreAction(
  env: EdgeRuntimeEnv,
  capabilityAction: string,
  requestId: string,
): Promise<Readonly<{ response: Response; payload: unknown }>> {
  return coreCall(env, '/internal/v1/invocations/authorize', {
    method: 'POST',
    body: JSON.stringify({ capabilityAction }),
  }, requestId)
}

async function authorizedCoreCall(
  env: EdgeRuntimeEnv,
  capabilityAction: string,
  path: string,
  init: Readonly<{ method: string; body?: string; forwardedHeaders?: Readonly<Record<string, string>> }>,
  requestId: string,
): Promise<Readonly<{ response: Response; payload: unknown }>> {
  const authorization = await authorizeCoreAction(env, capabilityAction, requestId)
  if (!authorization.response.ok
    || !isRecord(authorization.payload)
    || authorization.payload.ok !== true) return authorization
  return coreCall(env, path, init, requestId)
}

function operationalConfiguration(env: EdgeRuntimeEnv): Readonly<{ ok: boolean }> {
  const lane = readEdgeDeployLane(env.DEPLOY_LANE)
  if (!lane) return Object.freeze({ ok: false })
  const secrets = validateSecretConfiguration(lane, env.MCP_BEARER_TOKEN, env.OPERATOR_BEARER_TOKEN)
  return Object.freeze({
    ok: secrets.ok
      && validateStorefrontSessionSecret(env.STOREFRONT_SESSION_SECRET)
      && (!edgeExternalHumanPresenceRequired(lane)
        || readHumanPresenceTrustAnchor(env.HUMAN_CONFIRMATION_TRUST_ANCHOR_JSON) !== null)
      && (lane !== 'Production' || (/^[0-9a-f]{40}$/u.test(env.RELEASE_CANDIDATE_SHA)
        && /^[0-9a-f]{64}$/u.test(env.RELEASE_CANDIDATE_DIGEST))),
  })
}
