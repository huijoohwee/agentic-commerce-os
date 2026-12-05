import { sha256Hex } from '../shared/digest.ts'
import {
  atomicAmount,
  canonicalJsonSha256Hex,
  verifyQuoteCommitment,
  x402CanonicalJson,
  type PaymentPayload,
  type PaymentRequirementsV2,
  type QuoteClaims,
  type ReserveEffectFn,
  type SettleResponse,
  type SpendMandateGrantV1,
  type X402ErrorCode,
} from './x402-protocol-contract.ts'

const CAIP2_PATTERN = /^[a-z0-9-]{2,32}:[a-zA-Z0-9._-]{1,64}$/u
const ATOMIC_UINT_PATTERN = /^(?:0|[1-9]\d{0,77})$/u
const MAX_GATEWAY_RESPONSE_BYTES = 480_000
const XRPL_TX_PREFIX = new Uint8Array([0x54, 0x58, 0x4e, 0x00])

export async function xrplTransactionHash(signedTxBlobHex: string): Promise<string> {
  const clean = signedTxBlobHex.startsWith('0x') ? signedTxBlobHex.slice(2) : signedTxBlobHex
  const txBytes = hexToBytes(clean)
  if (!txBytes || txBytes.byteLength < 1 || txBytes.byteLength > 16_384) throw new Error('INVALID_SIGNATURE')
  const preimage = new Uint8Array(XRPL_TX_PREFIX.length + txBytes.length)
  preimage.set(XRPL_TX_PREFIX, 0)
  preimage.set(txBytes, XRPL_TX_PREFIX.length)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-512', preimage))
  return Array.from(digest.slice(0, 32), b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
}

export async function verifySpendMandateGrant(
  grant: SpendMandateGrantV1,
  signatureHex: string,
  ownerPublicKey: CryptoKey | JsonWebKey,
): Promise<boolean> {
  if (!grant || grant.schema !== 'agentic-x402-spend-grant/v1' || typeof signatureHex !== 'string') return false
  try {
    const sigBytes = hexToBytes(signatureHex)
    if (!sigBytes) return false
    let key: CryptoKey
    let verifyAlg: AlgorithmIdentifier | EcdsaParams = { name: 'Ed25519' }
    if (isCryptoKey(ownerPublicKey)) {
      key = ownerPublicKey
      if (key.algorithm.name === 'ECDSA') verifyAlg = { name: 'ECDSA', hash: 'SHA-256' }
    } else if (ownerPublicKey.kty === 'OKP' && ownerPublicKey.crv === 'Ed25519') {
      key = await crypto.subtle.importKey('jwk', ownerPublicKey, { name: 'Ed25519' }, false, ['verify'])
    } else if (ownerPublicKey.kty === 'EC' && ownerPublicKey.crv === 'P-256') {
      key = await crypto.subtle.importKey('jwk', ownerPublicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
      verifyAlg = { name: 'ECDSA', hash: 'SHA-256' }
    } else {
      return false
    }
    return await crypto.subtle.verify(verifyAlg, key, copyBytes(sigBytes), new TextEncoder().encode(x402CanonicalJson(grant)))
  } catch {
    return false
  }
}

export async function qualifyPaymentSubmission(input: Readonly<{
  offered: readonly PaymentRequirementsV2[]
  submission: PaymentPayload
  nowMs?: number
  hmacKey?: Uint8Array | string
  expectedTaskId?: string
  expectedInputDigest?: string
  reserveNonce: (entry: Readonly<{
    network: string
    asset: string
    payer: string
    nonce: string
    expiresAt: number
  }>) => Promise<boolean>
}>): Promise<
  | Readonly<{ ok: true; matchedRequirement: PaymentRequirementsV2; payer: string; nonce: string; paymentFlow: 'authorization' | 'upfront' | 'escrow' }>
  | Readonly<{ ok: false; errorCode: X402ErrorCode; reason: string }>
> {
  const nowMs = input.nowMs ?? Date.now()
  const sub = input.submission
  const submittedNetwork = sub.accepted?.network ?? sub.network ?? ''
  const submittedScheme = sub.accepted?.scheme ?? sub.scheme ?? ''
  if (!submittedNetwork || !CAIP2_PATTERN.test(submittedNetwork)) {
    return Object.freeze({ ok: false, errorCode: 'NETWORK_MISMATCH', reason: 'submitted network is not valid CAIP-2' })
  }
  const networkMatches = input.offered.filter(req => req.network === submittedNetwork && req.scheme === submittedScheme)
  if (networkMatches.length === 0) {
    return Object.freeze({ ok: false, errorCode: 'NETWORK_MISMATCH', reason: 'no offered requirement matches (scheme, network)' })
  }
  const auth = isPlainRecord(sub.payload.authorization) ? sub.payload.authorization : null
  const submittedAmount = sub.accepted?.amount ?? (auth && typeof auth.value === 'string' ? auth.value : null)
  const submittedPayTo = sub.accepted?.payTo ?? (auth && typeof auth.to === 'string' ? auth.to : null)
  const submittedAsset = sub.accepted?.asset ?? null
  if (submittedAmount !== null) {
    try { atomicAmount(submittedAmount) } catch {
      return Object.freeze({ ok: false, errorCode: 'INVALID_AMOUNT', reason: 'submitted amount is not an atomic integer string' })
    }
  }
  const submittedResource = isPlainRecord(sub.resource) && typeof sub.resource.url === 'string'
    ? sub.resource.url
    : typeof sub.accepted?.extra?.resource === 'string'
      ? sub.accepted.extra.resource
      : typeof sub.accepted?.extra?.resourceUrl === 'string'
        ? sub.accepted.extra.resourceUrl
        : ''
  const reqResource = (req: PaymentRequirementsV2): string =>
    typeof req.extra?.resource === 'string'
      ? req.extra.resource
      : typeof req.extra?.resourceUrl === 'string'
        ? req.extra.resourceUrl
        : ''
  const assetPayToMatches = networkMatches.filter(req =>
    (submittedAsset === null || req.asset === submittedAsset)
    && (submittedPayTo === null || req.payTo === submittedPayTo),
  )
  const resourceMatches = assetPayToMatches.filter(req => {
    const offeredRes = reqResource(req)
    return !submittedResource || !offeredRes || submittedResource === offeredRes
  })
  if (assetPayToMatches.length > 0 && resourceMatches.length === 0) {
    return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'submitted resource does not match offered resource' })
  }
  const exact = resourceMatches.find(req => submittedAmount === null || req.amount === submittedAmount)
  if (!exact) {
    return Object.freeze({ ok: false, errorCode: 'INVALID_AMOUNT', reason: 'submitted payment tuple does not match offered tier amount/asset/payTo' })
  }
  if (auth && typeof auth.value === 'string' && auth.value !== exact.amount) {
    return Object.freeze({ ok: false, errorCode: 'INVALID_AMOUNT', reason: 'authorization.value mismatches accepted.amount' })
  }
  if (auth && typeof auth.to === 'string' && auth.to.toLowerCase() !== exact.payTo.toLowerCase()) {
    return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'authorization.to mismatches payTo' })
  }
  const validBeforeSec = auth && typeof auth.validBefore === 'string' && /^\d+$/u.test(auth.validBefore)
    ? Number(auth.validBefore)
    : Math.floor(nowMs / 1_000) + exact.maxTimeoutSeconds
  const validAfterSec = auth && typeof auth.validAfter === 'string' && /^\d+$/u.test(auth.validAfter)
    ? Number(auth.validAfter)
    : 0
  if (nowMs >= validBeforeSec * 1_000 || nowMs < validAfterSec * 1_000) {
    return Object.freeze({ ok: false, errorCode: 'EXPIRED_PAYMENT', reason: 'payment authorization window expired or not yet active' })
  }
  const extra = exact.extra ?? {}
  const expectedResource = reqResource(exact)
  if (input.hmacKey !== undefined) {
    const subExtra = isPlainRecord(sub.accepted?.extra) ? sub.accepted.extra : {}
    const quoteExtra = typeof subExtra.quoteCommitment === 'string' ? subExtra : extra
    const commitment = typeof quoteExtra.quoteCommitment === 'string' ? quoteExtra.quoteCommitment : ''
    const quoteId = typeof quoteExtra.quoteId === 'string'
      ? quoteExtra.quoteId
      : typeof extra.quoteId === 'string' ? extra.quoteId : ''
    const issuedAt = typeof quoteExtra.issuedAt === 'number'
      ? quoteExtra.issuedAt
      : typeof extra.issuedAt === 'number' ? extra.issuedAt : 0
    const expiresAt = typeof quoteExtra.expiresAt === 'number'
      ? quoteExtra.expiresAt
      : typeof extra.expiresAt === 'number' ? extra.expiresAt : 0
    if (!commitment || expiresAt <= 0 || nowMs >= expiresAt) {
      return Object.freeze({
        ok: false,
        errorCode: expiresAt > 0 && nowMs >= expiresAt ? 'EXPIRED_PAYMENT' : 'INVALID_SIGNATURE',
        reason: 'quote commitment missing or expired',
      })
    }
    const claims: QuoteClaims = {
      amount: exact.amount,
      asset: exact.asset,
      expiresAt,
      inputDigest: input.expectedInputDigest ?? (typeof extra.inputDigest === 'string' ? extra.inputDigest : ''),
      issuedAt,
      network: exact.network,
      payTo: exact.payTo,
      quoteId,
      resource: expectedResource || submittedResource,
      scheme: exact.scheme,
      taskId: input.expectedTaskId ?? (typeof extra.taskId === 'string' ? extra.taskId : ''),
    }
    if (!await verifyQuoteCommitment(claims, commitment, input.hmacKey)) {
      return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'quote commitment verification failed' })
    }
  } else if (typeof extra.expiresAt === 'number' && nowMs >= extra.expiresAt) {
    return Object.freeze({ ok: false, errorCode: 'EXPIRED_PAYMENT', reason: 'quote_expired' })
  }
  const payer = auth && typeof auth.from === 'string' && auth.from
    ? auth.from
    : typeof sub.payload.payer === 'string' && sub.payload.payer
      ? sub.payload.payer
      : 'anonymous-payer'
  const nonce = auth && typeof auth.nonce === 'string' && auth.nonce
    ? auth.nonce
    : typeof sub.payload.preimage === 'string' && sub.payload.preimage
      ? `preimage:${sub.payload.preimage}`
      : typeof sub.payload.transaction === 'string' && sub.payload.transaction
        ? `tx:${await sha256Hex(sub.payload.transaction)}`
        : ''
  if (!nonce) {
    return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'missing replay nonce or transaction artifact' })
  }
  const reserved = await input.reserveNonce({
    network: exact.network,
    asset: exact.asset,
    payer,
    nonce,
    expiresAt: validBeforeSec * 1_000,
  })
  if (!reserved) {
    return Object.freeze({ ok: false, errorCode: 'DUPLICATE_NONCE', reason: 'payment nonce already consumed' })
  }
  const rawFlow = extra.paymentFlow
  const paymentFlow = rawFlow === 'upfront' || rawFlow === 'escrow' ? rawFlow : 'authorization'
  return Object.freeze({ ok: true, matchedRequirement: exact, payer, nonce, paymentFlow })
}

