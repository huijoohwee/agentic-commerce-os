/**
 * Pure-ESM WebCrypto wire codecs for neutral `a2a-x402` (v0.1/v0.2 Standalone & AP2 Embedded,
 * HTTP 402 v1/v2, MCP `_meta`, and WebMCP). Zero Node-only imports, zero vendor URLs, 1-arg JSON.parse.
 */
import { sha256Hex } from '../shared/digest.ts'

export {
  createX402VerifierGateway,
  qualifyOutboundSpend,
  qualifyPaymentSubmission,
  selectAcceptableRequirement,
  verifySpendMandateGrant,
  xrplTransactionHash,
} from './x402-qualification-and-gateway.ts'

export function x402CanonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('INVALID_CANONICAL_JSON')
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return `[${value.map(item => x402CanonicalJson(item ?? null)).join(',')}]`
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>
    const keys = Object.keys(rec).filter(k => rec[k] !== undefined).sort()
    return `{${keys.map(k => `${JSON.stringify(k)}:${x402CanonicalJson(rec[k])}`).join(',')}}`
  }
  throw new Error('INVALID_CANONICAL_JSON')
}

export const X402_A2A_EXTENSION_URIS = Object.freeze({
  v0_1: 'https://github.com/google-a2a/a2a-x402/v0.1',
  v0_2: 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2',
  ap2_v0_1: 'https://github.com/google-agentic-commerce/ap2/tree/v0.1',
} as const)

export const AP2_DATA_KEYS = Object.freeze({
  intentMandate: 'ap2.mandates.IntentMandate',
  cartMandate: 'ap2.mandates.CartMandate',
  paymentMandate: 'ap2.mandates.PaymentMandate',
  paymentReceipt: 'ap2.PaymentReceipt',
} as const)

export const X402_ERROR_CODES = Object.freeze([
  'INSUFFICIENT_FUNDS', 'INVALID_SIGNATURE', 'EXPIRED_PAYMENT', 'DUPLICATE_NONCE',
  'NETWORK_MISMATCH', 'INVALID_AMOUNT', 'SETTLEMENT_FAILED',
] as const)

export type X402ErrorCode = (typeof X402_ERROR_CODES)[number]

export type PaymentRequirementsV2 = Readonly<{
  scheme: string; network: string; amount: string; asset: string; payTo: string
  maxTimeoutSeconds: number; extra?: Readonly<Record<string, unknown>>
}>

export type PaymentRequiredV2 = Readonly<{
  x402Version: 2; error?: string
  resource?: Readonly<{ url: string; description?: string; mimeType?: string }>
  accepts: readonly PaymentRequirementsV2[]
}>

export type PaymentPayload = Readonly<{
  x402Version: 1 | 2; resource?: Readonly<Record<string, unknown>>
  accepted?: PaymentRequirementsV2; scheme?: string; network?: string
  payload: Readonly<Record<string, unknown>>
}>

export type SettleResponse = Readonly<{
  success: boolean; transaction: string; network: string
  payer?: string; amount?: string; errorReason?: string
}>

export type QuoteClaims = Readonly<{
  amount: string; asset: string; expiresAt: number; inputDigest: string; issuedAt: number
  network: string; payTo: string; quoteId: string; resource: string; scheme: string; taskId: string
}>

export type SpendMandateGrantV1 = Readonly<{
  schema: 'agentic-x402-spend-grant/v1'; grantId: string; ownerSubjectId: string; delegateKeyId: string
  userCartConfirmationRequired: boolean; allowedNetworks: readonly string[]; allowedAssets: readonly string[]
  allowedPayees: readonly string[]; maxPerCallAtomic: string; maxWindowAtomic: string
  maxEscalationAtomic?: string; allowUpfrontFlow: boolean; issuedAt: number; expiresAt: number
}>

export type ReserveEffectFn = (input: Readonly<{
  effectKind: 'x402-verify' | 'x402-settle' | 'x402-finality'; endpoint: string
}>) => Promise<Readonly<{
  freeTier: boolean; providerHardCapUsd: number; reservedCalls: number; expiresAtMs?: number
}>>

const CAIP2_PATTERN = /^[a-z0-9-]{2,32}:[a-zA-Z0-9._-]{1,64}$/u
const ATOMIC_UINT_PATTERN = /^(?:0|[1-9]\d{0,77})$/u
const MAX_HEADER_BYTES = 65_536

