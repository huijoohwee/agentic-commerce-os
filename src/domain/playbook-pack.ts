import type { OperationClass } from '../invocation/capability-map.ts'

const ruleParameters = Object.freeze({
  provenance: { fields: 'list', reads: 'list' },
  'prior-read': { read: 'id', maxAgeMs: 'duration' },
  bound: { field: 'id', minimum: 'number', maximum: 'number' },
  'protected-field': { fields: 'list' },
  'source-join': { record: 'id' },
  'single-flight': { scope: 'id' },
  'base-match': {},
  approval: { role: 'id', expiryMs: 'duration' },
} as const)
export type RuleKind = keyof typeof ruleParameters
export type Phase = 'stage' | 'apply'
type Parameter = Readonly<{ value: string | number | readonly string[]; source: string }> | null
export type Rule = Readonly<{
  id: string; kind: RuleKind; operations: readonly string[]; phase: Phase | 'both'
  parameters: Readonly<Record<string, Parameter>>
}>
type Side = Readonly<{ enabled: boolean; capabilities: Readonly<Record<string, boolean>> }>
type Play = Readonly<{ id: string; side: 'buyer' | 'seller'; operations: readonly string[] }>
export type Approval = Readonly<{ operation: string; role: Parameter; expiryMs: Parameter }>
export type PlaybookPack = Readonly<{
  schema: 'commerce.playbook/v1'
  identity: Readonly<{ id: string; revision: string; asOf: string; authorRole: string }>
  sides: Readonly<{ buyer: Side; seller: Side }>
  plays: readonly Play[]; rules: readonly Rule[]; approvals: readonly Approval[]; halts: readonly string[]
  retention: null | Readonly<{ maxAgeMs: Parameter; categories: Parameter }>
}>

type Row = Record<string, unknown>
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v)
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/u.test(v)
  && !Object.hasOwn(Object.prototype, v) && v !== 'prototype'
function exact(value: unknown, keys: readonly string[]): value is Row {
  return object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}
function ids(value: unknown, allowEmpty = false): value is string[] {
  return Array.isArray(value) && (allowEmpty || value.length > 0) && value.every(id) && new Set(value).size === value.length
}
function parameter(value: unknown, type: string): value is Parameter {
  if (value === null) return true
  if (!exact(value, ['value', 'source']) || typeof value.source !== 'string' || !value.source.trim()) return false
  if (type === 'id') return id(value.value)
  if (type === 'list') return ids(value.value)
  return typeof value.value === 'number' && Number.isFinite(value.value)
    && (type !== 'duration' || (value.value >= 0 && Number.isSafeInteger(value.value)))
}
function side(value: unknown): value is Side {
  return exact(value, ['enabled', 'capabilities']) && typeof value.enabled === 'boolean' && object(value.capabilities)
    && Object.entries(value.capabilities).every(([k, v]) => id(k) && typeof v === 'boolean')
}
function validRule(row: unknown, operations: ReadonlyMap<string, OperationClass>): row is Rule {
  if (!exact(row, ['id','kind','phase','operations','parameters']) || !id(row.id)
      || typeof row.kind !== 'string' || !Object.hasOwn(ruleParameters, row.kind)
      || !ids(row.operations) || !row.operations.every(op => operations.has(op))
      || (row.phase !== 'stage' && row.phase !== 'apply' && row.phase !== 'both')) return false
  const spec = ruleParameters[row.kind as RuleKind]
  const params = row.parameters
  if (!exact(params, Object.keys(spec)) || !Object.entries(spec).every(([key, type]) => parameter(params[key], type))) return false
  if (row.kind === 'bound' && params.minimum !== null && params.maximum !== null) {
    return (params.minimum as {value:number}).value <= (params.maximum as {value:number}).value
  }
  return true
}
function freezeTree(value: unknown): void {
  if (value === null || typeof value !== 'object') return
  for (const child of Object.values(value)) freezeTree(child)
  Object.freeze(value)
}
function requireField(ok: unknown, field: string): asserts ok {
  if (!ok) throw new TypeError('playbook_invalid_' + field)
}

/** Only an explicit document and host-supplied limits can activate a pack for evaluation. */
export function loadPlaybook(text: string, operations: ReadonlyMap<string, OperationClass>,
  limits: Readonly<{maxBytes: number; maxRules: number}>): PlaybookPack {
  requireField(Number.isSafeInteger(limits.maxBytes) && limits.maxBytes > 0
    && Number.isSafeInteger(limits.maxRules) && limits.maxRules >= 0, 'limits')
  requireField(typeof text === 'string' && text.length <= limits.maxBytes
    && new TextEncoder().encode(text).length <= limits.maxBytes, 'size')
  let doc: unknown
  try { doc = JSON.parse(text) } catch { throw new TypeError('playbook_invalid_json') }
  requireField(exact(doc, ['schema','identity','sides','plays','rules','approvals','halts','retention'])
    && doc.schema === 'commerce.playbook/v1', 'schema')
  const identity = doc.identity
  requireField(exact(identity, ['id','revision','asOf','authorRole']) && id(identity.id) && id(identity.revision)
    && id(identity.authorRole) && typeof identity.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(identity.asOf)
    && Number.isFinite(Date.parse(identity.asOf)) && new Date(identity.asOf).toISOString().slice(0,10) === identity.asOf, 'identity')
  requireField(exact(doc.sides, ['buyer','seller']) && side(doc.sides.buyer) && side(doc.sides.seller), 'sides')
  requireField(Array.isArray(doc.rules) && doc.rules.length <= limits.maxRules
    && doc.rules.every(row => validRule(row, operations)) && ids(doc.rules.map(r => r.id), true), 'rules')
  requireField(Array.isArray(doc.plays) && doc.plays.every(play => exact(play, ['id','side','operations']) && id(play.id)
    && (play.side === 'buyer' || play.side === 'seller') && Array.isArray(play.operations) && play.operations.length > 0
    && play.operations.every(op => typeof op === 'string' && operations.has(op) && operations.get(op) !== 'apply')
    && ['stage','hand-off'].includes(operations.get(play.operations.at(-1)) ?? ''))
    && ids(doc.plays.map(p => p.id), true), 'plays')
  requireField(Array.isArray(doc.approvals) && doc.approvals.every(a => exact(a, ['operation','role','expiryMs'])
    && id(a.operation) && operations.has(a.operation) && parameter(a.role, 'id') && parameter(a.expiryMs, 'duration'))
    && ids(doc.approvals.map(a => a.operation), true), 'approvals')
  requireField(ids(doc.halts, true), 'halts')
  requireField(doc.retention === null || (exact(doc.retention, ['maxAgeMs','categories'])
    && parameter(doc.retention.maxAgeMs,'duration') && parameter(doc.retention.categories,'list')), 'retention')
  freezeTree(doc)
  return doc as PlaybookPack
}