export function selectAcceptableRequirement(
  accepts: readonly PaymentRequirementsV2[],
  grant: SpendMandateGrantV1,
): PaymentRequirementsV2 | null {
  const qualifying = accepts.filter(entry =>
    ATOMIC_UINT_PATTERN.test(entry.amount)
    && grant.allowedNetworks.includes(entry.network)
    && grant.allowedAssets.includes(entry.asset)
    && grant.allowedPayees.includes(entry.payTo)
    && ((entry.extra?.paymentFlow ?? 'authorization') === 'authorization' || grant.allowUpfrontFlow === true),
  )
  if (qualifying.length === 0) return null
  return [...qualifying].sort((left, right) => {
    const leftAuth = (left.extra?.paymentFlow ?? 'authorization') === 'authorization' ? 0 : 1
    const rightAuth = (right.extra?.paymentFlow ?? 'authorization') === 'authorization' ? 0 : 1
    if (leftAuth !== rightAuth) return leftAuth - rightAuth
    const diff = BigInt(left.amount) - BigInt(right.amount)
    return diff < 0n ? -1 : diff > 0n ? 1 : 0
  })[0] ?? null
}

export async function qualifyOutboundSpend(input: Readonly<{
  accepted: PaymentRequirementsV2
  grant?: SpendMandateGrantV1 | null
  grantSignatureHex?: string
  ownerPublicKey?: CryptoKey | JsonWebKey
  callerType: 'direct' | 'sandbox'
  nowMs?: number
  quoteExpiresAtMs: number
  cartContents?: Record<string, unknown>
  intentKey: string
  budgetLedger?: Readonly<{
    reserve(req: Readonly<{ grantId: string; intentKey: string; amountAtomic: string; maxWindowAtomic: string }>): Promise<boolean>
  }>
}>): Promise<
  | Readonly<{ decision: 'deny'; code: string }>
  | Readonly<{ decision: 'allow_autonomous'; grantId: string; delegateKeyId: string }>
  | Readonly<{ decision: 'require_human_review'; reason: string; reviewPayload: Record<string, unknown> }>
