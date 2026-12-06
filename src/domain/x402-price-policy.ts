import { computeAtomicMarkup, readFeeBasisPointsForMode, type SettlementFeeMode } from '../core/take-rate.ts'
import {
  atomicAmount,
  parseCaip2Network,
  signQuoteCommitment,
  type PaymentRequiredV2,
  type PaymentRequirementsV2,
  type QuoteClaims,
} from './x402-protocol-contract.ts'

export type X402PriceOption = Readonly<{
  scheme: string
  network: string
  asset: string
  payTo: string
  amountAtomic: string
  maxTimeoutSeconds: number
  paymentFlow: 'authorization' | 'upfront' | 'escrow'
  extra?: Readonly<Record<string, unknown>>
}>

export type X402ServiceCapabilitySku = Readonly<{
  skuId: string
  skillOrTool: string
  resourceUrl: string
  description: string
  mimeType: string
  feeMode: SettlementFeeMode
  rateBasisPoints: number
  options: readonly X402PriceOption[]
}>

const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,191}$/u

export function readX402SkuCatalog(raw: unknown): readonly X402ServiceCapabilitySku[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null
  const seen = new Set<string>()
  const skus: X402ServiceCapabilitySku[] = []
  for (const item of raw) {
    const sku = readSingleSku(item)
    if (!sku || seen.has(sku.skuId)) return null
    seen.add(sku.skuId)
    skus.push(sku)
  }
  return Object.freeze(skus)
}

export async function buildServiceChallengeRequirements(input: Readonly<{
  sku: X402ServiceCapabilitySku
  taskId: string
  quoteIdPrefix: string
  inputDigest: string
  nowMs?: number
  hmacKey?: Uint8Array | string
}>): Promise<Readonly<{
  challenge: PaymentRequiredV2
  quotes: readonly QuoteClaims[]
}>> {
  const nowMs = input.nowMs ?? Date.now()
  const accepts: PaymentRequirementsV2[] = []
  const quotes: QuoteClaims[] = []
  for (const [index, option] of input.sku.options.entries()) {
    const quoteId = `${input.quoteIdPrefix}-${index}`
    const expiresAt = nowMs + option.maxTimeoutSeconds * 1_000
    const claims: QuoteClaims = Object.freeze({
      amount: option.amountAtomic,
      asset: option.asset,
      expiresAt,
      inputDigest: input.inputDigest,
      issuedAt: nowMs,
      network: option.network,
      payTo: option.payTo,
      quoteId,
      resource: input.sku.resourceUrl,
      scheme: option.scheme,
      taskId: input.taskId,
    })
    quotes.push(claims)
    const commitment = input.hmacKey !== undefined
      ? await signQuoteCommitment(claims, input.hmacKey)
      : undefined
    const markupAtomic = computeAtomicMarkup(option.amountAtomic, input.sku.rateBasisPoints, input.sku.feeMode)
    accepts.push(Object.freeze({
      scheme: option.scheme,
      network: option.network,
      amount: option.amountAtomic,
      asset: option.asset,
      payTo: option.payTo,
      maxTimeoutSeconds: option.maxTimeoutSeconds,
      extra: Object.freeze({
        ...option.extra,
        paymentFlow: option.paymentFlow,
        feeMode: input.sku.feeMode,
        markupAtomic,
        quoteId,
        issuedAt: nowMs,
        expiresAt,
        resource: input.sku.resourceUrl,
        ...(commitment ? { quoteCommitment: commitment } : {}),
      }),
    }))
  }
  return Object.freeze({
    challenge: Object.freeze({
      x402Version: 2,
      error: 'Payment is required to invoke this service capability.',
      resource: Object.freeze({
        url: input.sku.resourceUrl,
        description: input.sku.description,
        mimeType: input.sku.mimeType,
      }),
      accepts: Object.freeze(accepts),
    }),
    quotes: Object.freeze(quotes),
  })
}

function readSingleSku(value: unknown): X402ServiceCapabilitySku | null {
  if (!isRecord(value)
    || typeof value.skuId !== 'string' || !IDENTIFIER_PATTERN.test(value.skuId)
    || typeof value.skillOrTool !== 'string' || !IDENTIFIER_PATTERN.test(value.skillOrTool)
    || typeof value.resourceUrl !== 'string' || !/^https?:\/\/\S+$/u.test(value.resourceUrl)
    || typeof value.description !== 'string' || value.description.length === 0 || value.description.length > 512
    || typeof value.mimeType !== 'string' || value.mimeType.length === 0 || value.mimeType.length > 128
    || (value.feeMode !== 'direct-first-party' && value.feeMode !== 'routed-marketplace')
    || !Array.isArray(value.options) || value.options.length === 0 || value.options.length > 16) {
    return null
  }
  const rate = readFeeBasisPointsForMode(value.rateBasisPoints, value.feeMode)
  if (rate === null) return null
  const options: X402PriceOption[] = []
  for (const rawOpt of value.options) {
    const parsed = readOption(rawOpt)
    if (!parsed) return null
    options.push(parsed)
  }
  return Object.freeze({
    skuId: value.skuId,
    skillOrTool: value.skillOrTool,
    resourceUrl: value.resourceUrl,
    description: value.description,
    mimeType: value.mimeType,
    feeMode: value.feeMode,
    rateBasisPoints: rate,
    options: Object.freeze(options),
  })
}

function readOption(value: unknown): X402PriceOption | null {
  if (!isRecord(value)
    || typeof value.scheme !== 'string' || !IDENTIFIER_PATTERN.test(value.scheme)
    || typeof value.network !== 'string'
    || typeof value.asset !== 'string' || value.asset.length === 0 || value.asset.length > 256
    || typeof value.payTo !== 'string' || value.payTo.length === 0 || value.payTo.length > 256) {
    return null
  }
  try {
    const net = parseCaip2Network(value.network).caip2
    const amountAtomic = atomicAmount(value.amountAtomic)
    const maxTimeoutSeconds = typeof value.maxTimeoutSeconds === 'number'
      && Number.isSafeInteger(value.maxTimeoutSeconds)
      && value.maxTimeoutSeconds >= 5
      && value.maxTimeoutSeconds <= 86_400
      ? value.maxTimeoutSeconds
      : 600
    const rawFlow = value.paymentFlow ?? 'authorization'
    if (rawFlow !== 'authorization' && rawFlow !== 'upfront' && rawFlow !== 'escrow') return null
    return Object.freeze({
      scheme: value.scheme,
      network: net,
      asset: value.asset,
      payTo: value.payTo,
      amountAtomic,
      maxTimeoutSeconds,
      paymentFlow: rawFlow,
      ...(isRecord(value.extra) ? { extra: Object.freeze({ ...value.extra }) } : {}),
    })
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