export function parseCaip2Network(
  network: string,
  aliases?: Readonly<Record<string, string>>,
): Readonly<{ caip2: string; namespace: string; reference: string }> {
  const mapped = typeof network === 'string' && aliases && Object.hasOwn(aliases, network)
    ? aliases[network]!
    : network
  if (typeof mapped !== 'string' || !CAIP2_PATTERN.test(mapped)) {
    throw new Error('NETWORK_MISMATCH')
  }
  const colon = mapped.indexOf(':')
  return Object.freeze({
    caip2: mapped,
    namespace: mapped.slice(0, colon),
    reference: mapped.slice(colon + 1),
  })
}

export function atomicAmount(value: unknown, code: X402ErrorCode = 'INVALID_AMOUNT'): string {
  if (typeof value !== 'string' || !ATOMIC_UINT_PATTERN.test(value)) {
    throw new Error(code)
  }
  return value
}

export function generatePaymentNonce32(): `0x${string}` {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return `0x${bytesToHex(bytes)}`
}

export async function canonicalJsonSha256Hex(value: unknown): Promise<string> {
  return sha256Hex(x402CanonicalJson(value))
}

export async function signQuoteCommitment(claims: QuoteClaims, hmacKey: Uint8Array | string): Promise<string> {
  const keyBytes = typeof hmacKey === 'string' ? hexOrUtf8Bytes(hmacKey) : hmacKey
  const cryptoKey = await crypto.subtle.importKey('raw', copyBytes(keyBytes), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(x402CanonicalJson(claims)))
  return bytesToHex(new Uint8Array(mac))
}

export async function verifyQuoteCommitment(claims: QuoteClaims, commitmentHex: string, hmacKey: Uint8Array | string): Promise<boolean> {
  if (typeof commitmentHex !== 'string' || !/^[0-9a-f]{64}$/iu.test(commitmentHex)) return false
  const expected = await signQuoteCommitment(claims, hmacKey)
  return constantTimeHexEqual(expected, commitmentHex.toLowerCase())
}

export function buildAgentCardX402Extension(options?: Readonly<{
  version?: 'v0.2' | 'v0.1'
  required?: boolean
  description?: string
}>): Readonly<{ uri: string; description: string; required: boolean }> {
  const uri = options?.version === 'v0.1' ? X402_A2A_EXTENSION_URIS.v0_1 : X402_A2A_EXTENSION_URIS.v0_2
  return Object.freeze({
    uri,
    description: options?.description ?? 'Supports payments using the x402 protocol for on-chain settlement.',
    required: options?.required ?? false,
  })
}

export function negotiateA2aX402Header(
  requestHeaders: Headers | Readonly<Record<string, string | undefined>>,
  options?: Readonly<{ required?: boolean; acceptedUris?: readonly string[] }>,
): Readonly<{ active: boolean; activatedUri: string | null; responseHeaders: Readonly<Record<string, string>> }> {
  const raw = readHeader(requestHeaders, 'x-a2a-extensions') ?? ''
  const offered = raw.split(',').map(part => part.trim()).filter(Boolean)
  const accepted = options?.acceptedUris ?? [X402_A2A_EXTENSION_URIS.v0_2, X402_A2A_EXTENSION_URIS.v0_1]
  const match = accepted.find(uri => offered.includes(uri)) ?? null
  if (!match && options?.required === true) {
    return Object.freeze({ active: false, activatedUri: null, responseHeaders: Object.freeze({}) })
  }
  return Object.freeze({
    active: match !== null,
    activatedUri: match,
    responseHeaders: match ? Object.freeze({ 'x-a2a-extensions': match }) : Object.freeze({}),
  })
}

export function encodeHttp402Challenge(
  challenge: PaymentRequiredV2,
  options?: Readonly<{ version?: 1 | 2 }>,
): Readonly<{ status: 402; headers: Readonly<Record<string, string>>; body: string }> {
  const version = options?.version ?? 2
  const body = JSON.stringify(challenge)
  if (version === 1) {
    return Object.freeze({
      status: 402,
      headers: Object.freeze({ 'content-type': 'application/json', 'cache-control': 'no-store' }),
      body,
    })
  }
  return Object.freeze({
    status: 402,
    headers: Object.freeze({
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'payment-required': encodeUtf8Base64(body),
    }),
    body,
  })
}