> {
  if (!input.grant || !input.grantSignatureHex || !input.ownerPublicKey) {
    return Object.freeze({ decision: 'deny', code: 'OUTBOUND_SPEND_DISABLED' })
  }
  if (input.callerType !== 'direct') {
    return Object.freeze({ decision: 'deny', code: 'SANDBOX_SPEND_FORBIDDEN' })
  }
  const grant = input.grant
  if (grant.schema !== 'agentic-x402-spend-grant/v1'
    || !ATOMIC_UINT_PATTERN.test(grant.maxPerCallAtomic)
    || !ATOMIC_UINT_PATTERN.test(grant.maxWindowAtomic)
    || !ATOMIC_UINT_PATTERN.test(input.accepted.amount)) {
    return Object.freeze({ decision: 'deny', code: 'GRANT_MALFORMED' })
  }
  if (!await verifySpendMandateGrant(grant, input.grantSignatureHex, input.ownerPublicKey)) {
    return Object.freeze({ decision: 'deny', code: 'INVALID_GRANT_SIGNATURE' })
  }
  const nowMs = input.nowMs ?? Date.now()
  if (nowMs < grant.issuedAt || nowMs >= grant.expiresAt || nowMs >= input.quoteExpiresAtMs) {
    return Object.freeze({ decision: 'deny', code: 'EXPIRED_GRANT_OR_QUOTE' })
  }
  if (!grant.allowedNetworks.includes(input.accepted.network) || !grant.allowedAssets.includes(input.accepted.asset)) {
    return Object.freeze({ decision: 'deny', code: 'SCOPE_NOT_ALLOWED' })
  }
  const amount = BigInt(input.accepted.amount)
  const perCallCap = BigInt(grant.maxPerCallAtomic)
  const maxWindow = BigInt(grant.maxWindowAtomic)
  if (amount > maxWindow || (grant.maxEscalationAtomic !== undefined && amount > BigInt(grant.maxEscalationAtomic))) {
    return Object.freeze({ decision: 'deny', code: 'AMOUNT_EXCEEDS_HARD_CAP' })
  }
  const flow = input.accepted.extra?.paymentFlow ?? 'authorization'
  const reviewPayload: Record<string, unknown> = Object.freeze({
    grantId: grant.grantId,
    intentKey: input.intentKey,
    accepted: input.accepted,
    ...(input.cartContents ? { cartHash: await canonicalJsonSha256Hex(input.cartContents) } : {}),
  })
  if (grant.userCartConfirmationRequired === true || input.cartContents?.user_cart_confirmation_required === true) {
    return Object.freeze({ decision: 'require_human_review', reason: 'cart_confirmation_required', reviewPayload })
  }
  if (!grant.allowedPayees.includes(input.accepted.payTo)) {
    return Object.freeze({ decision: 'require_human_review', reason: 'unlisted_payee', reviewPayload })
  }
  if (flow !== 'authorization' && grant.allowUpfrontFlow !== true) {
    return Object.freeze({ decision: 'require_human_review', reason: 'upfront_flow_requires_review', reviewPayload })
  }
  if (amount > perCallCap) {
    return Object.freeze({ decision: 'require_human_review', reason: 'exceeds_per_call_cap', reviewPayload })
  }
  if (input.budgetLedger) {
    const ok = await input.budgetLedger.reserve({
      grantId: grant.grantId,
      intentKey: input.intentKey,
      amountAtomic: input.accepted.amount,
      maxWindowAtomic: grant.maxWindowAtomic,
    })
    if (!ok) return Object.freeze({ decision: 'deny', code: 'WINDOW_BUDGET_EXHAUSTED' })
  }
  return Object.freeze({
    decision: 'allow_autonomous',
    grantId: grant.grantId,
    delegateKeyId: grant.delegateKeyId,
  })
}

