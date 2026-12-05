import { computeAtomicMarkup, type SettlementFeeMode } from '../core/take-rate.ts'
import {
  qualifyPaymentSubmission,
  type PaymentPayload,
  type PaymentRequirementsV2,
  type QuoteClaims,
  type SettleResponse,
  type X402ErrorCode,
} from './x402-protocol-contract.ts'

export type X402NonceClaimResult =
  | Readonly<{ status: 'claimed' }>
  | Readonly<{ status: 'idempotent-replay'; state: 'settled' | 'settlement_pending'; settleResponse: SettleResponse; cachedOutput?: unknown }>
  | Readonly<{ status: 'duplicate-nonce' }>

export type X402SettlementRecordInput = Readonly<{
  settlementId: string
  taskId: string
  skuId: string
  agentId: string
  scheme: string
  network: string
  asset: string
  payTo: string
  payer: string
  nonce: string
  requestDigest: string
  settledAmountAtomic: string
  feeMode: SettlementFeeMode
  appliedRateBasisPoints: number
  markupAtomic: string
  txHash: string
  state: 'settled' | 'settlement_pending' | 'failed'
  settleResponse: SettleResponse
  cachedOutput?: unknown
  recordedAtMs: number
}>

export type X402AssetPeriodTotal = Readonly<{
  network: string
  asset: string
  lineCount: number
  settledAmountAtomic: string
  summedMarkupAtomic: string
}>

export interface X402JournalBackend {
  reserveQuotes(quotes: readonly QuoteClaims[]): Promise<Readonly<{ ok: true; reservedCount: number }>>
  claimSubmissionNonce(input: Readonly<{
    network: string
    asset: string
    payer: string
    nonce: string
    taskId: string
    requestDigest: string
    expiresAtMs: number
  }>): Promise<X402NonceClaimResult>
  recordSettlementOutcome(input: X402SettlementRecordInput): Promise<Readonly<{ ok: boolean; idempotent?: boolean; code?: string }>>
  readAssetPeriod(startInclusiveMs: number, endExclusiveMs: number): Promise<Readonly<{
    ok: boolean
    lineCount: number
    totalsByAsset: Readonly<Record<string, X402AssetPeriodTotal>>
  }>>
}

export async function executeMonetizedX402Submission<Output>(input: Readonly<{
  skuId: string
  agentId: string
  feeMode: SettlementFeeMode
  rateBasisPoints: number
  markupAtomic?: string
  taskId: string
  requestDigest: string
  offered: readonly PaymentRequirementsV2[]
  submission: PaymentPayload
  hmacKey?: Uint8Array | string
  nowMs?: number
  journal: X402JournalBackend
  verifier: Readonly<{
    verify(req: Readonly<{ x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 }>): Promise<Readonly<{ isValid: boolean; invalidReason?: string; payer?: string }>>
    settle(req: Readonly<{ x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 }>): Promise<SettleResponse & Readonly<{ pending: boolean }>>
  }>
  fulfill: () => Promise<Output>
}>): Promise<
  | Readonly<{ ok: true; state: 'settled' | 'settlement_pending'; receipt: SettleResponse; output: Output | undefined; replayed: boolean }>
  | Readonly<{ ok: false; errorCode: X402ErrorCode; reason: string; receipt?: SettleResponse }>
