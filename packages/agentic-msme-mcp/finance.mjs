import { canonicalJson, sha256Hex } from '../../src/shared/digest.ts'

export const FINANCE_TOOL_NAME = 'finance.repayment.scenario'

const MAX_PRINCIPAL = 1_000_000_000
const MAX_RATE_PERCENT = 100
const MAX_TERM_MONTHS = 600
const MAX_STRESS_COUNT = 12
const MIN_STRESS_BPS = -10_000
const MAX_STRESS_BPS = 50_000
const DEFAULT_STRESS_BPS = Object.freeze([100, 200, 300])

const ALLOWED_KEYS = Object.freeze([
  'principal',
  'annualRatePercent',
  'termMonths',
  'currencyCode',
  'stressRateBps',
  'monthlyNetOperatingCashflow',
  'existingMonthlyDebtService',
])

export const FINANCE_NON_ADVICE_CAVEAT =
  'Deterministic arithmetic scenario over caller-supplied figures only; not a credit offer, underwriting decision, affordability guarantee, valuation, accounting statement, legal, tax, or financial advice.'

export const FINANCE_FORMULA_SPEC = Object.freeze({
  schema: 'commerce.finance.repayment-formula/v1',
  tool: FINANCE_TOOL_NAME,
  formula: 'fixed-payment-monthly-amortisation',
  monthlyRateFormula: '(annualRatePercent / 100) / 12',
  paymentFormula: 'r === 0 ? P / n : P * (r * (1 + r)^n) / ((1 + r)^n - 1)',
  dscrFormula: 'monthlyNetOperatingCashflow / (monthlyPayment + existingMonthlyDebtService)',
  headroomFormula: 'monthlyNetOperatingCashflow - (monthlyPayment + existingMonthlyDebtService)',
  headroomRatioFormula: '(monthlyNetOperatingCashflow - totalMonthlyDebtService) / monthlyNetOperatingCashflow',
  bounds: Object.freeze({
    principal: Object.freeze({ exclusiveMinimum: 0, maximum: MAX_PRINCIPAL, decimals: 4 }),
    annualRatePercent: Object.freeze({ minimum: 0, maximum: MAX_RATE_PERCENT, decimals: 4 }),
    termMonths: Object.freeze({ minimum: 1, maximum: MAX_TERM_MONTHS }),
    stressRateBps: Object.freeze({ maxItems: MAX_STRESS_COUNT, minimum: MIN_STRESS_BPS, maximum: MAX_STRESS_BPS }),
  }),
  currencyConversion: 'none',
  networkCalls: 0,
  inferenceTokens: 0,
  costUsd: 0,
  caveat: FINANCE_NON_ADVICE_CAVEAT,
})

export const FINANCE_REPAYMENT_TOOL = Object.freeze({
  name: FINANCE_TOOL_NAME,
  title: 'Evaluate Repayment and Rate-Stress Scenario',
  description: 'Computes deterministic loan amortisation, multi-rate stress scenarios, and debt-service headroom without external calls.',
  inputSchema: Object.freeze({
    type: 'object',
    additionalProperties: false,
    required: Object.freeze(['principal', 'annualRatePercent', 'termMonths']),
    properties: Object.freeze({
      principal: Object.freeze({
        type: 'number',
        exclusiveMinimum: 0,
        maximum: MAX_PRINCIPAL,
        description: 'Loan principal in major currency units (up to 4 decimal places).',
      }),
      annualRatePercent: Object.freeze({
        type: 'number',
        minimum: 0,
        maximum: MAX_RATE_PERCENT,
        description: 'Nominal annual interest rate in percent (0 to 100, up to 4 decimal places).',
      }),
      termMonths: Object.freeze({
        type: 'integer',
        minimum: 1,
        maximum: MAX_TERM_MONTHS,
        description: 'Scheduled repayment term in whole months (1 to 600).',
      }),
      currencyCode: Object.freeze({
        type: 'string',
        pattern: '^[A-Z]{3}$',
        description: 'Optional 3-letter uppercase ISO currency code echoed without conversion.',
      }),
      stressRateBps: Object.freeze({
        type: 'array',
        minItems: 1,
        maxItems: MAX_STRESS_COUNT,
        items: Object.freeze({ type: 'integer', minimum: MIN_STRESS_BPS, maximum: MAX_STRESS_BPS }),
        description: 'Optional basis-point rate shifts to stress-test (defaults to [100, 200, 300]).',
      }),
      monthlyNetOperatingCashflow: Object.freeze({
        type: 'number',
        minimum: 0,
        maximum: MAX_PRINCIPAL,
        description: 'Optional monthly pre-debt operating cashflow used to compute DSCR and headroom.',
      }),
      existingMonthlyDebtService: Object.freeze({
        type: 'number',
        minimum: 0,
        maximum: MAX_PRINCIPAL,
        description: 'Optional existing monthly debt obligations added to total debt service (defaults to 0).',
      }),
    }),
  }),
  annotations: Object.freeze({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
})

const round4 = value => {
  const rounded = Math.round((value + Number.EPSILON) * 10_000) / 10_000
  return Object.is(rounded, -0) ? 0 : rounded
}
const round6 = value => {
  const rounded = Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000
  return Object.is(rounded, -0) ? 0 : rounded
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value))
}

