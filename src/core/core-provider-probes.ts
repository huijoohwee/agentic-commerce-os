import { authenticateCommerceProviderControlRequest } from '../shared/commerce-provider-auth.js'
import { isRecord, readJsonResponse } from '../shared/http.js'
import { blockedConvergenceVerdict, type ConvergenceVerdict } from './convergence-evaluator.js'
import {
  COMMERCE_PRD_REVISION,
  readUpstreamEvidencePin,
  verifyUpstreamRuntimeEvidence,
} from './upstream-evidence.js'

const MAXIMUM_PROVIDER_RESPONSE_BYTES = 1_000_000

export type ProviderConvergence = Readonly<{
  provider: string
  source: ConvergenceVerdict
  live: ConvergenceVerdict
}>

export async function probe(binding: Fetcher, path: string): Promise<unknown> {
  const response = await binding.fetch(new Request(new URL(path, 'https://dependency.internal'), {
    method: 'GET', signal: AbortSignal.timeout(5_000),
  }))
  const payload = await readProviderResponse(response)
  return Object.freeze({ ok: response.ok && isRecord(payload) && payload.ok === true, status: response.status })
}

export async function probeCapabilities(
  binding: Fetcher,
  hostname: string,
  expectedContract: string,
  requiredOperations: readonly string[],
  authenticationSecret?: string,
): Promise<unknown> {
  const unsigned = new Request(`https://${hostname}/v1/capabilities`, {
    method: 'GET', signal: AbortSignal.timeout(5_000),
  })
  const request = authenticationSecret === undefined ? unsigned : await authenticateCommerceProviderControlRequest(
    unsigned, expectedContract, authenticationSecret,
  )
  if (!request) return Object.freeze({ ok: false, missing: Object.freeze([...requiredOperations]) })
  const response = await binding.fetch(request)
  const payload = await readProviderResponse(response)
  const operations = isRecord(payload) && payload.contract === expectedContract && Array.isArray(payload.operations)
    ? payload.operations
    : []
  const missing = requiredOperations.filter((operation) => !operations.includes(operation))
  return Object.freeze({ ok: response.ok && missing.length === 0, missing: Object.freeze(missing) })
}

export async function probeRuntimeEvidence(
  binding: Fetcher,
  hostname: string,
  expectedContract: string,
  evidencePinJson: string,
  requiredChecks: readonly string[],
  authenticationSecret?: string,
): Promise<unknown> {
  const unsigned = new Request(`https://${hostname}/v1/runtime-evidence`, {
    method: 'GET', signal: AbortSignal.timeout(5_000),
  })
  const request = authenticationSecret === undefined ? unsigned : await authenticateCommerceProviderControlRequest(
    unsigned, expectedContract, authenticationSecret,
  )
  if (!request) return Object.freeze({ ok: false, code: 'provider_authentication_unavailable' })
  const response = await binding.fetch(request)
  const payload = await readProviderResponse(response)
  const result = await verifyUpstreamRuntimeEvidence(
    payload,
    expectedContract,
    readUpstreamEvidencePin(evidencePinJson),
    requiredChecks,
  )
  return Object.freeze({ ...result, status: response.status, ok: response.ok && result.ok === true })
}

export async function probeProviderConvergence(
  binding: Fetcher,
  provider: string,
  expectedContract: string,
  evidencePinJson: string,
  requiredChecks: readonly string[],
  authenticationSecret: string | undefined,
  liveReason: string,
): Promise<ProviderConvergence> {
  let source: ConvergenceVerdict
  try {
    const detail = await probeRuntimeEvidence(
      binding,
      provider,
      expectedContract,
      evidencePinJson,
      requiredChecks,
      authenticationSecret,
    )
    const verdict = readVerdict(detail)
    source = verdict && resultOk(detail)
      ? withProvider(verdict, provider)
      : verdict?.state === 'blocked' && providerResponseSucceeded(detail)
        ? withProvider(verdict, provider)
        : blockedConvergenceVerdict(
          provider,
          COMMERCE_PRD_REVISION,
          requiredChecks,
          providerResponseSucceeded(detail)
            ? readResultCode(detail) ?? 'provider_evidence_unavailable'
            : 'provider_evidence_unavailable',
        )
  } catch {
    source = blockedConvergenceVerdict(
      provider,
      COMMERCE_PRD_REVISION,
      requiredChecks,
      'provider_evidence_unavailable',
    )
  }
  return Object.freeze({
    provider,
    source,
    live: blockedConvergenceVerdict(provider, COMMERCE_PRD_REVISION, requiredChecks, liveReason),
  })
}

export function convergenceCheck(convergence: ProviderConvergence): Readonly<Record<string, unknown>> {
  const ok = convergence.source.state !== 'blocked'
  return Object.freeze({ ok, code: ok ? null : convergence.source.reason, verdict: convergence.source })
}

export function resultOk(value: unknown): boolean {
  return isRecord(value) && value.ok === true
}

async function readProviderResponse(response: Response): Promise<unknown> {
  try {
    return await readJsonResponse(response, MAXIMUM_PROVIDER_RESPONSE_BYTES)
  } catch {
    return Object.freeze({ ok: false, code: 'provider_response_invalid' })
  }
}

function readVerdict(value: unknown): ConvergenceVerdict | null {
  return isRecord(value) && isRecord(value.verdict)
    ? value.verdict as unknown as ConvergenceVerdict
    : null
}

function withProvider(verdict: ConvergenceVerdict, provider: string): ConvergenceVerdict {
  return Object.freeze({ ...verdict, provider })
}

function readResultCode(value: unknown): string | null {
  return isRecord(value) && typeof value.code === 'string' ? value.code : null
}

function providerResponseSucceeded(value: unknown): boolean {
  return isRecord(value)
    && typeof value.status === 'number'
    && value.status >= 200
    && value.status < 300
}