export function decodeHttpPaymentSignature(
  headers: Headers | Readonly<Record<string, string | undefined>>,
  options?: Readonly<{ networkAliases?: Readonly<Record<string, string>> }>,
): Readonly<{ version: 1 | 2; headerName: 'payment-signature' | 'x-payment'; payload: PaymentPayload }> | null {
  const v2Raw = readHeader(headers, 'payment-signature')
  const v1Raw = v2Raw ? null : readHeader(headers, 'x-payment')
  const encoded = v2Raw ?? v1Raw
  if (!encoded) return null
  if (encoded.length > MAX_HEADER_BYTES) throw new Error('INVALID_SIGNATURE')
  const parsed = parseJsonObject(decodeUtf8Base64(encoded))
  if (!parsed) throw new Error('INVALID_SIGNATURE')
  const payload = normalizePaymentPayload(parsed, options?.networkAliases)
  return Object.freeze({
    version: v2Raw ? 2 : 1,
    headerName: v2Raw ? 'payment-signature' : 'x-payment',
    payload,
  })
}

export function encodeHttpPaymentResponse(
  receipt: SettleResponse,
  options?: Readonly<{ version?: 1 | 2 }>,
): Readonly<Record<string, string>> {
  const headerName = (options?.version ?? 2) === 1 ? 'x-payment-response' : 'payment-response'
  return Object.freeze({ [headerName]: encodeUtf8Base64(JSON.stringify(receipt)) })
}

export function decodeHttpPaymentResponse(
  headers: Headers | Readonly<Record<string, string | undefined>>,
): SettleResponse | null {
  const encoded = readHeader(headers, 'payment-response') ?? readHeader(headers, 'x-payment-response')
  if (!encoded || encoded.length > MAX_HEADER_BYTES) return null
  const parsed = parseJsonObject(decodeUtf8Base64(encoded))
  if (!parsed || typeof parsed.success !== 'boolean' || typeof parsed.transaction !== 'string' || typeof parsed.network !== 'string') {
    return null
  }
  return Object.freeze(parsed as unknown as SettleResponse)
}

export function buildA2aPaymentRequiredTask(input: Readonly<{
  taskId: string
  contextId?: string
  messageText: string
  challenge: PaymentRequiredV2
  flow?: 'standalone' | 'embedded'
  cartMandate?: Record<string, unknown>
}>): Record<string, unknown> {
  const flow = input.flow ?? 'standalone'
  const metadata = flow === 'embedded'
    ? Object.freeze({ 'x402.payment.status': 'payment-required' })
    : Object.freeze({
      'x402.payment.status': 'payment-required',
      'x402.payment.required': input.challenge,
    })
  return Object.freeze({
    kind: 'task',
    id: input.taskId,
    contextId: input.contextId ?? `ctx-${input.taskId}`,
    status: Object.freeze({
      state: 'input-required',
      message: Object.freeze({
        kind: 'message',
        messageId: `msg-${input.taskId}-challenge`,
        role: 'agent',
        parts: Object.freeze([{ kind: 'text', text: input.messageText }]),
        metadata,
      }),
    }),
    ...(flow === 'embedded' && input.cartMandate
      ? {
        artifacts: Object.freeze([{
          artifactId: `cart-${input.taskId}`,
          name: 'AP2 CartMandate',
          extensions: Object.freeze([X402_A2A_EXTENSION_URIS.ap2_v0_1, X402_A2A_EXTENSION_URIS.v0_2]),
          parts: Object.freeze([{
            kind: 'data',
            data: Object.freeze({ [AP2_DATA_KEYS.cartMandate]: input.cartMandate }),
          }]),
        }]),
      }
      : {}),
  })
}

