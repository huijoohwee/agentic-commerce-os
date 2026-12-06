import { DOCS_INVOCATION_TOOL } from '../invocation/index.js'
import { registryStub } from './core-clients.js'
import {
  authorizeCapabilityAction,
  capabilityCoverage,
  configuredInvocationProof,
  configuredTokens,
  invocationProofFromResolution,
  readSelectionPolicyFromEnv,
  readTokenArray,
  resolvePinnedInvocations,
  resolvePresentedInvocations,
} from './core-invocation-projection.js'
import {
  convergenceCheck,
  probe,
  probeCapabilities,
  probeProviderConvergence,
  resultOk,
  type ProviderConvergence,
} from './core-provider-probes.js'
import { listMcpToolNames } from './mcp-provider.js'
import {
  CHECKOUT_PROVIDER_CONTRACT,
  DISCOVERY_PROVIDER_CONTRACT,
  MARKETPLACE_PROVIDER_CONTRACT,
} from './provider-contract.js'
import { probeAcosAdmission, readAcosDeploymentPin } from './acos-admission.js'
import { probeRegistrationSandbox } from './sandbox-registration.js'
import { takeRateConfigurationFailure } from './take-rate.js'
import {
  providerAuthenticationConfiguration,
  releaseCandidateConfiguration,
} from './core-readiness-configuration.js'
import {
  CHECKOUT_EVIDENCE_CHECKS,
  DISCOVERY_EVIDENCE_CHECKS,
  MARKETPLACE_EVIDENCE_CHECKS,
} from './upstream-evidence.js'

export {
  authorizeCapabilityAction,
  configuredInvocationProof,
  configuredTokens,
  invocationProofFromResolution,
  readSelectionPolicyFromEnv,
  readTokenArray,
  resolvePinnedInvocations,
  resolvePresentedInvocations,
  type ProviderConvergence,
}

export type CoreReadinessReport = Readonly<{
  ok: boolean
  contract: 'commerce.core-readiness/v2'
  lane: string
  releaseCandidateSha: string
  releaseCandidateDigest: string
  version: WorkerVersionMetadata
  sourceReadiness: Readonly<{ ok: boolean; checks: readonly CheckResult[] }>
  liveReleaseReadiness: Readonly<{
    ok: boolean
    reason: string | null
    servingCandidateSha: string | null
  }>
  convergence: readonly ProviderConvergence[]
}>

type CheckResult = Readonly<{ name: string; ok: boolean; detail?: unknown; code?: string }>

