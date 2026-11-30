import { LISTING_FIELDS, LISTING_LABELS, listingFieldIssues, validCalendarDate } from './drafts.js'
import { moneyDigits } from './launch.js'
import { invokeSmePackTool, loadPack } from './sme-business-pack-core.js'
import { CHECK_FACTS, EXTRA_FIELDS, SELLER_FACTS, validateAdditionalFacts } from './transfer-facts.js'

export const SOURCE_ID = 'SG/business-transfer-listings'
export const POLICY = 'transfer-rehearsal/v1'
export const PUBLIC_FACTS = LISTING_FIELDS.filter(({ key }) => !['country', 'sourceUrl'].includes(key))
const publicKeys = ['title', ...PUBLIC_FACTS.map(field => field.key)]
const rowKeys = ['ref', ...publicKeys, 'moderatedOn', 'basis']
const types = { ref: 'code', currency: 'code', basis: 'code', asOf: 'date', moderatedOn: 'date',
  leaseEndsOn: 'date', areaSqFt: 'decimal', establishedYear: 'integer', employees: 'integer' }
export const catalogueFields = () => [...rowKeys.map(name => {
  const type = name.endsWith('Minor') ? 'integer' : types[name] ?? 'text'
  return { name, type, unit: name.endsWith('Minor') ? 'currency minor units' : name === 'areaSqFt' ? 'sq ft' : null,
    personal: false, ...(['integer', 'decimal'].includes(type) || name === 'leaseEndsOn' ? { optional: true } : {}) }
}), ...EXTRA_FIELDS]
const digestPattern = /^[a-f0-9]{64}$/u
const regions = ['Central', 'East', 'North', 'North-East', 'West']
const reasons = ['approved-public-facts', 'incomplete-required-fact', 'personal-data-in-public-block',
  'attestation-missing', 'unsupported-claim', 'duplicate-listing', 'stale-facts', 'seller-withdrew', 'out-of-jurisdiction']
const encoder = new TextEncoder()
const hasKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && keys.length === Object.keys(value).length && keys.every(key => Object.hasOwn(value, key))
const cleanText = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max
  && value.trim() === value && !/[\u0000-\u001f\u007f]/u.test(value)
function publicText(value) {
  return cleanText(value, 120) && !/[@<>:/#]|\d{5}|(?:\d[ .()-]*){8}|\b(?:street|road|avenue|block|unit)\s*\d/i.test(value)
}
function requireValue(condition, message) { if (!condition) throw new Error(message) }
function validateSellerFacts(additional, base) {
  validateAdditionalFacts(additional, SELLER_FACTS)
  requireValue(!additional.leaseStartsOn || !base.leaseEndsOn || additional.leaseStartsOn <= base.leaseEndsOn,
    'Lease start must be on or before lease end.')
  requireValue(!additional.revenueBand || base.currency === 'SGD', 'Revenue bands use SGD.')
}
function validateFacts(facts) {
  requireValue(hasKeys(facts, publicKeys), 'Public facts contain missing or unexpected fields.')
  requireValue(publicText(facts.title), 'Public title needs a short alias without contact or address details.')
  requireValue(publicText(facts.category), 'Category needs a short business activity without identifying details.')
  requireValue(regions.includes(facts.region), 'Region must be Central, East, North, North-East or West.')
  requireValue(validCalendarDate(facts.asOf), 'Facts as of needs a calendar date.')
  const listing = { ...facts, status: 'draft', schemaVersion: 1, country: 'SG', sourceUrl: '',
    leaseEndsOn: facts.leaseEndsOn ?? '', areaSqFt: facts.areaSqFt === null ? null : Number(facts.areaSqFt) }
  delete listing.title
  const issues = listingFieldIssues(listing)
  requireValue(!issues.length, issues.map(issue => issue.message).join(' '))
  requireValue(facts.areaSqFt === null || typeof facts.areaSqFt === 'string' && /^(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(facts.areaSqFt),
    'Premises area needs a decimal number or an unknown value.')
  requireValue(facts.leaseEndsOn !== '', 'Use an explicit unknown lease end.')
}

export function prepareSubmission(draft, { title, contact, authority, consent, synthetic = false, additional = {} }) {
  const listing = draft?.listing
  requireValue(listing && draft.revision > 0 && listing.status === 'draft', 'Choose an active saved listing draft.')
  const issues = listingFieldIssues(listing)
  requireValue(!issues.length, issues.map(issue => issue.message).join(' '))
  requireValue(listing.country === 'SG', 'Country code must be SG.')
  const facts = { title }
  for (const { key } of PUBLIC_FACTS) {
    const value = listing[key]
    facts[key] = value === '' ? null : key === 'areaSqFt' && value !== null ? value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 21 }) : value
  }
  validateFacts(facts)
  requireValue(cleanText(contact, 180), 'Add a private reply channel.')
  requireValue(authority === true && consent === true, 'Confirm authority and consent to publish the public facts.')
  validateSellerFacts(additional, facts)
  requireValue(synthetic || !Object.hasOwn(additional, 'businessOverview'), 'An overview is available for invented rehearsals.')
  const enriched = Object.keys(additional).length > 0
  return { schema: enriched ? 'commerce.listing-submission/v2' : 'commerce.listing-submission/v1',
    synthetic, public: enriched ? { ...facts, ...additional } : facts,
    attestation: { authority, consent, asOf: facts.asOf }, private: { contact } }
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('')
}
// Bind the exact exported submission bytes and a single current decision per opaque reference.
export async function submissionDigest(text) { return sha256(text) }

