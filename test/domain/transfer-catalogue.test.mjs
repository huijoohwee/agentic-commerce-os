import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { loadReferenceSource } from '../../src/domain/reference-source.ts'
import { openReferencePackHost, invokeSmeServiceTool } from '../../src/local-first/sme-reference-tools.ts'
import { fetchLocalFirst } from '../../src/local-first/worker.ts'
import { buildRehearsalPack, checkTransfer, POLICY, prepareEnquiry, prepareSubmission, SOURCE_ID,
  submissionDigest, visibleTransfers } from '../../public/local-first/transfer-records.js'
import { compareFacts } from '../../public/local-first/transfer-facts.js'

const sample = JSON.parse(readFileSync(new URL('../../config/transfer-rehearsal.json', import.meta.url)))
const date = sample.descriptor.snapshot.asOf, now = Date.parse(date), day = 86400000
const query = { sourceId: SOURCE_ID }, tool = 'reference.records.find'
const context = { buyer_budget: 75000, target_handover_months: 2, operator_experience: 'related_reported' }
const facts = { status: 'draft', schemaVersion: 1, category: 'Prototyping', country: 'SG', region: 'North', currency: 'SGD',
  askingPriceMinor: 4612500, monthlyRevenueMinor: null, monthlyProfitMinor: -5700, monthlyRentMinor: 138000,
  establishedYear: 2018, leaseEndsOn: '', areaSqFt: 420.5, employees: 0, sourceUrl: 'https://example.invalid/private', asOf: '2026-11-25' }
const seller = { title: 'Prototype workshop', contact: 'Private fixture channel', authority: true, consent: true, synthetic: true }
const draft = (listing = facts) => ({ title: 'Private name', description: 'Private notes', revision: 1, listing })
const submission = (overrides = {}) => prepareSubmission(draft(), { ...seller, ...overrides })
const record = async (ref, item = submission(), overrides = {}) => {
  const submissionText = JSON.stringify(item, null, 2)
  return { submissionText, decision: { ref, policy: POLICY, submissionDigest: await submissionDigest(submissionText),
    disposition: 'publish', reason: 'approved-public-facts', date: '2026-11-29', ...overrides } }
}
const build = records => buildRehearsalPack(records, date, 'rehearsal-1')
const read = async (pack = sample, args = query, clock = now) =>
  (await openReferencePackHost([pack], 30 * day)).reader.find(args, clock)

test('seller projection keeps the chosen alias and declared facts, and gives field reasons', () => {
  const result = submission()
  assert.deepEqual(result.private, { contact: seller.contact })
  assert.equal(result.public.areaSqFt, '420.5')
  assert.equal(result.public.leaseEndsOn, null)
  assert.equal(result.public.monthlyRevenueMinor, null)
  assert.equal(result.public.employees, 0)
  for (const word of ['Private name', 'Private notes', 'example.invalid', 'country', 'sourceUrl', 'contact']) assert.ok(!JSON.stringify(result.public).includes(word))
  for (const [listing, options, reason] of [
    [{ ...facts, country: 'XX' }, seller, /Country/], [{ ...facts, category: '' }, seller, /Category/],
    [{ ...facts, status: 'archived' }, seller, /active/], [{ ...facts, region: 'Unit 7' }, seller, /Region/],
    [facts, { ...seller, title: 'contact@example.invalid' }, /title/], [facts, { ...seller, consent: false }, /consent/],
    [facts, { ...seller, authority: false }, /authority/], [facts, { ...seller, contact: '' }, /reply/],
  ]) assert.throws(() => prepareSubmission(draft(listing), options), reason)
})