export function extractA2aPaymentChallenge(
  task: unknown,
  options?: Readonly<{ networkAliases?: Readonly<Record<string, string>> }>,
): Readonly<{
  taskId: string
  flow: 'standalone' | 'embedded'
  challenge: PaymentRequiredV2
  cartContents?: Record<string, unknown>
  merchantAuthorization?: string
}> | null {
  if (!isPlainRecord(task) || typeof task.id !== 'string' || !isPlainRecord(task.status)) return null
  const statusMsg = isPlainRecord(task.status.message) ? task.status.message : null
  const metadata = statusMsg && isPlainRecord(statusMsg.metadata) ? statusMsg.metadata : null
  if (metadata && isPlainRecord(metadata['x402.payment.required'])) {
    return Object.freeze({
      taskId: task.id,
      flow: 'standalone',
      challenge: normalizePaymentRequired(metadata['x402.payment.required'], options?.networkAliases),
    })
  }
  const artifacts = Array.isArray(task.artifacts) ? task.artifacts : []
  for (const artifact of artifacts) {
    if (!isPlainRecord(artifact) || !Array.isArray(artifact.parts)) continue
    for (const part of artifact.parts) {
      if (!isPlainRecord(part) || part.kind !== 'data' || !isPlainRecord(part.data)) continue
      const mandate = part.data[AP2_DATA_KEYS.cartMandate]
      if (!isPlainRecord(mandate)) continue
      const contents = isPlainRecord(mandate.contents) ? mandate.contents : mandate
      const paymentRequest = isPlainRecord(contents.payment_request) ? contents.payment_request : null
      const methods = paymentRequest && Array.isArray(paymentRequest.method_data) ? paymentRequest.method_data : []
      const x402Method = methods.find(m => isPlainRecord(m) && m.supported_methods === 'https://www.x402.org/')
      if (!isPlainRecord(x402Method) || !isPlainRecord(x402Method.data)) continue
      const rawReq = isPlainRecord(x402Method.data['x402.payment.required'])
        ? x402Method.data['x402.payment.required']
        : x402Method.data
      const auth = typeof mandate.merchant_authorization === 'string'
        ? mandate.merchant_authorization
        : typeof mandate.merchant_signature === 'string' ? mandate.merchant_signature : undefined
      return Object.freeze({
        taskId: task.id,
        flow: 'embedded',
        challenge: normalizePaymentRequired(rawReq, options?.networkAliases),
        cartContents: contents,
        ...(auth !== undefined ? { merchantAuthorization: auth } : {}),
      })
    }
  }
  return null
}

export function extractA2aPaymentSubmission(
  message: unknown,
  options?: Readonly<{ expectedTaskId?: string; networkAliases?: Readonly<Record<string, string>> }>,
): Readonly<{
  taskId: string
  flow: 'standalone' | 'embedded'
  status: 'payment-submitted' | 'payment-rejected'
  payload: PaymentPayload | null
  userAuthorization?: string
}> {
  if (!isPlainRecord(message) || typeof message.taskId !== 'string' || !message.taskId) {
    throw new Error('INVALID_SIGNATURE')
  }
  if (options?.expectedTaskId && message.taskId !== options.expectedTaskId) {
    throw new Error('INVALID_SIGNATURE')
  }
  const metadata = isPlainRecord(message.metadata) ? message.metadata : {}
  const status = metadata['x402.payment.status']
  if (status === 'payment-rejected') {
    return Object.freeze({ taskId: message.taskId, flow: 'standalone', status: 'payment-rejected', payload: null })
  }
  if (status !== 'payment-submitted') throw new Error('INVALID_SIGNATURE')
  if (isPlainRecord(metadata['x402.payment.payload'])) {
    return Object.freeze({
      taskId: message.taskId,
      flow: 'standalone',
      status: 'payment-submitted',
      payload: normalizePaymentPayload(metadata['x402.payment.payload'], options?.networkAliases),
    })
  }
  const parts = Array.isArray(message.parts) ? message.parts : []
  for (const part of parts) {
    if (!isPlainRecord(part) || part.kind !== 'data' || !isPlainRecord(part.data)) continue
    const pm = part.data[AP2_DATA_KEYS.paymentMandate]
    if (!isPlainRecord(pm)) continue
    const contents = isPlainRecord(pm.payment_mandate_contents) ? pm.payment_mandate_contents : null
    const response = contents && isPlainRecord(contents.payment_response) ? contents.payment_response : null
    const legacyDetails = isPlainRecord(pm.payment_details) && isPlainRecord(pm.payment_details.payment_method)
      ? pm.payment_details.payment_method.data
      : null
    const details = response && isPlainRecord(response.details) ? response.details : legacyDetails
    if (!isPlainRecord(details)) continue
    return Object.freeze({
      taskId: message.taskId,
      flow: 'embedded',
      status: 'payment-submitted',
      payload: normalizePaymentPayload(details, options?.networkAliases),
      ...(typeof pm.user_authorization === 'string' ? { userAuthorization: pm.user_authorization } : {}),
    })
  }
  throw new Error('INVALID_SIGNATURE')
}

