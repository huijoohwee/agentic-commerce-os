/**
 * Thin contract adapters & governed outbound buyer mandate flow delegating to
 * `agentic-gateway/connectors/x402-{qualification,facilitator}` (`0n` spend default).
 */
import {
  qualifyOutboundSpend,
  qualifyPaymentSubmission as gatewayQualifyPaymentSubmission,
  selectAcceptableRequirement,
  verifySpendMandateGrant,
  xrplTransactionHash,
  type OutboundSpendDecision,
  type PaymentPayload,
  type PaymentRequirementsV2,
  type SchemePayloadValidator,
  type SpendMandateGrantV1,
  type X402ErrorCode,
} from 'agentic-gateway/connectors/x402-qualification'
import {
  buildFacilitatorSettleRequest,
  buildFacilitatorVerifyRequest,
  buildJsonRpcCallRequest,
  createX402VerifierGateway as gatewayCreateX402VerifierGateway,
  projectFacilitatorSettleResponse,
  projectFacilitatorSupportedResponse,
  projectFacilitatorVerifyResponse,
  reconcileXrplPayment,
  runX402ClientFlow,
  x402Manifest,
  type ClientFlowOutcome,
  type ClientPaymentJournalPort,
  type ClientPaymentJournalRecord,
  type ClientTransportChallengeOrResult,
  type LocalSignatureVerifyFn,
} from 'agentic-gateway/connectors/x402-facilitator'
import type { A2aTask, SettleResponse } from 'agentic-gateway/connectors/x402-wire'

export {
  buildFacilitatorSettleRequest,
  buildFacilitatorVerifyRequest,
  buildJsonRpcCallRequest,
  projectFacilitatorSettleResponse,
  projectFacilitatorSupportedResponse,
  projectFacilitatorVerifyResponse,
  qualifyOutboundSpend,
  reconcileXrplPayment,
  runX402ClientFlow,
  selectAcceptableRequirement,
  verifySpendMandateGrant,
  x402Manifest,
  xrplTransactionHash,
  type ClientFlowOutcome,
  type ClientPaymentJournalPort,
  type ClientPaymentJournalRecord,
  type ClientTransportChallengeOrResult,
}

type ReservationRequest = Readonly<{
  mode?: 'facilitator' | 'json-rpc' | 'xrpl-rpc'
  operation?: string
  effectKind?: 'x402-verify' | 'x402-settle' | 'x402-finality'
  endpoint: string
}>

export type ReserveEffectFn = (input: ReservationRequest) => Promise<Readonly<{
  effect: ReservationRequest
  quotaDenied: boolean
  remainingAfterReservation: number
  freeTier: boolean
  providerHardCapUsd: number
  reservedCalls: number
  expiresAt?: number
  expiresAtMs?: number
}>>

export async function qualifyPaymentSubmission(input: Readonly<{
  offered: readonly PaymentRequirementsV2[]
  submission: PaymentPayload
  nowMs?: number
  hmacKey?: Uint8Array | string
  hmacSecret?: Uint8Array | string
  expectedTaskId?: string
  expectedInputDigest?: string
  networkAliases?: Readonly<Record<string, string>>
  schemeValidators?: Readonly<Record<string, SchemePayloadValidator>>
  reserveNonce: (entry: {
    network: string
    asset: string
    payer: string
    nonce: string
    expiresAt: number
  }) => Promise<boolean>
}>): Promise<Readonly<
  | {
      ok: true
      matchedRequirement: PaymentRequirementsV2
      payer: string
      nonce: string
      paymentFlow: 'authorization' | 'upfront' | 'escrow'
    }
  | { ok: false; errorCode: X402ErrorCode; reason: string }
>> {
  const secret = input.hmacSecret ?? input.hmacKey
  return gatewayQualifyPaymentSubmission({
    offered: input.offered,
    submission: input.submission,
    ...(input.nowMs !== undefined ? { nowMs: input.nowMs } : {}),
    ...(secret !== undefined ? { hmacSecret: secret } : {}),
    ...(input.expectedTaskId !== undefined ? { expectedTaskId: input.expectedTaskId } : {}),
    ...(input.expectedInputDigest !== undefined ? { expectedInputDigest: input.expectedInputDigest } : {}),
    ...(input.networkAliases !== undefined ? { networkAliases: input.networkAliases } : {}),
    ...(input.schemeValidators !== undefined ? { schemeValidators: input.schemeValidators } : {}),
    reserveNonce: input.reserveNonce,
  })
}

export type VerifierHost = Readonly<{
  X402_FACILITATOR_URL?: string
  X402_VERIFIER_MODE?: 'facilitator' | 'json-rpc' | 'xrpl-rpc'
  X402_VERIFIER_FETCH?: typeof fetch
  X402_VERIFIER_RESERVE?: ReserveEffectFn
}>

export function configuredVerifier(env: VerifierHost) {
  if (!env.X402_FACILITATOR_URL || typeof env.X402_VERIFIER_RESERVE !== 'function') return null
  return createX402VerifierGateway({
    ...(env.X402_VERIFIER_MODE ? { mode: env.X402_VERIFIER_MODE } : {}),
    endpoint: env.X402_FACILITATOR_URL,
    reserve: env.X402_VERIFIER_RESERVE,
  }, env.X402_VERIFIER_FETCH ? { fetchImpl: env.X402_VERIFIER_FETCH } : undefined)
}