test('moderation binds decisions to exact files, separates rehearsals and excludes withdrawals', async () => {
  const published = await record('EX-101'), second = await record('EX-102', submission({ title: 'Workroom' }))
  const first = await build([second, published])
  assert.deepEqual(first, await build([published, second]))
  const oldRow = (await read(first)).rows[0], enrichedRow = JSON.parse(sample.snapshotText).rows[0]
  assert.deepEqual(oldRow, Object.fromEntries(Object.keys(oldRow).map(key => [key, enrichedRow[key]])))
  for (const word of ['private', 'contact', 'authority', 'consent', 'sourceUrl', 'country', 'submissionDigest', 'reason'])
    assert.ok(!first.snapshotText.includes(word), word)
  for (const [disposition, reason] of [['return', 'incomplete-required-fact'], ['decline', 'unsupported-claim'], ['withdraw', 'seller-withdrew']]) {
    const next = await build([published, { ...second, decision: { ...second.decision, disposition, reason } }])
    assert.deepEqual((await read(next)).rows.map(row => row.ref), ['EX-101'])
    assert.notEqual(first.descriptor.snapshot.digest, next.descriptor.snapshot.digest)
    assert.equal((await read(first)).rows.length, 2)
  }
  for (const [item, pattern] of [
    [submission({ synthetic: false }), /synthetic/], [{ ...submission(), attestation: { authority: false, consent: true, asOf: facts.asOf } }, /consent/],
    [{ ...submission(), public: { ...submission().public, private: 'forbidden' } }, /unexpected/i],
    [{ ...submission(), public: { ...submission().public, title: 'agent@example.invalid' } }, /title/],
  ]) await assert.rejects(build([await record('EX-101', item)]), pattern)
  await assert.rejects(build([published, published]), /Duplicate/)
  await assert.rejects(build([{ ...published, submissionText: published.submissionText + ' ' }]), /digest/)
  await assert.rejects(buildRehearsalPack([published], '2027-01-04', 'rehearsal-2'), /reconfirmation/)
  const tmp = mkdtempSync(join(tmpdir(), 'transfer-drill-'))
  try {
    const file = join(tmp, 'decisions.json')
    writeFileSync(file, JSON.stringify({ asOf: date, revision: 'rehearsal-1', records: [published, second] }))
    assert.deepEqual(JSON.parse(execFileSync(process.execPath, ['scripts/dev.ts', '--transfer-snapshot', file])), first)
  } finally { rmSync(tmp, { recursive: true, force: true }) }
})

test('reader preserves strict keys, unknowns, dates and device-filter parity including the 100-row boundary', async () => {
  const full = await read()
  assert.equal(full.matchedCount, 3)
  const limits = { category: '', region: '', ceiling: 5000000 }
  const match = (await read(sample, { ...query, conditions: [
    { field: 'currency', op: 'equals', value: 'SGD' }, { field: 'askingPriceMinor', op: 'at-most', value: limits.ceiling }] })).rows
  assert.deepEqual(visibleTransfers(full.rows, limits), match)
  assert.deepEqual(visibleTransfers(full.rows, { ...limits, category: 'Repair', region: 'East' }).map(row => row.ref), ['EX-103'])
  assert.equal((await read(sample, query, now + 7 * day + 1)).reason, 'snapshot-expired')
  assert.equal((await read(sample, query, now + 31 * day)).reason, 'licence-unreviewed')
  assert.equal((await read({ ...sample, snapshotText: sample.snapshotText + ' ' })).reason, 'snapshot-unverified')
  for (const mutate of [row => { delete row.monthlyRevenueMinor }, row => { row.title = null }, row => { row.secret = null }]) {
    const body = JSON.parse(sample.snapshotText); mutate(body.rows[0])
    const snapshotText = JSON.stringify(body), descriptor = structuredClone(sample.descriptor)
    descriptor.snapshot = { ...descriptor.snapshot, digest: await submissionDigest(snapshotText), byteLength: Buffer.byteLength(snapshotText) }
    assert.equal((await read({ descriptor, snapshotText })).reason, 'snapshot-unverified')
  }
  for (const [name, flag] of [['ref', true], ['monthlyRevenueMinor', false]]) {
    const descriptor = structuredClone(sample.descriptor); descriptor.fields.find(f => f.name === name).optional = flag
    assert.throws(() => loadReferenceSource(JSON.stringify(descriptor), 32768), /invalid_/)
  }
  const records = await Promise.all(Array.from({ length: 100 }, (_, n) => record('EX-' + (100 + n), submission({ title: 'Sample workshop ' + n }))))
  const pack = await build(records)
  const host = await openReferencePackHost([pack], 30 * day)
  const hundred = await invokeSmeServiceTool(tool, query, { ...host, now: () => now })
  assert.equal(hundred.matchedCount, 100); assert.equal(hundred.rows.length, 100)
  assert.ok(Buffer.byteLength(JSON.stringify(hundred)) < 65536)
  await assert.rejects(build([...records, records[0]]), /100 decisions/)
  pack.descriptor.limits.maxRows.value = 10
  const over = await read(pack); assert.deepEqual([over.reason, over.matchedCount, over.rows], ['result-over-bound', 100, []])
})