export async function buildRehearsalPack(records, asOf, revision) {
  requireValue(validCalendarDate(asOf) && /^rehearsal-[1-9]\d{0,8}$/u.test(revision), 'Invalid rehearsal identity.')
  requireValue(Array.isArray(records) && records.length <= 100, 'Rehearsal exceeds 100 decisions.')
  const seen = new Set(), submissions = new Set(), rows = []
  for (const { submissionText, decision } of structuredClone(records)) {
    const decisionKeys = ['ref', 'policy', 'submissionDigest', 'disposition', 'reason', 'date']
    const checked = decision && Object.hasOwn(decision, 'checks')
    if (checked) decisionKeys.push('checks')
    requireValue(hasKeys(decision, decisionKeys)
      && /^EX-[A-Z0-9]{3,16}$/u.test(decision.ref) && decision.policy === POLICY && validCalendarDate(decision.date)
      && decision.date <= asOf && reasons.includes(decision.reason) && digestPattern.test(decision.submissionDigest), 'Invalid moderation decision.')
    requireValue(!seen.has(decision.ref) && !submissions.has(decision.submissionDigest), 'Duplicate reference or submission.')
    seen.add(decision.ref); submissions.add(decision.submissionDigest)
    requireValue(typeof submissionText === 'string' && encoder.encode(submissionText).length <= 8192
      && await sha256(submissionText) === decision.submissionDigest, 'Submission digest mismatch.')
    const item = JSON.parse(submissionText)
    const enriched = item?.schema === 'commerce.listing-submission/v2'
    requireValue((enriched || item?.schema === 'commerce.listing-submission/v1') && item.synthetic === true,
      'Rehearsals accept synthetic submissions only.')
    if (decision.disposition !== 'publish') {
      requireValue(decision.disposition === 'withdraw' ? decision.reason === 'seller-withdrew'
        : ['return', 'decline'].includes(decision.disposition) && !['approved-public-facts', 'seller-withdrew'].includes(decision.reason),
        'Disposition and reason must agree.')
      continue
    }
    requireValue(decision.disposition === 'publish' && decision.reason === 'approved-public-facts', 'Publish requires approved public facts.')
    requireValue(hasKeys(item, ['schema', 'synthetic', 'public', 'attestation', 'private'])
      && hasKeys(item.private, ['contact']) && cleanText(item.private.contact, 180), 'Invalid submission blocks.')
    requireValue(item.public && typeof item.public === 'object' && !Array.isArray(item.public), 'Expected a public facts block.')
    const facts = Object.fromEntries(Object.entries(item.public).filter(([key]) => publicKeys.includes(key)))
    const additional = Object.fromEntries(Object.entries(item.public).filter(([key]) => !publicKeys.includes(key)))
    validateFacts(facts)
    requireValue(enriched || !Object.keys(additional).length, 'Unexpected facts in an older submission.')
    validateSellerFacts(additional, facts)
    const checks = checked ? validateAdditionalFacts(decision.checks, CHECK_FACTS) : {}
    requireValue(hasKeys(item.attestation, ['authority', 'consent', 'asOf']) && item.attestation.authority === true
      && item.attestation.consent === true && item.attestation.asOf === item.public.asOf, 'Authority and dated consent are required.')
    requireValue(item.public.asOf <= decision.date && Date.parse(asOf) - Date.parse(item.public.asOf) <= 30 * 86400000,
      'Stale or future facts require reconfirmation.')
    const reviewed = Object.values(checks).some(value => ['reviewed', 'inconclusive'].includes(value))
    const extra = Object.fromEntries(EXTRA_FIELDS.flatMap(({ name }) => {
      const value = name === 'evidenceReviewedOn' && reviewed ? decision.date : additional[name] ?? checks[name]
      return value === undefined ? [] : [[name, value]]
    }))
    rows.push({ ref: decision.ref, ...Object.fromEntries(publicKeys.map(key => [key, facts[key]])),
      moderatedOn: decision.date, basis: 'self_reported', ...extra })
  }
  rows.sort((a, b) => a.ref < b.ref ? -1 : 1)
  const snapshotText = JSON.stringify({ schema: 'reference.snapshot/v1', sourceId: SOURCE_ID, revision, asOf, rows }) + '\n'
  const byteLength = encoder.encode(snapshotText).length
  requireValue(byteLength <= 65536, 'Snapshot exceeds 65,536 bytes.')
  const bound = value => ({ value, source: POLICY })
  return { descriptor: { schema: 'reference.source/v1', identity: { id: 'business-transfer-listings', jurisdiction: 'SG',
    revision, domain: 'business-transfers' }, publisher: { name: 'Commerce synthetic catalogue', role: 'fixture publisher' },
    licence: { id: 'CC0-1.0', attribution: 'Invented rehearsal records', reviewerRole: 'fixture reviewer', reviewedOn: asOf },
    access: { requiresKey: false, requiresAccount: false, requiresFee: false }, key: 'ref', fields: catalogueFields(),
    limits: { maxAgeMs: bound(7 * 86400000), maxRows: bound(100), maxBytes: bound(65536), maxConditions: bound(4) },
    snapshot: { digest: await sha256(snapshotText), byteLength, asOf, retrievedAt: asOf + 'T00:00:00.000Z' } }, snapshotText }
}