export function createX402VerifierGateway(
  binding: Readonly<{ endpoint: string; reserve: ReserveEffectFn }>,
  options?: Readonly<{ fetchImpl?: typeof fetch }>,
) {
  const fetchFn = options?.fetchImpl ?? fetch
  async function guardedPost(
    effectKind: 'x402-verify' | 'x402-settle',
    path: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const targetUrl = new URL(path, binding.endpoint).toString()
    const lease = await binding.reserve({ effectKind, endpoint: targetUrl })
    if (!lease || lease.freeTier !== true || lease.providerHardCapUsd !== 0 || lease.reservedCalls !== 1
      || (lease.expiresAtMs !== undefined && Date.now() >= lease.expiresAtMs)) {
      throw new Error('x402_zero_cost_reservation_refused')
    }
    const timeout = AbortSignal.timeout(30_000)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    const response = await fetchFn(targetUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: combined,
    })
    const text = await readBoundedText(response, MAX_GATEWAY_RESPONSE_BYTES)
    const parsed = parseJsonObject(text)
    if (!response.ok || !parsed) throw new Error('SETTLEMENT_FAILED')
    return parsed
  }

  return Object.freeze({
    async verify(
      input: Readonly<{ x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 }>,
      opts?: Readonly<{ signal?: AbortSignal }>,
    ): Promise<Readonly<{ isValid: boolean; invalidReason?: string; payer?: string }>> {
      const res = await guardedPost('x402-verify', '/verify', input, opts?.signal)
      return Object.freeze({
        isValid: res.isValid === true,
        ...(typeof res.invalidReason === 'string' ? { invalidReason: res.invalidReason } : {}),
        ...(typeof res.payer === 'string' ? { payer: res.payer } : {}),
      })
    },
    async settle(
      input: Readonly<{ x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 }>,
      opts?: Readonly<{ signal?: AbortSignal }>,
    ): Promise<SettleResponse & Readonly<{ pending: boolean }>> {
      const res = await guardedPost('x402-settle', '/settle', input, opts?.signal)
      const tx = typeof res.transaction === 'string' ? res.transaction : ''
      const pending = res.success === false && res.errorReason === 'settlement_pending' && tx.length > 0
      return Object.freeze({
        success: res.success === true,
        transaction: tx,
        network: typeof res.network === 'string' ? res.network : input.paymentRequirements.network,
        ...(typeof res.payer === 'string' ? { payer: res.payer } : {}),
        ...(typeof res.amount === 'string' ? { amount: res.amount } : {}),
        ...(typeof res.errorReason === 'string' ? { errorReason: res.errorReason } : {}),
        pending,
      })
    },
  })
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let total = 0
  let out = ''
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      total += chunk.value.byteLength
      if (total > maxBytes) throw new Error('x402_gateway_response_too_large')
      out += decoder.decode(chunk.value, { stream: true })
    }
    return out + decoder.decode()
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text)
    return isPlainRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/iu.test(hex)) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function copyBytes(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isCryptoKey(value: CryptoKey | JsonWebKey): value is CryptoKey {
  return 'algorithm' in value && 'usages' in value && 'type' in value
}
