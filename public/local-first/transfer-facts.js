import { LISTING_LABELS, MAXIMUM_AMOUNT_MINOR, validCalendarDate } from './drafts.js'
import { formatMoney, parseMoney } from './launch.js'

const choice = (...values) => values
const yesNo = choice('yes', 'no')
const evidenceStates = choice('not_checked', 'pending', 'reviewed', 'inconclusive')
const money = [0, MAXIMUM_AMOUNT_MINOR]
const signedMoney = [-MAXIMUM_AMOUNT_MINOR, MAXIMUM_AMOUNT_MINOR]
const groups = {
  Business: [
    ['businessOverview', 'Business overview', 'text', null, 360],
    ['transferStructure', 'Transfer structure', 'code', null, choice('assets', 'entity_interest', 'other')],
    ['saleReason', 'Reason for transfer', 'code', null, choice('retirement', 'capacity', 'new_direction', 'other')],
    ['ownerInvolvement', 'Owner involvement', 'code', null, choice('full_time', 'part_time', 'hands_off')],
    ['staffContinuity', 'Expected staff continuity', 'code', null, choice('continuing', 'changing', 'not_discussed')],
    ['permissionTransfer', 'Operating permissions', 'code', null, choice('reported_transferable', 'new_application', 'conditional', 'not_applicable')],
    ['handoverWeeks', 'Handover support', 'integer', 'weeks', [0, 520]],
    ['deferredPayment', 'Deferred payment considered', 'code', null, yesNo],
  ],
  Financials: [
    ['annualRevenueMinor', 'Revenue over 12 months', 'integer', 'currency minor units', money],
    ['annualProfitMinor', 'Profit or loss over 12 months', 'integer', 'currency minor units', signedMoney],
    ['revenueBand', 'Declared annual revenue band', 'code', 'SGD per year', choice('below_100k', '100k_to_499k', '500k_to_999k', '1m_or_more')],
    ['monthlyOwnerReplacementCostMinor', 'Monthly owner replacement cost estimate', 'integer', 'currency minor units', money],
    ['financialBasis', 'Financial basis declared', 'code', null, choice('historical_records', 'seller_estimate', 'forward_estimate')],
    ['financialPeriodMonths', 'Financial period covered', 'integer', 'months', [1, 1200]],
    ['accountsAvailability', 'Accounts availability', 'code', null, choice('on_request', 'unavailable', 'not_discussed')],
  ],
  Premises: [
    ['premisesType', 'Premises type', 'code', null, choice('commercial', 'industrial', 'home_based', 'remote', 'other')],
    ['powerSupply', 'Power supply', 'code', null, choice('single_phase', 'three_phase', 'other')],
    ['leaseStartsOn', 'Lease start', 'date'],
    ['availableFrom', 'Available from', 'date'],
    ['renewalMonths', 'Lease renewal option', 'integer', 'months', [0, 1200]],
    ['monthlyServiceChargeMinor', 'Monthly service charge', 'integer', 'currency minor units', money],
    ['securityDepositMinor', 'Security deposit', 'integer', 'currency minor units', money],
    ['leaseAssignment', 'Lease assignment declared', 'code', null, choice('reported_available', 'reported_not_available', 'conditional')],
    ['reinstatement', 'Reinstatement at lease end', 'code', null, choice('required', 'not_required', 'conditional')],
  ],
  Assets: [
    ['stockIncluded', 'Stock included', 'code', null, yesNo],
    ['equipmentIncluded', 'Equipment included', 'code', null, yesNo],
    ['premisesIncluded', 'Premises rights included', 'code', null, yesNo],
    ['equipmentResaleMinor', 'Equipment resale estimate', 'integer', 'currency minor units', money],
    ['fitOutCostMinor', 'Original fit-out cost', 'integer', 'currency minor units', money],
    ['fitOutEstimateMinor', 'Current fit-out estimate', 'integer', 'currency minor units', money],
    ['fitOutYear', 'Fit-out reference year', 'integer', 'year', [1800, 3000]],
  ],
  Evidence: [
    ['registrationCheck', 'Registration status check', 'code', null, evidenceStates],
    ['leaseDocumentCheck', 'Lease document check', 'code', null, evidenceStates],
    ['landlordConsentCheck', 'Landlord consent check', 'code', null, evidenceStates],
    ['financialsCheck', 'Financial records check', 'code', null, evidenceStates],
    ['evidenceReviewedOn', 'Evidence checks as of', 'date'],
  ],
}
const additions = Object.entries(groups).flatMap(([group, entries]) => entries.map(([name, label, type, unit = null, constraint]) =>
  ({ name, label, type, unit, constraint, group })))
