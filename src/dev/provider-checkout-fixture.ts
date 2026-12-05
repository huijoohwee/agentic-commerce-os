import { CHECKOUT_PROVIDER_CONTRACT } from '../core/provider-contract.js'
import {
  GUARDRAIL_RECEIPT_SCHEMA,
  SETTLEMENT_RECEIPT_SCHEMA,
  digestGuardrailReceipt,
  digestSettlementReceipt,
  type GuardrailReceipt,
  type SettlementReceipt,
} from '../core/checkout-receipts.js'
import {
  operationalEvidenceResponseHeaders,
  type OperationalEvidenceBinding,
} from '../core/provider-operation-gate.js'
import type { ClaimMutationPermit } from '../domain/authoring-claim-policy.js'
import { sha256Hex } from '../shared/digest.js'
import { isHttpFailure, readJsonObject } from '../shared/http.js'
import { devAuthoringHeaders } from './authoring-fence.js'
import { DEV_CHECKOUT_EVIDENCE_PIN, checkoutOperationBinding } from './provider-evidence.js'

const DEV_SETTLEMENTS = new Map<string, SettlementReceipt>()

export async function checkoutPrepareResponse(request: Request): Promise<Response> {
  const operation = await checkoutOperationBinding(request)
  if (!operation) return providerError(CHECKOUT_PROVIDER_CONTRACT, 'operational_evidence_binding_invalid', 409)
  request = operation.request
  const binding = operation.binding
  const body = await bodyRecord(request)
  if (!body
    || Object.keys(body).sort().join(',') !== 'agentId,amountMinor,budgetMinor,checkoutId,contract,currency,idempotencyKey,intentId,offerId,offerProviderRevision,offerReceiptDigest'
    || body.contract !== CHECKOUT_PROVIDER_CONTRACT
    || !validIdentifier(body.checkoutId)
    || !validIdentifier(body.intentId)
    || !validIdentifier(body.agentId)
    || !validIdentifier(body.offerId)
    || !validSha256(body.offerReceiptDigest)
    || !Number.isSafeInteger(body.amountMinor)
    || Number(body.amountMinor) <= 0
    || !Number.isSafeInteger(body.budgetMinor)
    || Number(body.budgetMinor) <= 0
    || Number(body.amountMinor) > Number(body.budgetMinor)
    || typeof body.currency !== 'string'
    || !/^[A-Z]{3}$/u.test(body.currency)) {
    return providerError(CHECKOUT_PROVIDER_CONTRACT, 'checkout_prepare_malformed', 400, binding)
  }
  const partial: Omit<GuardrailReceipt, 'receiptDigest'> = Object.freeze({
    schema: GUARDRAIL_RECEIPT_SCHEMA,
    receiptId: `guardrail-${(await sha256Hex(String(body.checkoutId))).slice(0, 32)}`,
    checkoutId: body.checkoutId,
    intentId: body.intentId,
    agentId: body.agentId,
    offerReceiptDigest: body.offerReceiptDigest,
    amountMinor: Number(body.amountMinor),
    budgetMinor: Number(body.budgetMinor),
    currency: body.currency,
    providerRevision: DEV_CHECKOUT_EVIDENCE_PIN.sourceRevision,
  })
  const guardrailReceipt: GuardrailReceipt = Object.freeze({
    ...partial,
    receiptDigest: await digestGuardrailReceipt(partial),
  })
  return providerJson({
    ok: true,
    contract: CHECKOUT_PROVIDER_CONTRACT,
    guardrailPassed: true,
    guardrailReceipt,
  }, 200, binding)
}

