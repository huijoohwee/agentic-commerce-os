import { sha256Hex } from '../shared/digest.ts'
import { referenceAnswer, type Row, type Reason } from './reference-answer.ts'
import { exact, loadReferenceSource, sourceId, validValue, type Field, type Source } from './reference-source.ts'

export type ReaderLimits = Readonly<{
  maxDescriptorBytes: number; maxSnapshotBytes: number; maxAnswerBytes: number; maxReviewAgeMs: number | null
}>
type Scalar = string | number
type Condition = { field: string; op: 'equals' | 'at-least' | 'at-most'; value: Scalar }
type Query = { sourceId: string; key?: Scalar; conditions?: Condition[] }
const encoder = new TextEncoder()
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function normalizedDecimal(value: string) {
  const [whole, fraction] = value.replace(/^-/, '').split('.')
  const digits = (fraction ?? '').replace(/0+$/, '')
  return (value.startsWith('-') && (whole !== '0' || digits) ? '-' : '') + whole + (digits ? '.' + digits : '')
}
function compare(a: Scalar, b: Scalar, field: Field): number {
  if (field.type === 'decimal') {
    const left = normalizedDecimal(String(a)), right = normalizedDecimal(String(b))
    const neg = left.startsWith('-')
    if (neg !== right.startsWith('-')) return neg ? -1 : 1
    const x = left.replace(/^-/, ''), y = right.replace(/^-/, '')
    const wholeLength = (x.split('.')[0]!).length - (y.split('.')[0]!).length
    return (neg ? -1 : 1) * (wholeLength || (x < y ? -1 : x > y ? 1 : 0))
  }
  return a < b ? -1 : a > b ? 1 : 0
}
function validQuery(value: unknown, source: Source, fields: Map<string, Field>): value is Query {
  const keys = ['sourceId']
  if (value && typeof value === 'object') {
    if (Object.hasOwn(value, 'key')) keys.push('key')
    if (Object.hasOwn(value, 'conditions')) keys.push('conditions')
  }
  if (!exact(value, keys) || typeof value.sourceId !== 'string') return false
  if ('key' in value && !validValue(value.key, fields.get(source.key)!.type)) return false
  const conditions = 'conditions' in value ? value.conditions : []
  const limit = source.limits.maxConditions
  return limit !== null && Array.isArray(conditions) && conditions.length <= limit.value && conditions.every(item => {
    if (!exact(item, ['field', 'op', 'value']) || typeof item.field !== 'string') return false
    const field = fields.get(item.field)
    return field && validValue(item.value, field.type) && ['equals', 'at-least', 'at-most'].some(op => op === item.op)
  })
}
function matches(row: Row, query: Query, key: Field, fields: Map<string, Field>): boolean {
  if (query.key !== undefined && compare(row[key.name]!, query.key, key) !== 0) return false
  return (query.conditions ?? []).every(({ field, op, value }) => {
    const actual = row[field]
    if (actual == null) return false
    const order = compare(actual, value, fields.get(field)!)
    return op === 'equals' ? order === 0 : op === 'at-least' ? order >= 0 : order <= 0
  })
}
function withinAge(now: number, since: string, maxAge: number | null): boolean {
  const age = now - Date.parse(since)
  return maxAge !== null && age >= 0 && age <= maxAge
}
async function verifiedSnapshot(body: Uint8Array | string | undefined, source: Source, maxBytes: number) {
  const pin = source.snapshot!
  if (pin.byteLength > maxBytes || body === undefined) return null
  try {
    if (typeof body === 'string' ? body.length > pin.byteLength || !body.isWellFormed() : body.byteLength !== pin.byteLength) return null
    const content = typeof body === 'string' ? body : utf8.decode(body)
    if (encoder.encode(content).length !== pin.byteLength || await sha256Hex(content) !== pin.digest) return null
    // Decimal fields use strings. Refuse a numeric token that JSON parsing rounded or rewrote.
    const data: unknown = JSON.parse(content, (_key, value: unknown, context?: { source?: string }) => {
      if (typeof value === 'number' && (!Number.isSafeInteger(value) || context?.source !== String(value)))
        throw new TypeError('reference_invalid_integer')
      return value
    })
    if (exact(data, ['schema', 'sourceId', 'revision', 'asOf', 'rows']) && data.schema === 'reference.snapshot/v1'
        && data.sourceId === sourceId(source) && data.revision === source.identity.revision
        && data.asOf === pin.asOf && Array.isArray(data.rows)) return data.rows as unknown[]
  } catch { /* Undecodable or malformed pinned bytes cannot supply a record. */ }
  return null
}

