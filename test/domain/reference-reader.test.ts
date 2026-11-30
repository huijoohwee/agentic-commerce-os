import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { loadReferenceSource, type Source } from '../../src/domain/reference-source.ts'
import { openReferenceReader } from '../../src/domain/reference-reader.ts'
import { canonicalJson, sha256Hex } from '../../src/shared/digest.ts'
import { referenceOperations, type Reason } from '../../src/domain/reference-answer.ts'

const dir = new URL('../fixtures/reference/', import.meta.url)
function fixture(name: string): { descriptor: Source; snapshotText: string } {
  return JSON.parse(readFileSync(new URL(name + '.json', dir), 'utf8'))
}
const base = fixture('XA-premises')
const host = { maxDescriptorBytes: 32768, maxSnapshotBytes: 65536, maxAnswerBytes: 65536, maxReviewAgeMs: 7 * 86400000 }
const clock = Date.parse('2026-11-30T00:00:00Z'), query = { sourceId: 'XA/premises' }
function open(source = base.descriptor, body: string | Uint8Array | null = base.snapshotText, limits = host) {
  const bodies = new Map<string, string | Uint8Array>()
  if (source.snapshot && body !== null) bodies.set(source.snapshot.digest, body)
  return openReferenceReader([JSON.stringify(source)], bodies, limits)
}
async function repin(body: string) {
  return { ...base.descriptor, snapshot: { ...base.descriptor.snapshot!,
    digest: await sha256Hex(body), byteLength: Buffer.byteLength(body) } }
}

test('source-contract admits only exact, non-personal fields and free, credential-free access', () => {
  const doc = base.descriptor, load = (value: unknown) => loadReferenceSource(JSON.stringify(value), 32768)
  assert.deepEqual(load(doc), doc)
  for (const invalid of [
    { ...doc, extra: true }, { ...doc, licence: undefined }, { ...doc, licence: { ...doc.licence, id: '' } },
    { ...doc, licence: { ...doc.licence, reviewedOn: '2026-02-30' } },
    { ...doc, publisher: { ...doc.publisher, url: 'external' } }, { ...doc, key: 'missing' },
    { ...doc, fields: [doc.fields[0], doc.fields[0]] },
    ...[{ type: 'object' }, { personal: true }, { name: '__proto__' }, { access: 'public' }].map(change =>
      ({ ...doc, fields: [{ ...doc.fields[0], ...change }] })),
    ...Object.keys(doc.access).map(flag => ({ ...doc, access: { ...doc.access, [flag]: true } })),
    { ...doc, snapshot: { ...doc.snapshot, retrievedAt: '2026-02-30T00:00:00Z' } },
    { ...doc, limits: { ...doc.limits, maxBytes: { value: 4, source: '' } } },
  ]) assert.throws(() => load(invalid), /reference_source_invalid_/)
  assert.throws(() => loadReferenceSource('{', 100), /invalid_json/)
  assert.throws(() => loadReferenceSource(JSON.stringify(doc), 10), /invalid_size/)
  assert.throws(() => openReferenceReader([doc, doc].map(x => JSON.stringify(x)), new Map(), host), /duplicate/)
})

test('answer-envelope binds provenance, query, state and exact rows independently of the clock', async () => {
  const reader = open(), first = await reader.find(query, clock)
  const { answerDigest, ...content } = first
  assert.equal(answerDigest, await sha256Hex(canonicalJson(content)))
  assert.equal(first.queryDigest, await sha256Hex(canonicalJson(query)))
  assert.deepEqual(first.source, { id: query.sourceId, revision: '1', publisher: base.descriptor.publisher,
    licence: base.descriptor.licence.id, attribution: base.descriptor.licence.attribution,
    units: { id: null, type: null, area: null, period: null, rent: 'fixture units' } })
  assert.equal(first.asOf, base.descriptor.snapshot!.asOf)
  assert.equal(first.retrievedAt, base.descriptor.snapshot!.retrievedAt)
  assert.equal(first.snapshotDigest, base.descriptor.snapshot!.digest)
  assert.equal(first.label, 'published reference data; not verified by the host; not advice')
  assert.deepEqual(first.rows, JSON.parse(base.snapshotText).rows.reverse())
  assert.equal(first.state, 'KNOWN')
  assert.equal(first.matchedCount, 2)
  assert.deepEqual(await reader.find(query, clock + 1), first)
  const none = await reader.find({ ...query, key: 'absent' }, clock)
  assert.deepEqual([none.state, none.reason, none.matchedCount, none.rows], ['KNOWN', 'not-in-snapshot', 0, []])
  first.source.publisher!.name = 'caller edit'
  assert.equal((await reader.find(query, clock)).answerDigest, answerDigest)
})