function validDecimal4(value, min, max, allowZero = true) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  if (allowZero ? value < min : value <= min) return false
  if (value > max) return false
  return Math.abs(value * 10_000 - Math.round(value * 10_000)) < 1e-6
}

function fail(code = 'sme_pack_arguments_invalid') {
  throw new TypeError(code)
}

function normalizeScenarioInputs(raw) {
  if (!isPlainObject(raw)) fail()
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYS.includes(key)) fail()
  }
  const {
    principal,
    annualRatePercent,
    termMonths,
    currencyCode = null,
    stressRateBps = DEFAULT_STRESS_BPS,
    monthlyNetOperatingCashflow = null,
    existingMonthlyDebtService = 0,
  } = raw

  if (!validDecimal4(principal, 0, MAX_PRINCIPAL, false)) fail()
  if (!validDecimal4(annualRatePercent, 0, MAX_RATE_PERCENT, true)) fail()
  if (!Number.isSafeInteger(termMonths) || termMonths < 1 || termMonths > MAX_TERM_MONTHS) fail()
  if (currencyCode !== null && (typeof currencyCode !== 'string' || !/^[A-Z]{3}$/u.test(currencyCode))) fail()
  if (!Array.isArray(stressRateBps) || stressRateBps.length < 1 || stressRateBps.length > MAX_STRESS_COUNT) fail()
  for (const bps of stressRateBps) {
    if (!Number.isSafeInteger(bps) || bps < MIN_STRESS_BPS || bps > MAX_STRESS_BPS) fail()
  }
  if (monthlyNetOperatingCashflow !== null && !validDecimal4(monthlyNetOperatingCashflow, 0, MAX_PRINCIPAL, true)) fail()
  if (!validDecimal4(existingMonthlyDebtService, 0, MAX_PRINCIPAL, true)) fail()

  return Object.freeze({
    principal: round4(principal),
    annualRatePercent: round4(annualRatePercent),
    termMonths,
    currencyCode,
    stressRateBps: Object.freeze([...stressRateBps]),
    monthlyNetOperatingCashflow: monthlyNetOperatingCashflow === null ? null : round4(monthlyNetOperatingCashflow),
    existingMonthlyDebtService: round4(existingMonthlyDebtService),
  })
}

