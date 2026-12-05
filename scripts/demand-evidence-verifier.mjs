import { createPublicKey, verify } from 'node:crypto'
import { types } from 'node:util'

const text = value => typeof value === 'string' && value.length <= 512 && value.trim().length > 0
  && Buffer.byteLength(value, 'utf8') <= 512
const digest = value => typeof value === 'string' && /^sha256:[0-9a-f]{64}$/u.test(value)
const caip2 = value => typeof value === 'string' && /^[a-z0-9-]{2,32}:[a-zA-Z0-9._-]{1,64}$/u.test(value)
const positiveAtomic = value => typeof value === 'string' && /^[1-9]\d{0,77}$/u.test(value)
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const V1_PAYMENT_FIELDS = Object.freeze(['receipt', 'status', 'amountMinor', 'currency', 'acceptanceNote', 'signature'])
const V2_X402_PAYMENT_FIELDS = Object.freeze([
  'rail', 'receipt', 'status', 'scheme', 'network', 'asset',
  'amountAtomic', 'payTo', 'payer', 'txHash', 'acceptanceNote', 'signature',
])

function snapshotPayment(value) {
  if (!value || typeof value !== 'object' || types.isProxy(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return null
  const descriptors = Object.getOwnPropertyDescriptors(value)
  const fields = descriptors.rail?.enumerable && Object.hasOwn(descriptors.rail, 'value') && descriptors.rail.value === 'x402'
    ? V2_X402_PAYMENT_FIELDS
    : V1_PAYMENT_FIELDS
  if (Reflect.ownKeys(descriptors).length !== fields.length
    || !fields.every(field => descriptors[field]?.enumerable && Object.hasOwn(descriptors[field], 'value'))) return null
  return Object.freeze(Object.fromEntries(fields.map(field => [field, descriptors[field].value])))
}

// Fixed signing bytes for an independent payment verifier. This constructs no authority.
// evidenceDigest comes from the ranker's exact byte snapshot, never reserialized JSON.
export function paymentAttestationMessage(verifierId, receipt, context, payment) {
  if (!text(verifierId) || !text(context?.candidateId) || !digest(context?.claimDigest)
    || !digest(context?.evidenceDigest) || receipt?.candidate?.id !== context.candidateId
    || receipt.candidate.claimDigest !== context.claimDigest
    || ![receipt.provider, receipt.providerReceipt, receipt.payer, receipt.paidArtifact,
      payment?.receipt, payment?.acceptanceNote].every(text)
    || payment.status !== 'collected') throw new Error('demand_payment_binding_invalid')
  if (payment?.rail === 'x402') {
    if (![payment.scheme, payment.asset, payment.payTo, payment.payer, payment.txHash].every(text)
      || !caip2(payment.network)
      || !positiveAtomic(payment.amountAtomic)
      || payment.txHash !== receipt.providerReceipt) throw new Error('demand_payment_binding_invalid')
    return Buffer.from(JSON.stringify([
      'commerce-demand-payment/v2', verifierId, context.candidateId, context.claimDigest,
      context.evidenceDigest, receipt.provider, receipt.providerReceipt, receipt.payer,
      receipt.paidArtifact, payment.receipt, payment.status, payment.scheme, payment.network,
      payment.asset, payment.amountAtomic, payment.payTo, payment.payer, payment.txHash,
      payment.acceptanceNote,
    ]), 'utf8')
  }
  if (!Number.isSafeInteger(payment?.amountMinor) || payment.amountMinor <= 0
    || typeof payment.currency !== 'string' || !/^[A-Z]{3}$/u.test(payment.currency)) {
    throw new Error('demand_payment_binding_invalid')
  }
  return Buffer.from(JSON.stringify([
    'commerce-demand-payment/v1', verifierId, context.candidateId, context.claimDigest,
    context.evidenceDigest, receipt.provider, receipt.providerReceipt, receipt.payer,
    receipt.paidArtifact, payment.receipt, payment.status, payment.amountMinor,
    payment.currency, payment.acceptanceNote,
  ]), 'utf8')
}

function snapshotExact(value, fields) {
  if (!value || typeof value !== 'object' || types.isProxy(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return null
  const descriptors = Object.getOwnPropertyDescriptors(value)
  if (Reflect.ownKeys(descriptors).length !== fields.length
    || !fields.every(field => descriptors[field]?.enumerable && Object.hasOwn(descriptors[field], 'value'))) return null
  return Object.freeze(Object.fromEntries(fields.map(field => [field, descriptors[field].value])))
}

export function createDemandEvidenceVerifier({
  verifierId, publicKey, readPaymentAttestation, readDemandEvidence,
} = {}) {
  if (!text(verifierId) || typeof readPaymentAttestation !== 'function'
    || typeof readDemandEvidence !== 'function') throw new Error('demand_verifier_configuration_invalid')
  let key
  try { key = createPublicKey(publicKey) } catch { throw new Error('demand_verifier_public_key_invalid') }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('demand_verifier_key_type_invalid')
  const rejected = reason => Object.freeze({
    verified: false, verifier: verifierId, receipt: `rejected:${reason}`,
  })

  return function verifyDemandEvidence(receipt, context) {
    const observed = Date.parse(receipt?.observedAt)
    const evaluated = Date.parse(context?.evaluatedAt)
    if (!Number.isFinite(observed) || !Number.isFinite(evaluated)
      || observed > evaluated || evaluated - observed > MAX_AGE_MS) return rejected('stale')
    if (receipt?.schema !== 'agentic-os-demand-evidence/v1'
      || receipt.status !== 'verified') return rejected('receipt-invalid')
    let payment
    try {
      payment = snapshotPayment(readPaymentAttestation(receipt, context))
    } catch { return rejected('payment-unavailable') }
    if (!payment) return rejected('payment-invalid')
    let message
    try { message = paymentAttestationMessage(verifierId, receipt, context, payment) }
    catch { return rejected('payment-invalid') }
    if (typeof payment.signature !== 'string'
      || !/^[A-Za-z0-9+/]{86}==$/u.test(payment.signature)) return rejected('signature-invalid')
    const signature = Buffer.from(payment.signature, 'base64')
    if (signature.toString('base64') !== payment.signature
      || !verify(null, message, key, signature)) return rejected('signature-invalid')

    let demand
    try { demand = snapshotExact(readDemandEvidence(), [
      'ok', 'principalsWithTwoOrMoreSettlements', 'principalIdentityBasis',
      'externalPrincipalDistinction', 'reportedAs',
    ]) } catch { return rejected('demand-read-unavailable') }
    if (demand?.ok !== true || !Number.isSafeInteger(demand.principalsWithTwoOrMoreSettlements)
      || demand.principalsWithTwoOrMoreSettlements < 0
      || demand.principalIdentityBasis !== 'registered-agent-identifier'
      || demand.externalPrincipalDistinction !== 'unvalidated'
      || demand.reportedAs !== 'capability') return rejected('demand-read-invalid')
    return Object.freeze({ verified: true, verifier: verifierId, receipt: payment.receipt })
  }
}