test('enriched facts are typed and sparse with separate dated checks and derived comparisons', async () => {
  const extra = { annualProfitMinor: -25000, securityDepositMinor: 9, renewalMonths: 0,
    accountsAvailability: 'on_request', businessOverview: 'A small fabrication studio.' }
  const sellerRecord = submission({ additional: extra })
  assert.equal(sellerRecord.schema, 'commerce.listing-submission/v2')
  assert.throws(() => submission({ additional: { registrationCheck: 'reviewed' } }), /Unexpected/)
  assert.throws(() => submission({ additional: { securityDepositMinor: -1 } }), /Invalid/)
  assert.throws(() => submission({ synthetic: false, additional: extra }), /invented/)
  const prepared = await record('EX-155', sellerRecord, { checks: { financialsCheck: 'inconclusive' } })
  const pack = await build([prepared])
  const answer = await read(pack), row = answer.rows[0]
  for (const [key, value] of Object.entries(extra)) assert.equal(row[key], value)
  assert.equal(row.evidenceReviewedOn, '2026-11-29')
  assert.equal(row.financialsCheck, 'inconclusive')
  assert.equal(Object.hasOwn(row, 'leaseAssignment'), false)
  assert.equal(Object.hasOwn(row, 'profitMultiple'), false)
  const filter = field => ({ ...query, conditions: [{ field, op: 'at-most', value: 0 }] })
  assert.equal((await read(pack, filter('renewalMonths'))).matchedCount, 1)
  assert.equal((await read(pack, filter('fitOutYear'))).matchedCount, 0)
  const comparison = compareFacts(row)
  assert.equal(comparison.profitMultiple, null)
  assert.equal(comparison.simplePaybackMonths, null)
  assert.match(comparison.profitYieldPercent, /^-/)
  assert.match(comparison.sellerQuestions, /lease/i)
  const worksheet = (await checkTransfer(answer, row)).worksheet
  assert.equal(worksheet.inputs.location_deposit, 0.09)
  assert.equal(worksheet.inputs.location_renewal_months, 0)
  assert.ok(worksheet.evidence.some(item => item.field_key === 'location_deposit' && item.date === facts.asOf))
  await assert.rejects(build([await record('EX-155', sellerRecord, { checks: { financialsCheck: 'approved' } })]), /Invalid/)
})