export const SELLER_FACTS = additions.filter(field => field.group !== 'Evidence')
export const CHECK_FACTS = additions.filter(field => field.group === 'Evidence' && field.type === 'code')
export const EXTRA_FIELDS = additions.map(({ name, type, unit }) =>
  ({ name, type, unit, personal: false, optional: true, omittable: true }))

export function validateAdditionalFacts(data, fields) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected a block of additional catalogue facts.')
  for (const [name, value] of Object.entries(data)) {
    const field = fields.find(item => item.name === name)
    if (!field) throw Error('Unexpected catalogue fact: ' + name)
    const { type, label, constraint } = field
    const valid = type === 'code' ? constraint.includes(value)
      : type === 'date' ? validCalendarDate(value)
      : type === 'integer' ? Number.isSafeInteger(value) && value >= constraint[0] && value <= constraint[1]
      : typeof value === 'string' && value.length > 0 && value.length <= constraint && value === value.trim()
        && !/[@<>:/#\u0000-\u001f\u007f]|\d{5}/u.test(value)
    if (!valid) throw Error('Invalid catalogue fact: ' + label)
  }
  return data
}

export function readAdditionalInput(field, value, currency) {
  if (field.name.endsWith('Minor')) {
    return value.startsWith('-') ? -parseMoney(value.slice(1), currency) : parseMoney(value, currency)
  }
  return field.type === 'integer' ? Number(value) : value.trim()
}

const base = { ref: ['Listing reference', 'Evidence'], title: ['Business title', 'Business'],
  currency: [LISTING_LABELS.currency, 'Financials'], askingPriceMinor: [LISTING_LABELS.askingPriceMinor, 'Financials'],
  monthlyRevenueMinor: [LISTING_LABELS.monthlyRevenueMinor, 'Financials'], monthlyProfitMinor: [LISTING_LABELS.monthlyProfitMinor, 'Financials'],
  monthlyRentMinor: [LISTING_LABELS.monthlyRentMinor, 'Premises'], leaseEndsOn: [LISTING_LABELS.leaseEndsOn, 'Premises'],
  areaSqFt: [LISTING_LABELS.areaSqFt, 'Premises'], asOf: [LISTING_LABELS.asOf, 'Evidence'],
  moderatedOn: ['Moderation date', 'Evidence'], basis: ['Source basis', 'Evidence'] }

const comparison = [
  ['profitMultiple', 'Ask divided by annual profit', 'decimal', '×'],
  ['simplePaybackMonths', 'Simple profit payback', 'decimal', 'months'],
  ['profitYieldPercent', 'Annual profit relative to ask', 'decimal', '%'],
  ['ownerAdjustedYieldPercent', 'Yield after stated owner replacement cost', 'decimal', '%'],
  ['netMarginPercent', 'Net profit margin', 'decimal', '%'],
  ['rentSharePercent', 'Monthly rent share of revenue', 'decimal', '%'],
  ['leaseMonthsRemaining', 'Approximate months remaining at facts date', 'decimal', 'months'],
  ['leasePaybackCover', 'Remaining lease relative to simple payback', 'decimal', '×'],
  ['yearsTrading', 'Years since establishment (calendar years)', 'integer', 'years'],
  ['listingSummary', 'Summary of disclosed terms', 'text'],
  ['reportedStrengths', 'Reported operating indicators', 'text'],
  ['missingDetails', 'Undisclosed diligence facts', 'text'],
  ['reviewFlags', 'Points to confirm', 'text'],
  ['sellerQuestions', 'Questions for the seller', 'text'],
].map(([name, label, type, unit = null]) => ({ name, label, type, unit, group: 'Derived comparisons' }))

export function describeFacts(fields) {
  const sourceNames = new Set(fields.map(field => field.name))
  return [...fields.map(field => {
    const meta = additions.find(item => item.name === field.name)
    const [label, group] = base[field.name] ?? [LISTING_LABELS[field.name] ?? field.name, 'Business']
    return { ...field, label: meta?.label ?? label, group: meta?.group ?? group }
  }), ...comparison.filter(field => !sourceNames.has(field.name))]
}

