import { setContentSecurityPolicy } from 'agentic-os/content-security-policy'
import sharedUiProfile from '../../public/agentic-design-system/vendor/shared-ui-profile.css'
import { validateSecretConfiguration } from '../shared/auth'
import { isRecord, jsonResponse } from '../shared/http'
import { validateThemeManifest } from '../shared/theme-manifest'
import { storefrontClientModule } from './client/browser-module'
import { merchantClientModule } from './client/merchant-module'
import { consoleResponse, dashboardResponse, SHARED_UI_PROFILE_PATH, type ConsoleMetadata } from './dashboard'
import { edgeExternalHumanPresenceRequired, readEdgeDeployLane } from './deploy-lane'
import { readHumanPresenceTrustAnchor } from './human-presence'
import { attachRouteReadinessHeaders, observeProductionRouteReadiness } from './readiness'
import { validateStorefrontSessionSecret } from './session'

export type PublicRouteEnv = EdgeEnv & Readonly<{
  STOREFRONT_SESSION_SECRET?: string
  HUMAN_CONFIRMATION_TRUST_ANCHOR_JSON?: string
}>

export type CoreCaller = (
  path: string,
  init: Readonly<{ method: string; body?: string; forwardedHeaders?: Readonly<Record<string, string>> }>,
  requestId: string,
) => Promise<Readonly<{ response: Response; payload: unknown }>>

export type AuthorizedCoreCaller = (
  capabilityAction: string,
  path: string,
  init: Readonly<{ method: string; body?: string; forwardedHeaders?: Readonly<Record<string, string>> }>,
  requestId: string,
) => Promise<Readonly<{ response: Response; payload: unknown }>>

export async function routePublicAssetOrConsole(input: Readonly<{
  request: Request
  url: URL
  env: PublicRouteEnv
  requestId: string
  basePath: string
  configurationOk: boolean
  coreCall: CoreCaller
  authorizedCoreCall: AuthorizedCoreCaller
}>): Promise<Response | null> {
  const { request, url, env, requestId, basePath, configurationOk, coreCall, authorizedCoreCall } = input
  if (request.method === 'GET' && url.pathname === '/livez') {
    return jsonResponse({
      ok: true,
      contract: 'commerce.edge-live/v1',
      lane: env.DEPLOY_LANE,
      releaseCandidateSha: env.RELEASE_CANDIDATE_SHA,
      releaseCandidateDigest: env.RELEASE_CANDIDATE_DIGEST,
      version: env.CF_VERSION_METADATA,
    })
  }
  if (request.method === 'GET' && url.pathname === '/') {
    const dashboard = dashboardResponse(metadata(env), { basePath, graphWorkspaceUrl: env.GRAPH_WORKSPACE_URL })
    if (!basePath) return dashboard
    const routeReadiness = await observeProductionRouteReadiness(request, {
      lane: env.DEPLOY_LANE,
      releaseCandidateSha: env.RELEASE_CANDIDATE_SHA,
      releaseCandidateDigest: env.RELEASE_CANDIDATE_DIGEST,
      version: env.CF_VERSION_METADATA,
      configurationOk,
    }, async (path) => {
      const core = await coreCall(path, { method: 'GET' }, requestId)
      return Object.freeze({ status: core.response.status, payload: core.payload })
    })
    return attachRouteReadinessHeaders(dashboard, routeReadiness)
  }
  if (request.method === 'GET' && ['/vendor', '/admin'].includes(url.pathname)) {
    return consoleResponse(metadata(env), undefined, { basePath, workspaceRole: url.pathname === '/admin' ? 'admin' : 'vendor' })
  }
  if (request.method === 'GET' && url.pathname === SHARED_UI_PROFILE_PATH) {
    return new Response(sharedUiProfile, { headers: {
      'cache-control': 'public, max-age=300',
      'content-type': 'text/css; charset=utf-8',
      'x-content-type-options': 'nosniff',
    } })
  }
  if (request.method === 'GET' && ['/assets/storefront.js', '/assets/merchant.js'].includes(url.pathname)) {
    const headers = new Headers({
      'cache-control': 'public, max-age=300',
      'content-type': 'text/javascript; charset=utf-8',
      'x-content-type-options': 'nosniff',
    })
    setContentSecurityPolicy(headers, { mode: 'enforce', policy: "default-src 'none'" })
    return new Response(url.pathname === '/assets/merchant.js' ? merchantClientModule() : storefrontClientModule(), { headers })
  }
  if (request.method === 'GET' && url.pathname === '/readyz') {
    return readinessResponse(env, requestId, coreCall)
  }
  const storefront = url.pathname.match(/^\/s\/([^/]+)$/u)
  if (request.method === 'GET' && storefront?.[1]) {
    return merchantStorefront(env, decodeURIComponent(storefront[1]), requestId, basePath, coreCall, authorizedCoreCall)
  }
  return null
}