export function appendA2aSettlementReceipt(input: Readonly<{
  task: Record<string, unknown>
  receipt: SettleResponse
  status: 'payment-verified' | 'payment-completed' | 'payment-failed'
  taskState?: 'working' | 'completed' | 'failed' | 'input-required'
  errorCode?: X402ErrorCode
  artifacts?: readonly unknown[]
}>): Record<string, unknown> {
  const prevStatus = isPlainRecord(input.task.status) ? input.task.status : {}
  const prevMessage = isPlainRecord(prevStatus.message) ? prevStatus.message : {}
  const prevMeta = isPlainRecord(prevMessage.metadata) ? prevMessage.metadata : {}
  const priorReceipts = Array.isArray(prevMeta['x402.payment.receipts']) ? prevMeta['x402.payment.receipts'] : []
  const nextMeta: Record<string, unknown> = {
    ...prevMeta,
    'x402.payment.status': input.status,
    'x402.payment.receipts': Object.freeze([...priorReceipts, input.receipt]),
  }
  if (input.status === 'payment-completed' || input.status === 'payment-failed') {
    delete nextMeta['x402.payment.required']
    delete nextMeta['x402.payment.payload']
  }
  if (input.errorCode) nextMeta['x402.payment.error'] = input.errorCode
  const defaultState = input.status === 'payment-completed'
    ? 'completed'
    : input.status === 'payment-failed' ? 'failed' : 'working'
  return Object.freeze({
    ...input.task,
    status: Object.freeze({
      state: input.taskState ?? defaultState,
      message: Object.freeze({
        kind: 'message',
        messageId: `msg-${String(input.task.id ?? 'task')}-${input.status}`,
        role: 'agent',
        parts: Object.freeze([{
          kind: 'text',
          text: input.status === 'payment-completed' ? 'Payment settled and service completed.' : `Payment state: ${input.status}`,
        }]),
        metadata: Object.freeze(nextMeta),
      }),
    }),
    ...(input.artifacts ? { artifacts: Object.freeze([...input.artifacts]) } : {}),
  })
}

export function buildMcpPaymentRequiredResult(challenge: PaymentRequiredV2): Readonly<{
  isError: true
  content: readonly Readonly<{ type: 'text'; text: string }>[]
  structuredContent: PaymentRequiredV2
}> {
  return Object.freeze({
    isError: true,
    content: Object.freeze([Object.freeze({ type: 'text' as const, text: JSON.stringify(challenge) })]),
    structuredContent: challenge,
  })
}

export function extractMcpPaymentSubmission(
  paramsMeta: unknown,
  options?: Readonly<{ networkAliases?: Readonly<Record<string, string>> }>,
): PaymentPayload | null {
  if (!isPlainRecord(paramsMeta) || !Object.hasOwn(paramsMeta, 'x402/payment')) return null
  const raw = paramsMeta['x402/payment']
  if (!isPlainRecord(raw)) throw new Error('INVALID_SIGNATURE')
  return normalizePaymentPayload(raw, options?.networkAliases)
}

export function attachMcpPaymentReceipt<T extends Readonly<Record<string, unknown>>>(
  result: T,
  receipt: SettleResponse,
): T & Readonly<{ _meta: Readonly<Record<string, unknown>> }> {
  const existing = isPlainRecord(result._meta) ? result._meta : {}
  return Object.freeze({
    ...result,
    _meta: Object.freeze({ ...existing, 'x402/payment-response': receipt }),
  })
}

export function admitWebMcpPaymentSubmission(options: Readonly<{
  confirmed?: boolean
  store?: boolean
  autonomousTier1?: boolean
}>): Readonly<{ admitted: true; mode: 'confirmed' | 'autonomous-mandate' }> {
  if (options.store === true) throw new Error('webmcp_credential_storage_forbidden')
  if (options.confirmed === true) return Object.freeze({ admitted: true, mode: 'confirmed' })
  if (options.autonomousTier1 === true) return Object.freeze({ admitted: true, mode: 'autonomous-mandate' })
  throw new Error('human_confirmation_required')
}