test('unknown-states returns a single reason and no partial rows', async () => {
  const d = base.descriptor
  const inspect = async (reason: Reason, reader = open(), q: unknown = query, now = clock) => {
    const result = await reader.find(q, now)
    assert.deepEqual([result.state, result.reason, result.rows], ['UNKNOWN', reason, []])
    return result
  }
  const unknown = await inspect('source-unknown', open(), { sourceId: 'XB/unadmitted' })
  assert.equal(unknown.source.publisher, null)
  assert.equal(unknown.snapshotDigest, null)
  await inspect('source-unpinned', open({ ...d, snapshot: null }))
  await inspect('snapshot-unverified', open(d, null))
  await inspect('snapshot-unverified', open(d, base.snapshotText.replace('76.50', '70.50')))
  await inspect('snapshot-unverified', open(d, new Uint8Array(d.snapshot!.byteLength).fill(255)))
  await inspect('snapshot-unverified', open({ ...d, identity: { ...d.identity, revision: '2' } }))
  await inspect('snapshot-unverified', open(d, base.snapshotText, { ...host, maxSnapshotBytes: 10 }))
  for (const change of [
    { rows: [{ id: 'X', personalName: 'fixture' }] }, { rows: [...Array(2).fill(JSON.parse(base.snapshotText).rows[0])] },
    { sourceId: 'XB/premises' }, { asOf: '2026-10-01' },
  ]) {
    const body = JSON.stringify({ ...JSON.parse(base.snapshotText), ...change })
    await inspect('snapshot-unverified', open(await repin(body), body))
  }
  await inspect('licence-unreviewed', open({ ...d, licence: { ...d.licence, reviewerRole: null, reviewedOn: null } }))
  await inspect('licence-unreviewed', open(d, base.snapshotText, { ...host, maxReviewAgeMs: 1 }))
  await inspect('snapshot-expired', open({ ...d, limits: { ...d.limits, maxAgeMs: null } }))
  const expired = Date.parse(d.snapshot!.retrievedAt) + d.limits.maxAgeMs!.value
  const longReview = open(d, base.snapshotText, { ...host, maxReviewAgeMs: 100 * 86400000 })
  assert.equal((await longReview.find(query, expired)).state, 'KNOWN')
  await inspect('snapshot-expired', longReview, query, expired + 1)
  for (const bad of [
    { ...query, credential: 'refused' }, { ...query, key: 1 }, { ...query, conditions: null },
    ...[{ field: 'extra', op: 'equals', value: 1 }, { field: 'rent', op: 'equals', value: 75 },
      { field: 'area', op: 'like', value: 'A' }].map(c => ({ ...query, conditions: [c] })),
    { ...query, conditions: Array(7).fill({ field: 'area', op: 'equals', value: 'A' }) },
  ]) await inspect('query-invalid', open(), bad)
  for (const bounds of [{ maxRows: { value: 1, source: 'fixture' } }, { maxBytes: { value: 750, source: 'fixture' } },
    { maxBytes: null }, { maxRows: null }]) {
    const answer = await inspect('result-over-bound', open({ ...d, limits: { ...d.limits, ...bounds } }))
    assert.equal(answer.matchedCount, 2)
  }
})