export function visibleTransfers(rows, { category, region, ceiling }) {
  return rows.filter(row => (!category || row.category === category) && (!region || row.region === region)
    && (ceiling === null || row.currency === 'SGD' && row.askingPriceMinor !== null && row.askingPriceMinor <= ceiling))
}

export function transferCitation(answer, row) {
  requireValue(answer?.state === 'KNOWN' && answer.source.id === SOURCE_ID && digestPattern.test(answer.snapshotDigest)
    && validCalendarDate(answer.asOf) && answer.rows.includes(row) && row.basis === 'self_reported', 'Choose a dated catalogue listing.')
  return { ref: row.ref, snapshotDigest: answer.snapshotDigest, asOf: answer.asOf, factsAsOf: row.asOf,
    synthetic: answer.source.revision.startsWith('rehearsal-') }
}

export async function checkTransfer(answer, row, context = {}) {
  const citation = transferCitation(answer, row), inputs = { currency_code: row.currency, business_activity: row.category, operating_area: row.region }
  const divisor = 10 ** moneyDigits(row.currency)
  for (const [source, key] of [['askingPriceMinor', 'purchase_price'], ['monthlyRevenueMinor', 'monthly_revenue'],
    ['monthlyRentMinor', 'location_monthly_cost'], ['securityDepositMinor', 'location_deposit'],
    ['equipmentResaleMinor', 'equipment_resale_estimate'], ['fitOutEstimateMinor', 'improvements_current_estimate']])
    if (row[source] != null) inputs[key] = row[source] / divisor
  for (const [source, key] of [['renewalMonths', 'location_renewal_months'], ['leaseAssignment', 'location_assignment_status'],
    ['fitOutYear', 'improvements_reference_year'], ['financialPeriodMonths', 'financial_period_months']])
    if (row[source] != null) inputs[key] = row[source]
  const financialBasis = { historical_records: 'historical_records', seller_estimate: 'current_estimate', forward_estimate: 'forward_estimate' }
  if (Object.hasOwn(financialBasis, row.financialBasis)) inputs.financial_basis = financialBasis[row.financialBasis]
  const evidence = Object.entries(inputs).map(([field_key, value]) => ({ field_key, value, date: row.asOf, provenance: 'self_reported', observer_role: 'author' }))
  const editable = ['buyer_budget', 'target_handover_months', 'operator_experience', 'purchase_price', 'transition_costs',
    'asset_setup_costs', 'transaction_professional_costs', 'immediate_reinvestment_costs', 'monthly_operating_costs',
    'working_capital_months', 'location_obligation', 'location_monthly_cost', 'location_term_months', 'location_deposit', 'available_cash']
  for (const key of Object.keys(context)) requireValue(editable.includes(key) && !(key in inputs), 'Edit only unsupplied worksheet fields.')
  const report = await invokeSmePackTool('business.plan.build', { pack_id: 'sme.takeover-checker', inputs: { ...inputs, ...context }, evidence })
  requireValue(!report.check.completeness.invalid_fields.length, 'Check the stated budget, handover timing and experience.')
  return { citation, worksheet: JSON.parse(report.worksheet.json), model: report.model }
}

export async function prepareEnquiry(answer, row, { buyer_budget, target_handover_months, operator_experience,
  buyer_intent, buyer_industry, message, replyChannel }) {
  requireValue(cleanText(message, 280) && cleanText(replyChannel, 180), 'Add a message of up to 280 characters and a private reply channel.')
  const context = { buyer_budget, target_handover_months, operator_experience }
  requireValue(Object.values(context).every(value => value != null && value !== ''), 'Complete the buyer context.')
  const { citation } = await checkTransfer(answer, row, context)
  const qualifiers = { buyer_intent, buyer_industry }
  for (const [key, value] of Object.entries(qualifiers))
    requireValue(value == null || ENQUIRY_FIELDS[key].includes(value), 'Check the additional buyer context.')
  const optional = Object.fromEntries(Object.entries(qualifiers).filter(([, value]) => value != null))
  return { schema: 'commerce.transfer-enquiry/v1', ...citation, currency: row.currency, ...context, ...optional, message, replyChannel }
}

export const ENQUIRY_FIELDS = Object.freeze({
  buyer_intent: ['operate', 'invest', 'undecided'],
  buyer_industry: ['consumer', 'business_services', 'technology', 'production', 'other', 'new_operator'],
})
export const takeoverProtocol = () => loadPack('sme.takeover-checker')
export { LISTING_LABELS }