export async function readiness(env: CoreEnv): Promise<CoreReadinessReport> {
  const requiredTokens = configuredTokens(env)
  const acosDeploymentPin = readAcosDeploymentPin(
    env.ACOS_RUNTIME_SOURCE_REVISION,
    env.ACOS_RUNTIME_CANDIDATE_DIGEST,
  )
  const invocationResolution = resolvePinnedInvocations(env, requiredTokens, { refresh: true })
  const liveReason = env.DEPLOY_LANE.toLowerCase() === 'dev'
    ? 'delivery_route_unauthorized_in_dev'
    : 'delivery_route_live_unknown'
  const checkoutConvergence = probeProviderConvergence(
    env.CHECKOUT_PROVIDER,
    'checkout-provider.internal',
    CHECKOUT_PROVIDER_CONTRACT,
    env.CHECKOUT_PROVIDER_EVIDENCE_PIN_JSON,
    CHECKOUT_EVIDENCE_CHECKS,
    env.CHECKOUT_PROVIDER_AUTH_SECRET,
    liveReason,
  )
  const discoveryConvergence = probeProviderConvergence(
    env.DOCS_MCP,
    'discovery-provider.internal',
    DISCOVERY_PROVIDER_CONTRACT,
    env.DISCOVERY_PROVIDER_EVIDENCE_PIN_JSON,
    DISCOVERY_EVIDENCE_CHECKS, undefined,
    liveReason,
  )
  const marketplaceConvergence = probeProviderConvergence(
    env.MARKETPLACE_PROVIDER,
    'marketplace-provider.internal',
    MARKETPLACE_PROVIDER_CONTRACT,
    env.MARKETPLACE_PROVIDER_EVIDENCE_PIN_JSON,
    MARKETPLACE_EVIDENCE_CHECKS,
    env.MARKETPLACE_PROVIDER_AUTH_SECRET,
    liveReason,
  )
  const checks = await Promise.all([
    check('release_candidate', async () => releaseCandidateConfiguration(
      env.DEPLOY_LANE,
      env.RELEASE_CANDIDATE_SHA,
      env.RELEASE_CANDIDATE_DIGEST,
    )),
    check('take_rate_configuration', async () => takeRateConfigurationFailure(env.AG_TAKE_RATE_BASIS_POINTS)
      ?? Object.freeze({ ok: true })),
    check('selection_policy', async () => Object.freeze({ ok: readSelectionPolicyFromEnv(env) !== null })),
    check('provider_auth_configuration', async () => providerAuthenticationConfiguration(env)),
    check('acos_admission', async () => probeAcosAdmission(
      env.ACOS_ADMISSION, acosDeploymentPin, env.AGENTIC_OS_ADMISSION_AUTH_SECRET,
    )),
    check('registration_sandbox', async () => probeRegistrationSandbox(
      env.COMMERCE_SANDBOX,
      env.DEPLOY_LANE,
      env.RELEASE_CANDIDATE_SHA,
      env.RELEASE_CANDIDATE_DIGEST,
    )),
    check('registry', async () => registryStub(env).health(invocationProofFromResolution(
      await invocationResolution,
      requiredTokens,
    ))),
    check('invocation_catalog', async () => invocationResolution),
    check('invocation_capability_coverage', async () => capabilityCoverage(env)),
    check('mcp_tools', async () => {
      const registered = (await registryStub(env).list()).agents
        .filter(({ registrationState, admissionVerified }) => registrationState === 'active' && admissionVerified)
        .map(({ discoveryTool }) => discoveryTool)
      const names = await listMcpToolNames(env.DOCS_MCP, env.DISCOVERY_PROVIDER_BEARER_TOKEN)
      const missing = [DOCS_INVOCATION_TOOL, ...registered].filter((name) => !names.includes(name))
      return Object.freeze({ ok: missing.length === 0, missing: Object.freeze(missing) })
    }),
    check('discovery_provider_contract', async () => probeCapabilities(
      env.DOCS_MCP,
      'discovery-provider.internal',
      DISCOVERY_PROVIDER_CONTRACT,
      ['mcp-dispatch-evidence-bound'],
    )),
    check('discovery_provider_evidence', async () => convergenceCheck(await discoveryConvergence)),
    check('commerce_provider', async () => probe(env.CHECKOUT_PROVIDER, '/readyz')),
    check('commerce_provider_contract', async () => probeCapabilities(
      env.CHECKOUT_PROVIDER,
      'checkout-provider.internal',
      CHECKOUT_PROVIDER_CONTRACT,
      ['prepare', 'confirm', 'status', 'offer-observe'],
      env.CHECKOUT_PROVIDER_AUTH_SECRET,
    )),
    check('checkout_provider_evidence', async () => convergenceCheck(await checkoutConvergence)),
    check('marketplace_provider', async () => probe(env.MARKETPLACE_PROVIDER, '/readyz')),
    check('marketplace_provider_contract', async () => probeCapabilities(
      env.MARKETPLACE_PROVIDER,
      'marketplace-provider.internal',
      MARKETPLACE_PROVIDER_CONTRACT,
      ['vendor-list', 'vendor-transition-fenced', 'settlement-read'],
      env.MARKETPLACE_PROVIDER_AUTH_SECRET,
    )),
    check('marketplace_provider_evidence', async () => convergenceCheck(await marketplaceConvergence)),
  ])
  const convergence = await Promise.all([discoveryConvergence, checkoutConvergence, marketplaceConvergence])
  const sourceOk = checks.every(({ ok }) => ok)
    && convergence.every(({ source }) => source.state !== 'blocked')
  const liveOk = convergence.every(({ live }) => live.state !== 'blocked')
  const liveReleaseReadiness = Object.freeze({
    ok: liveOk,
    reason: liveOk ? null : liveReason,
    servingCandidateSha: null,
  })
  return Object.freeze({
    ok: sourceOk && liveReleaseReadiness.ok,
    contract: 'commerce.core-readiness/v2',
    lane: env.DEPLOY_LANE,
    releaseCandidateSha: env.RELEASE_CANDIDATE_SHA,
    releaseCandidateDigest: env.RELEASE_CANDIDATE_DIGEST,
    version: env.CF_VERSION_METADATA,
    sourceReadiness: Object.freeze({ ok: sourceOk, checks: Object.freeze(checks) }),
    liveReleaseReadiness,
    convergence: Object.freeze(convergence),
  })
}

async function check(name: string, operation: () => Promise<unknown>): Promise<CheckResult> {
  try {
    const detail = await operation()
    return Object.freeze({ name, ok: resultOk(detail), detail })
  } catch (error) {
    return Object.freeze({ name, ok: false, code: classifyError(error) })
  }
}

function classifyError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown_error'
  if (error.message.includes('pin')) return 'dependency_pin_mismatch'
  if (error.message.includes('catalog')) return 'invocation_catalog_unavailable'
  if (error.message.includes('MCP')) return 'mcp_dependency_unavailable'
  return 'dependency_unavailable'
}