const dueDiligence = [
  ['leaseAssignment', 'Ask whether the premises can pass to a buyer and what written approval is required.'],
  ['leaseEndsOn', 'Ask for the current lease end date and any renewal terms.'],
  ['areaSqFt', 'Confirm the usable premises area.'],
  ['premisesType', 'Confirm the premises type and permitted use.'],
  ['employees', 'Ask for the headcount without requesting staff names.'],
  ['staffContinuity', 'Confirm expected staffing after handover.'],
  ['permissionTransfer', 'Ask which operating permissions need renewal or a new application.'],
  ['equipmentIncluded', 'Ask which equipment, software rights and contracts come with the transfer.'],
  ['financialBasis', 'Ask which period and records support the reported financial figures.'],
]

const ratio = (numerator, denominator, scale = 1) => numerator == null || !(denominator > 0)
  ? null : (numerator / denominator * scale).toFixed(2)
const amount = (row, key) => row[key] == null ? null : formatMoney(row[key], row.currency)

export function compareFacts(row) {
  const yearly = row.annualProfitMinor ?? (row.monthlyProfitMinor == null ? null : row.monthlyProfitMinor * 12)
  const revenue = row.annualProfitMinor != null ? row.annualRevenueMinor : row.monthlyRevenueMinor
  const periodProfit = row.annualProfitMinor ?? row.monthlyProfitMinor
  const monthly = yearly == null ? null : yearly / 12
  const ask = row.askingPriceMinor
  const payback = ratio(ask, monthly)
  const remaining = row.leaseEndsOn == null ? null : Math.max(0, (Date.parse(row.leaseEndsOn) - Date.parse(row.asOf)) / (365.25 / 12 * 86400000))
  const monthlyRevenue = row.monthlyRevenueMinor ?? (row.annualRevenueMinor == null ? null : row.annualRevenueMinor / 12)
  const asking = amount(row, 'askingPriceMinor')
  const replacement = row.monthlyOwnerReplacementCostMinor
  const missing = dueDiligence.filter(([key]) => row[key] == null)
  const concerns = [
    row.leaseAssignment !== 'reported_available' ? 'Confirm assignment terms with the landlord.' : null,
    row.ownerInvolvement === 'full_time' ? 'Check the cost and availability of replacing the owner’s time.' : null,
    row.staffContinuity !== 'continuing' ? 'Confirm who plans to stay through the transition.' : null,
    row.financialsCheck !== 'reviewed' ? 'Review the records supporting the stated figures.' : null,
  ].filter(Boolean)
  const indicators = [
    row.renewalMonths > 0 ? 'Seller reports a renewal option.' : null,
    row.staffContinuity === 'continuing' ? 'Seller expects staff to continue.' : null,
    row.equipmentIncluded === 'yes' ? 'Seller reports equipment is included.' : null,
    row.accountsAvailability === 'on_request' ? 'Seller reports accounts are available on request.' : null,
  ].filter(Boolean)
  return {
    profitMultiple: ratio(ask, yearly), simplePaybackMonths: payback,
    profitYieldPercent: ratio(yearly, ask, 100),
    ownerAdjustedYieldPercent: yearly == null || replacement == null ? null : ratio(yearly - replacement * 12, ask, 100),
    netMarginPercent: ratio(periodProfit, revenue, 100), rentSharePercent: ratio(row.monthlyRentMinor, monthlyRevenue, 100),
    leaseMonthsRemaining: remaining == null ? null : remaining.toFixed(2),
    leasePaybackCover: ratio(remaining, monthly > 0 && ask > 0 ? ask / monthly : null),
    yearsTrading: row.establishedYear == null ? null : Math.max(0, Number(row.asOf.slice(0, 4)) - row.establishedYear),
    listingSummary: [row.category + ' · ' + row.region, asking && 'Asking ' + asking,
      row.establishedYear && 'Established ' + row.establishedYear].filter(Boolean).join(' · '),
    reportedStrengths: indicators.join('\n') || null,
    missingDetails: missing.map(([key]) => describeLabel(key)).join('\n') || null,
    reviewFlags: concerns.join('\n') || null,
    sellerQuestions: missing.map(([, question]) => question).join('\n') || null,
  }
}

function describeLabel(name) {
  return additions.find(field => field.name === name)?.label ?? LISTING_LABELS[name] ?? name
}

export function formatCatalogueValue(field, value, currency) {
  if (value == null) return 'Not provided'
  if (field.name.endsWith('Minor')) return formatMoney(value, currency)
  if (field.type === 'code' && typeof value === 'string') return value.replaceAll('_', ' ')
  return String(value)
}