async function readinessResponse(
  env: PublicRouteEnv,
  requestId: string,
  coreCall: CoreCaller,
): Promise<Response> {
  const secrets = validateSecretConfiguration(env.DEPLOY_LANE, env.MCP_BEARER_TOKEN, env.OPERATOR_BEARER_TOKEN)
  const sessionSecret = validateStorefrontSessionSecret(env.STOREFRONT_SESSION_SECRET)
  const humanPresenceTrustAnchor = readHumanPresenceTrustAnchor(env.HUMAN_CONFIRMATION_TRUST_ANCHOR_JSON)
  const humanPresenceReady = !edgeExternalHumanPresenceRequired(env.DEPLOY_LANE)
    || humanPresenceTrustAnchor !== null
  const [core, coreLive] = await Promise.all([
    coreCall('/internal/readyz', { method: 'GET' }, requestId),
    coreCall('/internal/livez', { method: 'GET' }, requestId),
  ])
  const releaseCandidate = releaseCandidateCheck(env, coreLive.payload)
  const sourceReadiness = isRecord(core.payload) && isRecord(core.payload.sourceReadiness)
    ? core.payload.sourceReadiness
    : Object.freeze({ ok: core.response.ok && isRecord(core.payload) && core.payload.ok === true })
  const liveReleaseReadiness = isRecord(core.payload) && isRecord(core.payload.liveReleaseReadiness)
    ? core.payload.liveReleaseReadiness
    : Object.freeze({ ok: releaseCandidate.ok, reason: releaseCandidate.ok ? null : 'release_candidate_mismatch' })
  const ok = secrets.ok && sessionSecret && humanPresenceReady && releaseCandidate.ok && core.response.ok
    && sourceReadiness.ok === true && liveReleaseReadiness.ok === true
  return jsonResponse({
    ok,
    contract: 'commerce.edge-readiness/v2',
    lane: env.DEPLOY_LANE,
    releaseCandidateSha: env.RELEASE_CANDIDATE_SHA,
    releaseCandidateDigest: env.RELEASE_CANDIDATE_DIGEST,
    version: env.CF_VERSION_METADATA,
    coreVersion: isRecord(coreLive.payload) ? coreLive.payload.version ?? null : null,
    sourceReadiness,
    liveReleaseReadiness,
    checks: [
      { name: 'secret_configuration', ok: secrets.ok },
      { name: 'storefront_session_secret', ok: sessionSecret },
      { name: 'human_presence_trust_anchor', ok: humanPresenceReady },
      { name: 'release_candidate', ...releaseCandidate },
      { name: 'commerce_core', ok: core.response.ok, detail: core.payload },
    ],
  }, ok ? 200 : 503)
}

async function merchantStorefront(
  env: PublicRouteEnv,
  merchantId: string,
  requestId: string,
  basePath: string,
  coreCall: CoreCaller,
  authorizedCoreCall: AuthorizedCoreCaller,
): Promise<Response> {
  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/u.test(merchantId)) {
    return jsonResponse({ ok: false, code: 'merchant_not_found' }, 404)
  }
  const path = `/internal/v1/merchants/${encodeURIComponent(merchantId)}/catalog`
  const [core, theme] = await Promise.all([
    authorizedCoreCall('catalog.merchant.read', path, { method: 'GET' }, requestId),
    coreCall(`/internal/v1/merchants/${encodeURIComponent(merchantId)}/theme`, { method: 'GET' }, requestId),
  ])
  if (!core.response.ok || !isRecord(core.payload)) return jsonResponse(core.payload, core.response.status)
  if (!theme.response.ok || !isRecord(theme.payload)) return jsonResponse(theme.payload, theme.response.status)
  const record = isRecord(theme.payload.record) ? theme.payload.record : null
  const verdict = await validateThemeManifest(record?.manifest)
  if (!verdict.ok || verdict.manifest.merchantId !== merchantId) {
    return jsonResponse({ ok: false, code: 'merchant_theme_unavailable' }, 502)
  }
  return consoleResponse(metadata(env), verdict.manifest, {
    basePath,
    catalogPath: `${basePath}/v1/public/merchants/${encodeURIComponent(merchantId)}/catalog`,
  })
}

function releaseCandidateCheck(
  env: PublicRouteEnv,
  coreLive: unknown,
): Readonly<{ ok: boolean; expected: string; observed: string | null }> {
  const observed = isRecord(coreLive) && typeof coreLive.releaseCandidateSha === 'string'
    ? coreLive.releaseCandidateSha
    : null
  const lane = readEdgeDeployLane(env.DEPLOY_LANE)
  const ownPinValid = lane !== null
    && (lane !== 'Production' || /^[0-9a-f]{40}$/u.test(env.RELEASE_CANDIDATE_SHA))
  return Object.freeze({ ok: ownPinValid && observed === env.RELEASE_CANDIDATE_SHA, expected: env.RELEASE_CANDIDATE_SHA, observed })
}

function metadata(env: PublicRouteEnv): ConsoleMetadata {
  return Object.freeze({
    lane: env.DEPLOY_LANE,
    releaseCandidateSha: env.RELEASE_CANDIDATE_SHA,
    version: env.CF_VERSION_METADATA,
  })
}