> {
  const nowMs = input.nowMs ?? Date.now()
  let replayHit: Extract<X402NonceClaimResult, { status: 'idempotent-replay' }> | null = null
  const qualified = await qualifyPaymentSubmission({
    offered: input.offered,
    submission: input.submission,
    nowMs,
    ...(input.hmacKey !== undefined ? { hmacKey: input.hmacKey } : {}),
    expectedTaskId: input.taskId,
    expectedInputDigest: input.requestDigest,
    reserveNonce: async (entry) => {
      const claim = await input.journal.claimSubmissionNonce({
        network: entry.network,
        asset: entry.asset,
        payer: entry.payer,
        nonce: entry.nonce,
        taskId: input.taskId,
        requestDigest: input.requestDigest,
        expiresAtMs: entry.expiresAt,
      })
      if (claim.status === 'idempotent-replay') {
        replayHit = claim
        return true
      }
      return claim.status === 'claimed'
    },
  })
  if (!qualified.ok) return qualified
  if (replayHit !== null) {
    const hit = replayHit as Extract<X402NonceClaimResult, { status: 'idempotent-replay' }>
    return Object.freeze({
      ok: true,
      state: hit.state,
      receipt: hit.settleResponse,
      output: hit.cachedOutput as Output | undefined,
      replayed: true,
    })
  }

  let computedMarkupAtomic: string
  try {
    computedMarkupAtomic = computeAtomicMarkup(qualified.matchedRequirement.amount, input.rateBasisPoints, input.feeMode)
  } catch {
    return Object.freeze({ ok: false, errorCode: 'SETTLEMENT_FAILED', reason: 'x402_fee_configuration_invalid' })
  }
  if (input.markupAtomic !== undefined && input.markupAtomic !== computedMarkupAtomic) {
    return Object.freeze({ ok: false, errorCode: 'SETTLEMENT_FAILED', reason: 'x402_markup_mismatch' })
  }

  const req = {
    x402Version: input.submission.x402Version,
    paymentPayload: input.submission,
    paymentRequirements: qualified.matchedRequirement,
  }
  let output: Output | undefined
  let settled: SettleResponse & Readonly<{ pending: boolean }>

  if (qualified.paymentFlow === 'upfront') {
    settled = await input.verifier.settle(req)
    if (!settled.success && !settled.pending) {
      return Object.freeze({
        ok: false,
        errorCode: mapFacilitatorReason(settled.errorReason),
        reason: settled.errorReason ?? 'upfront settlement failed',
        receipt: settled,
      })
    }
    if (settled.success) output = await input.fulfill()
  } else {
    const check = await input.verifier.verify(req)
    if (!check.isValid) {
      return Object.freeze({
        ok: false,
        errorCode: mapFacilitatorReason(check.invalidReason),
        reason: check.invalidReason ?? 'facilitator verification rejected payment',
      })
    }
    output = await input.fulfill()
    settled = await input.verifier.settle(req)
    if (!settled.success && !settled.pending) {
      return Object.freeze({
        ok: false,
        errorCode: mapFacilitatorReason(settled.errorReason),
        reason: settled.errorReason ?? 'settlement failed',
        receipt: settled,
      })
    }
  }

  const state = settled.pending ? 'settlement_pending' : 'settled'
  const journalResult = await input.journal.recordSettlementOutcome({
    settlementId: `x402-${input.taskId}-${qualified.nonce.slice(0, 24)}`,
    taskId: input.taskId,
    skuId: input.skuId,
    agentId: input.agentId,
    scheme: qualified.matchedRequirement.scheme,
    network: qualified.matchedRequirement.network,
    asset: qualified.matchedRequirement.asset,
    payTo: qualified.matchedRequirement.payTo,
    payer: settled.payer ?? qualified.payer,
    nonce: qualified.nonce,
    requestDigest: input.requestDigest,
    settledAmountAtomic: qualified.matchedRequirement.amount,
    feeMode: input.feeMode,
    appliedRateBasisPoints: input.rateBasisPoints,
    markupAtomic: computedMarkupAtomic,
    txHash: settled.transaction,
    state,
    settleResponse: settled,
    cachedOutput: output,
    recordedAtMs: nowMs,
  })
  if (!journalResult.ok) {
    return Object.freeze({
      ok: false,
      errorCode: 'SETTLEMENT_FAILED',
      reason: journalResult.code ?? 'x402_journal_persist_failed',
      receipt: settled,
    })
  }

  return Object.freeze({ ok: true, state, receipt: settled, output, replayed: false })
}

function mapFacilitatorReason(reason?: string): X402ErrorCode {
  if (!reason) return 'SETTLEMENT_FAILED'
  const lower = reason.toLowerCase()
  if (lower.includes('insufficient')) return 'INSUFFICIENT_FUNDS'
  if (lower.includes('expired')) return 'EXPIRED_PAYMENT'
  if (lower.includes('nonce') || lower.includes('duplicate')) return 'DUPLICATE_NONCE'
  if (lower.includes('network')) return 'NETWORK_MISMATCH'
  if (lower.includes('amount')) return 'INVALID_AMOUNT'
  if (lower.includes('sig')) return 'INVALID_SIGNATURE'
  return 'SETTLEMENT_FAILED'
}