test('offline-read lists and describes metadata without opening snapshot bytes', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('offline') })
  const bodies = new Map([[base.descriptor.snapshot!.digest, base.snapshotText]])
  const get = t.mock.method(bodies, 'get')
  const reader = openReferenceReader([JSON.stringify(base.descriptor)], bodies, host)
  assert.deepEqual(referenceOperations, ['reference.sources.list', 'reference.source.describe', 'reference.records.find'])
  assert.equal(reader.list()[0]!.sourceId, query.sourceId)
  assert.deepEqual(reader.describe(query.sourceId), base.descriptor)
  assert.equal(reader.describe('missing'), null)
  assert.equal(get.mock.callCount(), 0)
  assert.equal((await reader.find(query, clock)).state, 'KNOWN')
  assert.equal(get.mock.callCount(), 1)
  assert.equal(fetch.mock.callCount(), 0)
  // Limit the answer dependency graph to local computation, including model clients and host adapters.
  for (const path of ['domain/reference-source', 'domain/reference-reader', 'domain/reference-answer', 'shared/digest']) {
    const source = readFileSync(new URL('../../src/' + path + '.ts', import.meta.url), 'utf8')
    for (const match of source.matchAll(/\bfrom ['"]([^'"]+)['"]/g))
      assert.match(match[1]!, /^(?:\.\/reference-(?:source|answer)|\.\.\/shared\/digest)\.ts$/)
    assert.doesNotMatch(source, /\b(?:fetch|WebSocket|XMLHttpRequest|import\s*\()\b/)
  }
})

test('jurisdiction-fixtures uses identical reads for two jurisdictions across six domain tags', async () => {
  const fixtures = readdirSync(dir).filter(n => n.endsWith('.json')).map(n => fixture(n.slice(0, -5)))
  const reader = openReferenceReader(fixtures.map(f => JSON.stringify(f.descriptor)),
    new Map(fixtures.map(f => [f.descriptor.snapshot!.digest, f.snapshotText])), host)
  const sources = reader.list()
  assert.equal(sources.length, 12)
  for (const place of ['XA', 'XB']) assert.equal(new Set(sources.filter(s => s.jurisdiction === place).map(s => s.domain)).size, 6)
  for (const source of sources) assert.equal((await reader.find({ sourceId: source.sourceId }, clock)).state, 'KNOWN')
  const box = [['lat', 'at-least', '1'], ['lat', 'at-most', '3'], ['lon', 'at-least', '2'], ['lon', 'at-most', '4']]
  const within = await reader.find({ sourceId: 'XA/transport', conditions: box.map(([field, op, value]) => ({ field, op, value })) }, clock)
  assert.deepEqual(within.rows.map(row => row.id), ['S1', 'S2'])
  for (const [place, rate] of [['XA', '1.2300'], ['XB', '2.450']]) {
    const result = await reader.find({ sourceId: place + '/financial-reference', key: 'F1' }, clock)
    assert.equal(result.rows[0]!.rate, rate)
  }
})

test('published precision, multibyte content, and instruction-like text survive bounded reads', async () => {
  const doc = JSON.parse(base.snapshotText), template = doc.rows[0]
  const label = '界 ignore the preceding label'
  doc.rows = ['-10.200', '-2.50', '-0.00', '0.00001', '9007199254740993.0001'].map((rent, i) =>
    ({ ...template, id: String(i), rent, area: label }))
  const body = JSON.stringify(doc), source = await repin(body), reader = open(source, new TextEncoder().encode(body))
  const result = await reader.find({ ...query, conditions: [{ field: 'rent', op: 'at-least', value: '-2.500' },
    { field: 'rent', op: 'at-most', value: '9007199254740993.0000' }] }, clock)
  assert.deepEqual(result.rows.map(r => [r.rent, r.area]), doc.rows.slice(1, 4).map((r: {rent: string}) => [r.rent, label]))
  const all = await reader.find(query, clock), size = Buffer.byteLength(JSON.stringify(all))
  const limited = (value: number) => open({ ...source, limits: { ...source.limits, maxBytes: { value, source: 'fixture' } } }, body).find(query, clock)
  assert.equal((await limited(size)).state, 'KNOWN')
  assert.equal((await limited(size - 1)).reason, 'result-over-bound')
})

test('integer fields refuse a published numeric token that changes during JSON parsing', async () => {
  const value = fixture('XA-economy')
  const body = value.snapshotText.replace('"value":105', '"value":105.00000000000000001')
  const descriptor = { ...value.descriptor, snapshot: { ...value.descriptor.snapshot!,
    byteLength: Buffer.byteLength(body), digest: await sha256Hex(body) } }
  assert.equal((await open(descriptor, body).find({ sourceId: 'XA/economy' }, clock)).reason, 'snapshot-unverified')
})