function normalizePaymentRequired(raw: Record<string, unknown>, aliases?: Readonly<Record<string, string>>): PaymentRequiredV2 {
  if (!Array.isArray(raw.accepts) || raw.accepts.length === 0) throw new Error('INVALID_AMOUNT')
  const accepts = raw.accepts.map((entry): PaymentRequirementsV2 => {
    if (!isPlainRecord(entry) || typeof entry.scheme !== 'string' || typeof entry.network !== 'string'
      || typeof entry.asset !== 'string' || typeof entry.payTo !== 'string') {
      throw new Error('INVALID_AMOUNT')
    }
    const amt = entry.amount !== undefined ? atomicAmount(entry.amount) : atomicAmount(entry.maxAmountRequired)
    const net = parseCaip2Network(entry.network, aliases).caip2
    return Object.freeze({
      scheme: entry.scheme,
      network: net,
      amount: amt,
      asset: entry.asset,
      payTo: entry.payTo,
      maxTimeoutSeconds: typeof entry.maxTimeoutSeconds === 'number' && Number.isSafeInteger(entry.maxTimeoutSeconds)
        ? entry.maxTimeoutSeconds
        : 600,
      ...(isPlainRecord(entry.extra) ? { extra: Object.freeze({ ...entry.extra }) } : {}),
    })
  })
  return Object.freeze({
    x402Version: 2,
    ...(typeof raw.error === 'string' ? { error: raw.error } : {}),
    ...(isPlainRecord(raw.resource) && typeof raw.resource.url === 'string'
      ? { resource: Object.freeze(raw.resource as { url: string; description?: string; mimeType?: string }) }
      : {}),
    accepts: Object.freeze(accepts),
  })
}

function normalizePaymentPayload(raw: Record<string, unknown>, aliases?: Readonly<Record<string, string>>): PaymentPayload {
  const version = raw.x402Version === 1 ? 1 : raw.x402Version === 2 ? 2 : null
  if (!version || !isPlainRecord(raw.payload)) throw new Error('INVALID_SIGNATURE')
  const acceptedRaw = isPlainRecord(raw.accepted) ? raw.accepted : null
  const accepted: PaymentRequirementsV2 | undefined = acceptedRaw
    ? Object.freeze({
      scheme: String(acceptedRaw.scheme ?? ''),
      network: parseCaip2Network(String(acceptedRaw.network ?? ''), aliases).caip2,
      amount: atomicAmount(acceptedRaw.amount),
      asset: String(acceptedRaw.asset ?? ''),
      payTo: String(acceptedRaw.payTo ?? ''),
      maxTimeoutSeconds: typeof acceptedRaw.maxTimeoutSeconds === 'number' ? acceptedRaw.maxTimeoutSeconds : 600,
      ...(isPlainRecord(acceptedRaw.extra) ? { extra: Object.freeze({ ...acceptedRaw.extra }) } : {}),
    })
    : undefined
  const topNet = typeof raw.network === 'string' ? parseCaip2Network(raw.network, aliases).caip2 : undefined
  return Object.freeze({
    x402Version: version,
    ...(isPlainRecord(raw.resource) ? { resource: Object.freeze({ ...raw.resource }) } : {}),
    ...(accepted ? { accepted } : {}),
    ...(typeof raw.scheme === 'string' ? { scheme: raw.scheme } : {}),
    ...(topNet ? { network: topNet } : {}),
    payload: Object.freeze({ ...raw.payload }),
  })
}

function readHeader(headers: Headers | Readonly<Record<string, string | undefined>>, lowerName: string): string | null {
  if (headers instanceof Headers) return headers.get(lowerName)
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerName && typeof value === 'string') return value
  }
  return null
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function decodeUtf8Base64(encoded: string): string {
  const binary = atob(encoded.trim())
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text)
    return isPlainRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

function hexOrUtf8Bytes(value: string): Uint8Array {
  if (/^[0-9a-f]{64}$/iu.test(value)) {
    const out = new Uint8Array(32)
    for (let i = 0; i < 32; i += 1) out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16)
    return out
  }
  return new TextEncoder().encode(value)
}

function copyBytes(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function constantTimeHexEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
  return diff === 0
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