// Workers before compatibility date 2026-12-22 reject `redirect: 'error'`, so redirects are refused here.
function refuseRedirects(send?: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    // Only the older Gateway pin needs this adapter. Hand manual requests back unchanged.
    if (init?.redirect === 'manual') return (send ?? globalThis.fetch)(input, init)
    const response = await (send ?? globalThis.fetch)(input, { ...init, redirect: 'manual' })
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      response.body?.cancel().catch(() => {})
      throw Object.assign(new Error('X402_REDIRECT_REFUSED'), { code: 'X402_REDIRECT_REFUSED' })
    }
    return response
  }) as typeof fetch
}

export function createX402VerifierGateway(
  binding: Readonly<{
    mode?: 'facilitator' | 'json-rpc' | 'xrpl-rpc'
    endpoint: string
    localVerify?: LocalSignatureVerifyFn
    reserve: ReserveEffectFn
  }>,
  options?: Readonly<{ fetchImpl?: typeof fetch }>,
) {
  const mode = binding.mode ?? 'facilitator'
  const wrapReserve = async (req: { mode: 'facilitator' | 'json-rpc' | 'xrpl-rpc'; operation: string; endpoint: string }) => {
    const effectKind = req.operation === 'verify'
      ? 'x402-verify'
      : req.operation === 'settle' || req.operation === 'server_info' || req.operation === 'tx'
        ? 'x402-settle'
        : 'x402-finality'
    const effect = Object.freeze({ mode: req.mode, operation: req.operation, effectKind, endpoint: req.endpoint })
    const lease = await binding.reserve(effect)
    const expiresAt = lease?.expiresAt ?? lease?.expiresAtMs
    if (lease?.effect !== effect || lease.quotaDenied !== true ||
        !Number.isSafeInteger(lease.remainingAfterReservation) || lease.remainingAfterReservation < 0 ||
        expiresAt === undefined || !Number.isSafeInteger(expiresAt) ||
        (lease.expiresAtMs !== undefined && expiresAt !== lease.expiresAtMs)) {
      throw Error('X402_ZERO_COST_RESERVATION_REQUIRED')
    }
    return {
      freeTier: lease.freeTier,
      providerHardCapUsd: lease.providerHardCapUsd,
      reservedCalls: lease.reservedCalls,
      expiresAt,
    }
  }
  const gatewayBinding = mode === 'facilitator'
    ? { mode: 'facilitator' as const, endpoint: binding.endpoint, reserve: wrapReserve }
    : {
        mode,
        endpoint: binding.endpoint,
        ...(binding.localVerify !== undefined ? { localVerify: binding.localVerify } : {}),
        reserve: wrapReserve,
      }
  return gatewayCreateX402VerifierGateway(
    gatewayBinding,
    { fetchImpl: refuseRedirects(options?.fetchImpl) },
  )
}

export async function executeGovernedOutboundX402Purchase(input: Readonly<{
  intentKey: string
  callerType?: 'direct' | 'sandbox'
  grant?: SpendMandateGrantV1 | null
  grantSignatureHex?: string
  ownerPublicKey?: CryptoKey | JsonWebKey
  budgetLedger?: {
    reserve(req: { grantId: string; intentKey: string; amountAtomic: string; maxWindowAtomic: string }): Promise<boolean>
  }
  cartContents?: Record<string, unknown>
  journal?: ClientPaymentJournalPort
  sendRequest: (payment?: PaymentPayload) => Promise<ClientTransportChallengeOrResult>
  readbackTask?: (taskId: string) => Promise<A2aTask>
  checkFinality?: (tx: { network: string; transaction: string }) => Promise<{ finalized: boolean; reverted: boolean }>
  signer: {
    sign(req: { accepted: PaymentRequirementsV2; taskId?: string }): Promise<{
      payload: PaymentPayload
      nonce: string
      validBeforeSec: number
    }>
  }
  nowMs?: () => number
}>): Promise<ClientFlowOutcome> {
  const nowFn = input.nowMs ?? (() => Date.now())
  const callerType = input.callerType ?? 'direct'
  const memoryStore = new Map<string, ClientPaymentJournalRecord>()
  const journal: ClientPaymentJournalPort = input.journal ?? {
    async get(key) { return memoryStore.get(key) ?? null },
    async put(record) { memoryStore.set(record.intentKey, record) },
  }

  return runX402ClientFlow({
    intentKey: input.intentKey,
    journal,
    nowMs: nowFn,
    sendRequest: async (payment) => {
      const res = await input.sendRequest(payment)
      if (res.type === 'challenge' && res.challenge && !res.accepted && input.grant) {
        const chosen = selectAcceptableRequirement(res.challenge.accepts, input.grant)
        if (chosen) return { ...res, accepted: chosen }
      }
      return res
    },
    ...(input.readbackTask !== undefined ? { readbackTask: input.readbackTask } : {}),
    ...(input.checkFinality !== undefined ? { checkFinality: input.checkFinality } : {}),
    qualifySpend: async (accepted): Promise<OutboundSpendDecision> => {
      const now = nowFn()
      const expExtra = accepted.extra?.expiresAt
      const quoteExpiresAtMs = typeof expExtra === 'number' && Number.isFinite(expExtra)
        ? expExtra
        : now + (accepted.maxTimeoutSeconds ?? 600) * 1_000
      return qualifyOutboundSpend({
        accepted,
        grant: input.grant ?? null,
        ...(input.grantSignatureHex !== undefined ? { grantSignatureHex: input.grantSignatureHex } : {}),
        ...(input.ownerPublicKey !== undefined ? { ownerPublicKey: input.ownerPublicKey } : {}),
        callerType,
        nowMs: now,
        quoteExpiresAtMs,
        ...(input.cartContents !== undefined ? { cartContents: input.cartContents } : {}),
        intentKey: input.intentKey,
        ...(input.budgetLedger !== undefined ? { budgetLedger: input.budgetLedger } : {}),
      })
    },
    signer: input.signer,
  })
}

export type { SettleResponse }