test('takeover input provenance, currency precision and enquiry isolation', async () => {
  const answer = await read(), row = answer.rows[0], check = await checkTransfer(answer, row)
  assert.equal(check.citation.snapshotDigest, sample.descriptor.snapshot.digest)
  assert.equal(check.worksheet.inputs.purchase_price, 46125)
  assert.equal(check.worksheet.inputs.location_monthly_cost, 1380)
  assert.ok(!('monthly_revenue' in check.worksheet.inputs))
  assert.equal(check.model.cash_to_close, null)
  for (const evidence of check.worksheet.evidence) {
    assert.equal(evidence.provenance, 'self_reported'); assert.equal(evidence.date, row.asOf)
    assert.equal(check.worksheet.inputs[evidence.field_key], evidence.value)
  }
  const completed = await checkTransfer(answer, row, { transition_costs: 100, asset_setup_costs: 20, transaction_professional_costs: 30,
    immediate_reinvestment_costs: 10, monthly_operating_costs: 500, working_capital_months: 2, location_obligation: 'applies', location_deposit: 300 })
  assert.equal(completed.model.cash_to_close.low, 50345)
  await assert.rejects(checkTransfer(answer, row, { purchase_price: 1 }), /unsupplied/)
  const packet = await prepareEnquiry(answer, row, { ...context, message: 'Can we discuss the handover?', replyChannel: 'Private buyer channel' })
  assert.deepEqual(Object.keys(packet).sort(), ['schema','ref','snapshotDigest','asOf','factsAsOf','synthetic','currency',...Object.keys(context),'message','replyChannel'].sort())
  await assert.rejects(prepareEnquiry(answer, row, { ...context, target_handover_months: 121, message: 'Query', replyChannel: 'Reply' }), /budget/)
  const qualified = await prepareEnquiry(answer, row, { ...context, buyer_intent: 'operate', buyer_industry: 'production', message: 'Query', replyChannel: 'Reply' })
  assert.equal(qualified.buyer_industry, 'production')
  await assert.rejects(prepareEnquiry(answer, row, { ...context, buyer_intent: 'unknown-code', message: 'Query', replyChannel: 'Reply' }), /context/)
  const large = prepareSubmission(draft({ ...facts, askingPriceMinor: 123456789 }), seller)
  const largeAnswer = await read(await build([await record('EX-140', large)]))
  assert.equal((await checkTransfer(largeAnswer, largeAnswer.rows[0])).worksheet.inputs.purchase_price, 1234567.89)
  await assert.rejects(checkTransfer(answer, row, { buyer_budget: 1234567.89123 }), /budget/)
  for (const [currency, amount] of [['JPY', 4612500], ['KWD', 4612.5]]) {
    const item = prepareSubmission(draft({ ...facts, currency }), seller), ans = await read(await build([await record('EX-101', item)]))
    assert.equal((await checkTransfer(ans, ans.rows[0])).worksheet.inputs.purchase_price, amount)
  }
})

test('HTTP, MCP and local stdio return one pinned answer and released routes exclude fixtures', async () => {
  const demo = { schema: 'reference.demonstration/v1', synthetic: true, clock: new Date(now).toISOString(), maxReviewAgeMs: 30 * day, pack: sample }
  const env = { RELEASE_CANDIDATE_SHA: 'local-unreleased', MSME_REFERENCE_DEMO: JSON.stringify(demo) }
  const post = async (route, body, vars = env) => (await fetchLocalFirst(new Request('http://localhost/agentic-commerce-os/services/sme-business-pack/' + route,
    { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), vars)).json()
  const api = await post('api', { tool, arguments: query })
  const mcp = await post('mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: query } })
  assert.equal(api.answerDigest, mcp.result.structuredContent.answerDigest)
  // The operator CLI uses wall time. Freeze only its process for a reproducible offline rehearsal.
  const clockModule = 'Date.now = () => ' + now
  const local = new Client({ name: 'transfer-catalogue-test', version: '1' })
  try {
    await local.connect(new StdioClientTransport({ command: process.execPath, args: ['--import=data:text/javascript,' + encodeURIComponent(clockModule),
      'scripts/sme-business-pack-local.mjs', 'config/transfer-rehearsal.json'], env: { ...process.env, REFERENCE_REVIEW_AGE_MS: String(30 * day) } }))
    const result = await local.callTool({ name: tool, arguments: query })
    assert.equal(result.structuredContent.answerDigest, api.answerDigest)
  } finally { await local.close() }
  const released = await post('api', { tool, arguments: query }, { ...env, RELEASE_CANDIDATE_SHA: 'b'.repeat(40) })
  assert.deepEqual([released.reason, released.rows], ['source-unknown', []])
})