function computeScheduleMetrics(principal, annualRatePercent, termMonths, operatingCashflow, existingDebtService) {
  const effectiveRatePercent = Math.max(0, annualRatePercent)
  const monthlyRate = effectiveRatePercent / 100 / 12
  let rawPayment = 0
  if (monthlyRate === 0) {
    rawPayment = principal / termMonths
  } else {
    const factor = (1 + monthlyRate) ** termMonths
    rawPayment = (principal * (monthlyRate * factor)) / (factor - 1)
  }

  let balance = principal
  let year1Interest = 0
  let year1Principal = 0
  const horizon = Math.min(12, termMonths)
  for (let month = 1; month <= horizon; month += 1) {
    const interest = monthlyRate === 0 ? 0 : balance * monthlyRate
    const principalPaid = Math.min(balance, rawPayment - interest)
    year1Interest += interest
    year1Principal += principalPaid
    balance = Math.max(0, balance - principalPaid)
  }

  const totalScheduled = monthlyRate === 0 ? principal : rawPayment * termMonths
  const totalInterest = Math.max(0, totalScheduled - principal)
  const totalMonthlyDebtService = rawPayment + existingDebtService

  const hasCashflow = operatingCashflow !== null
  const monthlyCashflowHeadroom = hasCashflow ? round4(operatingCashflow - totalMonthlyDebtService) : null
  const debtServiceCoverageRatio = hasCashflow && totalMonthlyDebtService > 0
    ? round4(operatingCashflow / totalMonthlyDebtService)
    : null
  const debtServiceShareRatio = hasCashflow && operatingCashflow > 0
    ? round4(totalMonthlyDebtService / operatingCashflow)
    : null
  const headroomRatio = hasCashflow && operatingCashflow > 0
    ? round4((operatingCashflow - totalMonthlyDebtService) / operatingCashflow)
    : null

  return Object.freeze({
    annualRatePercent: round4(effectiveRatePercent),
    monthlyRateDecimal: round6(monthlyRate),
    termMonths,
    monthlyPayment: round4(rawPayment),
    totalScheduledPayments: round4(totalScheduled),
    totalInterest: round4(totalInterest),
    totalMonthlyDebtService: round4(totalMonthlyDebtService),
    year1PrincipalPaid: round4(year1Principal),
    year1InterestPaid: round4(year1Interest),
    endingBalanceYear1: round4(balance),
    monthlyNetOperatingCashflow: operatingCashflow,
    monthlyCashflowHeadroom,
    debtServiceCoverageRatio,
    debtServiceShareRatio,
    headroomRatio,
  })
}

export async function evaluateRepaymentScenario(rawArgs = {}) {
  const inputs = normalizeScenarioInputs(rawArgs)
  const baseline = computeScheduleMetrics(
    inputs.principal,
    inputs.annualRatePercent,
    inputs.termMonths,
    inputs.monthlyNetOperatingCashflow,
    inputs.existingMonthlyDebtService,
  )
  const stressScenarios = Object.freeze(inputs.stressRateBps.map(deltaBps => {
    const stressedRate = Math.max(0, inputs.annualRatePercent + deltaBps / 100)
    const metrics = computeScheduleMetrics(
      inputs.principal,
      stressedRate,
      inputs.termMonths,
      inputs.monthlyNetOperatingCashflow,
      inputs.existingMonthlyDebtService,
    )
    return Object.freeze({
      deltaBps,
      rateFloorClamped: inputs.annualRatePercent + deltaBps / 100 < 0,
      ...metrics,
      monthlyPaymentDelta: round4(metrics.monthlyPayment - baseline.monthlyPayment),
      totalInterestDelta: round4(metrics.totalInterest - baseline.totalInterest),
    })
  }))

  const body = {
    schema: 'commerce.finance.repayment-scenario/v1',
    currencyCode: inputs.currencyCode,
    conversionApplied: false,
    inputs,
    baseline,
    stressScenarios,
    provenance: Object.freeze({
      kind: 'deterministic-local-formula',
      formula: 'fixed-payment-monthly-amortisation',
      sourceInputs: 'caller-supplied',
      networkCalls: 0,
      inferenceTokens: 0,
      costUsd: 0,
      persisted: false,
    }),
    caveat: FINANCE_NON_ADVICE_CAVEAT,
    queryDigest: await sha256Hex(canonicalJson(inputs)),
  }
  return Object.freeze({
    ...body,
    answerDigest: await sha256Hex(canonicalJson(body)),
  })
}