/** Only admitted descriptor text and host-resident bytes cross this boundary. No retrieval callback. */
export function openReferenceReader(descriptors: readonly string[], bodies: ReadonlyMap<string, string | Uint8Array>,
    host: ReaderLimits) {
  for (const value of [host.maxDescriptorBytes, host.maxSnapshotBytes, host.maxAnswerBytes])
    if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError('reference_invalid_host_bound')
  if (host.maxReviewAgeMs !== null && (!Number.isSafeInteger(host.maxReviewAgeMs) || host.maxReviewAgeMs < 0))
    throw new TypeError('reference_invalid_host_bound')
  const limits = { ...host }
  const catalog = new Map<string, Source>()
  for (const json of descriptors) {
    const source = loadReferenceSource(json, limits.maxDescriptorBytes), id = sourceId(source)
    if (catalog.has(id)) throw new TypeError('reference_source_duplicate')
    catalog.set(id, source)
  }
  return Object.freeze({
    list() {
      return Array.from(catalog, ([id, source]) => ({ sourceId: id, ...source.identity,
        publisher: { ...source.publisher }, asOf: source.snapshot?.asOf ?? null }))
    },
    describe(id: string) { return structuredClone(catalog.get(id) ?? null) },
    async find(input: unknown, now: number) {
      if (!Number.isSafeInteger(now) || now < 0) throw new TypeError('reference_invalid_clock')
      // Callers provide JSON, including through the in-process host. Isolate it before any await.
      const query: unknown = structuredClone(input)
      const id = query && typeof query === 'object' && 'sourceId' in query && typeof query.sourceId === 'string'
        ? query.sourceId : null
      const source = id === null ? undefined : catalog.get(id)
      const answer = (reason: Reason, rows?: Row[], count?: number) => referenceAnswer(id, source, query, reason, rows, count)
      if (!id) return answer('query-invalid')
      if (!source) return answer('source-unknown')
      const fields = new Map(source.fields.map(field => [field.name, field]))
      if (!validQuery(query, source, fields)) return answer('query-invalid')
      if (!source.snapshot) return answer('source-unpinned')
      if (!source.licence.reviewedOn || !withinAge(now, source.licence.reviewedOn, limits.maxReviewAgeMs))
        return answer('licence-unreviewed')
      if (!withinAge(now, source.snapshot.retrievedAt, source.limits.maxAgeMs?.value ?? null))
        return answer('snapshot-expired')
      const snapshot = await verifiedSnapshot(bodies.get(source.snapshot.digest), source, limits.maxSnapshotBytes)
      if (!snapshot) return answer('snapshot-unverified')
      const key = fields.get(source.key)!
      const seen = new Set<Scalar>(), rows: Row[] = []
      const rowBound = source.limits.maxRows?.value, byteBound = source.limits.maxBytes?.value
      const cap = byteBound === undefined ? 0 : Math.min(byteBound, limits.maxAnswerBytes)
      let count = 0, bytes = 2, over = rowBound === undefined || byteBound === undefined
      for (const raw of snapshot) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return answer('snapshot-unverified')
        const entries = raw as Record<string, unknown>
        if (Object.keys(entries).some(name => !fields.has(name))
            || !source.fields.every(field => Object.hasOwn(entries, field.name)
              ? field.optional && entries[field.name] === null || validValue(entries[field.name], field.type)
              : field.omittable === true)) return answer('snapshot-unverified')
        const row = raw as Row, value = row[key.name]!
        const identity = key.type === 'decimal' ? normalizedDecimal(String(value)) : value
        if (seen.has(identity)) return answer('snapshot-unverified')
        seen.add(identity)
        if (!matches(row, query, key, fields)) continue
        count++
        if (!over) {
          bytes += encoder.encode(JSON.stringify(row)).length + (count > 1 ? 1 : 0)
          over = count > rowBound! || bytes > cap
          if (!over) rows.push(row)
        }
      }
      if (over) return answer('result-over-bound', [], count)
      rows.sort((a, b) => compare(a[key.name]!, b[key.name]!, key))
      const result = await answer(count ? 'matched' : 'not-in-snapshot', rows, count)
      return encoder.encode(JSON.stringify(result)).length <= cap ? result : answer('result-over-bound', [], count)
    },
  })
}
export type ReferenceReader = ReturnType<typeof openReferenceReader>