export async function checkoutConfirmResponse(request: Request): Promise<Response> {
  const operation = await checkoutOperationBinding(request)
  if (!operation) return providerError(CHECKOUT_PROVIDER_CONTRACT, 'operational_evidence_binding_invalid', 409)
  request = operation.request
  const binding = operation.binding
  const body = await bodyRecord(request)
  if (!body
    || Object.keys(body).sort().join(',') !== 'amountMinor,checkoutId,contract,currency,guardrailReceipt,guardrailReceiptDigest,humanConfirmationDigest,idempotencyKey,offerId'
    || body.contract !== CHECKOUT_PROVIDER_CONTRACT
    || !validIdentifier(body.checkoutId)
    || !validIdentifier(body.offerId)
    || !Number.isSafeInteger(body.amountMinor)
    || Number(body.amountMinor) <= 0
    || typeof body.currency !== 'string'
    || !/^[A-Z]{3}$/u.test(body.currency)
    || typeof body.idempotencyKey !== 'string'
    || body.idempotencyKey.length < 1
    || body.idempotencyKey.length > 256
    || !validSha256(body.humanConfirmationDigest)
    || !validSha256(body.guardrailReceiptDigest)) {
    return providerError(CHECKOUT_PROVIDER_CONTRACT, 'checkout_confirmation_malformed', 400, binding)
  }
  const prior = DEV_SETTLEMENTS.get(body.idempotencyKey)
  if (prior) {
    const sameRequest = prior.checkoutId === body.checkoutId
      && prior.offerId === body.offerId
      && prior.amountMinor === body.amountMinor
      && prior.currency === body.currency
      && prior.humanConfirmationDigest === body.humanConfirmationDigest
      && prior.guardrailReceiptDigest === body.guardrailReceiptDigest
    return sameRequest
      ? settlementResponse(prior, binding)
      : providerError(CHECKOUT_PROVIDER_CONTRACT, 'checkout_confirmation_precondition_failed', 409, binding)
  }
  const partial: Omit<SettlementReceipt, 'receiptDigest'> = Object.freeze({
    schema: SETTLEMENT_RECEIPT_SCHEMA,
    settlementId: `settlement-${(await sha256Hex(body.idempotencyKey)).slice(0, 32)}`,
    checkoutId: body.checkoutId,
    offerId: body.offerId,
    amountMinor: Number(body.amountMinor),
    currency: body.currency,
    idempotencyKey: body.idempotencyKey,
    humanConfirmationDigest: body.humanConfirmationDigest,
    guardrailReceiptDigest: body.guardrailReceiptDigest,
    providerRevision: DEV_CHECKOUT_EVIDENCE_PIN.sourceRevision,
    state: 'settled',
  })
  const receipt: SettlementReceipt = Object.freeze({
    ...partial,
    receiptDigest: await digestSettlementReceipt(partial),
  })
  DEV_SETTLEMENTS.set(body.idempotencyKey, receipt)
  return settlementResponse(receipt, binding)
}

export async function checkoutStatusResponse(request: Request): Promise<Response> {
  const operation = await checkoutOperationBinding(request)
  if (!operation) return providerError(CHECKOUT_PROVIDER_CONTRACT, 'operational_evidence_binding_invalid', 409)
  request = operation.request
  const binding = operation.binding
  const url = new URL(request.url)
  const idempotencyKey = url.searchParams.get('idempotencyKey')
  if (!idempotencyKey || [...url.searchParams.keys()].join(',') !== 'idempotencyKey') {
    return providerError(CHECKOUT_PROVIDER_CONTRACT, 'checkout_status_malformed', 400, binding)
  }
  const receipt = DEV_SETTLEMENTS.get(idempotencyKey)
  return receipt
    ? settlementResponse(receipt, binding)
    : providerError(CHECKOUT_PROVIDER_CONTRACT, 'settlement_not_found', 404, binding)
}

export async function offerObservationResponse(request: Request): Promise<Response> {
  const operation = await checkoutOperationBinding(request)
  if (!operation) return providerError(CHECKOUT_PROVIDER_CONTRACT, 'operational_evidence_binding_invalid', 409)
  request = operation.request
  const binding = operation.binding
  const url = new URL(request.url)
  const offerId = decodeURIComponent(url.pathname.split('/')[4] ?? '')
  const agentId = url.searchParams.get('agentId')
  if (!validIdentifier(offerId) || !validIdentifier(agentId)) {
    return providerError(CHECKOUT_PROVIDER_CONTRACT, 'offer_observation_malformed', 400, binding)
  }
  return providerJson({
    ok: true,
    contract: CHECKOUT_PROVIDER_CONTRACT,
    observed: { priceMinor: 12_500, available: true },
  }, 200, binding)
}

export function validIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value)
}

export function validSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

export async function bodyRecord(request: Request, maximumBytes?: number): Promise<Record<string, unknown> | null> {
  const body = await readJsonObject(request, maximumBytes)
  return isHttpFailure(body) ? null : body
}

export function providerJson(
  value: unknown,
  status: number,
  binding: OperationalEvidenceBinding,
  permit: ClaimMutationPermit | null = null,
): Response {
  return Response.json(value, { status, headers: providerHeaders(binding, permit) })
}

export function providerError(
  contract: string,
  code: string,
  status: number,
  binding?: OperationalEvidenceBinding,
  permit: ClaimMutationPermit | null = null,
): Response {
  const init: ResponseInit = binding
    ? { status, headers: providerHeaders(binding, permit) }
    : { status }
  return Response.json({ ok: false, contract, code }, init)
}

function settlementResponse(receipt: SettlementReceipt, binding: OperationalEvidenceBinding): Response {
  return providerJson({ ok: true, contract: CHECKOUT_PROVIDER_CONTRACT, settlementReceipt: receipt }, 200, binding)
}

function providerHeaders(binding: OperationalEvidenceBinding, permit: ClaimMutationPermit | null): Headers {
  const headers = new Headers(operationalEvidenceResponseHeaders(binding))
  for (const [name, value] of Object.entries(devAuthoringHeaders(permit))) headers.set(name, value)
  return headers
}
