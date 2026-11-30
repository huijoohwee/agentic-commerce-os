export type Bound = Readonly<{ value: number; source: string }> | null
type FieldType = 'text' | 'code' | 'integer' | 'decimal' | 'date'
export type Field = Readonly<{ name: string; type: FieldType; unit: string | null; personal: false; optional?: true; omittable?: true }>
export type Source = Readonly<{
  schema: 'reference.source/v1'
  identity: { id: string; revision: string; jurisdiction: string; domain: string }
  publisher: { name: string; role: string }
  licence: { id: string; attribution: string; reviewerRole: string | null; reviewedOn: string | null }
  access: { requiresKey: false; requiresAccount: false; requiresFee: false }
  fields: readonly Field[]
  key: string
  limits: { maxAgeMs: Bound; maxRows: Bound; maxBytes: Bound; maxConditions: Bound }
  snapshot: { digest: string; byteLength: number; asOf: string; retrievedAt: string } | null
}>
type ObjectValue = Record<string, unknown>
export function exact(value: unknown, keys: readonly string[]): value is ObjectValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const id = (value: unknown): value is string => text(value) && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(value)
  && !Object.hasOwn(Object.prototype, value) && value !== 'prototype'
const natural = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
export function dateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/u.test(value)) return false
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
}
function timestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(value)) return false
  const ms = Date.parse(value)
  const canonical = value.includes('.') ? value : value.slice(0, -1) + '.000Z'
  return Number.isFinite(ms) && new Date(ms).toISOString() === canonical
}
function bound(value: unknown): value is Bound {
  return value === null || exact(value, ['value', 'source']) && natural(value.value) && text(value.source)
}
function fail(section: string): never { throw new TypeError('reference_source_invalid_' + section) }
const fieldTypes = ['text', 'code', 'integer', 'decimal', 'date']
function field(value: unknown): value is Field {
  const keys = ['name', 'type', 'unit', 'personal']
  return (exact(value, keys) || exact(value, [...keys, 'optional']) && value.optional === true
    || exact(value, [...keys, 'optional', 'omittable']) && value.optional === true && value.omittable === true) && id(value.name)
    && typeof value.type === 'string' && fieldTypes.includes(value.type)
    && (value.unit === null || text(value.unit)) && value.personal === false
}
export function sourceId(source: Source): string { return source.identity.jurisdiction + '/' + source.identity.id }

/** JSON is the admission boundary. The returned document owns its validated bytes. */
export function loadReferenceSource(json: string, maxDescriptorBytes: number): Source {
  if (!natural(maxDescriptorBytes) || typeof json !== 'string' || json.length > maxDescriptorBytes
      || new TextEncoder().encode(json).length > maxDescriptorBytes) fail('size')
  let doc: unknown
  try { doc = JSON.parse(json) } catch { fail('json') }
  if (!exact(doc, ['schema', 'identity', 'publisher', 'licence', 'access', 'fields', 'key', 'limits', 'snapshot'])
      || doc.schema !== 'reference.source/v1') fail('schema')
  if (!exact(doc.identity, ['id', 'revision', 'jurisdiction', 'domain']) || !Object.values(doc.identity).every(id)) fail('identity')
  if (!exact(doc.publisher, ['name', 'role']) || !Object.values(doc.publisher).every(text)) fail('publisher')
  if (!exact(doc.licence, ['id', 'attribution', 'reviewerRole', 'reviewedOn']) || !text(doc.licence.id)
      || !text(doc.licence.attribution) || !(doc.licence.reviewedOn === null && doc.licence.reviewerRole === null
        || dateOnly(doc.licence.reviewedOn) && text(doc.licence.reviewerRole))) fail('licence')
  if (!exact(doc.access, ['requiresKey', 'requiresAccount', 'requiresFee'])
      || !Object.values(doc.access).every(flag => flag === false)) fail('access')
  if (!Array.isArray(doc.fields) || !doc.fields.length || !doc.fields.every(field)) fail('fields')
  const names = new Set(doc.fields.map(item => item.name))
  if (names.size !== doc.fields.length || !id(doc.key) || !names.has(doc.key)
      || doc.fields.some(field => field.name === doc.key && field.optional)) fail('key')
  if (!exact(doc.limits, ['maxAgeMs', 'maxRows', 'maxBytes', 'maxConditions'])
      || !Object.values(doc.limits).every(bound)) fail('limits')
  const pin = doc.snapshot
  if (pin !== null && !(exact(pin, ['digest', 'byteLength', 'asOf', 'retrievedAt'])
      && typeof pin.digest === 'string' && /^[0-9a-f]{64}$/u.test(pin.digest) && natural(pin.byteLength)
      && dateOnly(pin.asOf) && timestamp(pin.retrievedAt) && pin.asOf <= pin.retrievedAt.slice(0, 10))) fail('snapshot')
  return doc as Source
}

export function validValue(value: unknown, type: FieldType): value is string | number {
  switch (type) {
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value)
    case 'decimal': return typeof value === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(value)
    case 'code': return text(value)
    case 'date': return dateOnly(value)
    case 'text': return typeof value === 'string'
  }
}
