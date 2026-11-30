import type { OperationClass } from '../invocation/capability-map.ts'
import type { Phase, PlaybookPack, Rule } from './playbook-pack.ts'

export type State = 'PASS' | 'FAIL' | 'UNKNOWN'
export type Outcome = 'HALT' | 'FAIL' | 'REVIEW' | 'PASS'
export type RuleState = Readonly<{ id: string; state: State; reason: string }>
export type Context = Readonly<{
  operation: string; operationClass: OperationClass; operationDigest: string
  sessionDigest: string; phase: Phase; nowMs: number; principal: 'agent' | 'host' | null
}>
// The host projects these facts for one operation, target and session. Unknown values stay absent.
export type Facts = Readonly<{
  sessionDigest: string; operationDigest: string; observedAtMs: number; validUntilMs: number
  identifiers?: Readonly<Record<string, readonly string[]>>
  sessionIdentifiers?: readonly string[]
  readIdentifiers?: Readonly<Record<string, readonly string[]>>
  priorReadAtMs?: Readonly<Record<string, number>>
  numbers?: Readonly<Record<string, number>>
  changedFields?: readonly string[]
  sourceJoins?: Readonly<Record<string, Readonly<{sellerRevision: string; joinedRevisions: readonly string[]; complete: boolean}>>>
  openPreparations?: Readonly<Record<string, number>>
  reviewedBaseDigest?: string | null; liveBaseDigest?: string | null
  approval?: Readonly<{ operationDigest: string; role: string; atMs: number }>
  haltFacts?: Readonly<Record<string, boolean>>
}>
export const digestValue = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const strings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(v => typeof v === 'string' && v.length > 0)
const verdict = (value: boolean): State => value ? 'PASS' : 'FAIL'
function get<T>(map: Readonly<Record<string,T>> | undefined, key: string): T | undefined {
  return map && Object.hasOwn(map,key) ? map[key] : undefined
}
function approval(f: Facts, c: Context, role: unknown, expiryMs: unknown): State {
  const mark = f.approval
  if (typeof role !== 'string' || !time(expiryMs) || !mark || !digestValue(mark.operationDigest)
    || !time(mark.atMs) || mark.atMs > f.observedAtMs || typeof mark.role !== 'string' || !mark.role) return 'UNKNOWN'
  return verdict(mark.role === role && mark.operationDigest === c.operationDigest && c.nowMs - mark.atMs <= expiryMs)
}

function evaluateRule(rule: Rule, f: Facts, c: Context): State {
  const p = rule.parameters
  if (Object.values(p).some(param => param === null)) return 'UNKNOWN'
  switch (rule.kind) {
    case 'provenance': {
      const known = new Set<string>()
      if (!strings(f.sessionIdentifiers)) return 'UNKNOWN'
      for (const id of f.sessionIdentifiers) known.add(id)
      for (const name of p.reads!.value as readonly string[]) {
        const seen = get(f.readIdentifiers, name)
        if (!strings(seen)) return 'UNKNOWN'
        for (const id of seen) known.add(id)
      }
      let seenAll = true
      for (const key of p.fields!.value as readonly string[]) {
        const named = get(f.identifiers, key)
        if (!strings(named) || !named.length) return 'UNKNOWN'
        if (!named.every(id => known.has(id))) seenAll = false
      }
      return verdict(seenAll)
    }
    case 'prior-read': {
      const at = get(f.priorReadAtMs, p.read!.value as string)
      return !time(at) || at > f.observedAtMs ? 'UNKNOWN' : verdict(c.nowMs - at <= (p.maxAgeMs!.value as number))
    }
    case 'bound': {
      const n = get(f.numbers, p.field!.value as string)
      return number(n) ? verdict(n >= (p.minimum!.value as number) && n <= (p.maximum!.value as number)) : 'UNKNOWN'
    }
    case 'protected-field':
      return strings(f.changedFields) ? verdict(!f.changedFields.some(key => (p.fields!.value as readonly string[]).includes(key))) : 'UNKNOWN'
    case 'source-join': {
      const join = get(f.sourceJoins, p.record!.value as string)
      if (!join || typeof join.sellerRevision !== 'string' || !join.sellerRevision
        || !strings(join.joinedRevisions) || typeof join.complete !== 'boolean') return 'UNKNOWN'
      return verdict(join.complete && join.joinedRevisions.every(revision => revision === join.sellerRevision))
    }
    case 'single-flight': {
      const open = get(f.openPreparations, p.scope!.value as string)
      return time(open) ? verdict(open === 0) : 'UNKNOWN'
    }
    case 'base-match': {
      const a = f.reviewedBaseDigest, b = f.liveBaseDigest
      return digestValue(a) && digestValue(b) ? verdict(a === b) : 'UNKNOWN'
    }
    case 'approval': return approval(f,c,p.role!.value,p.expiryMs!.value)
  }
}

export type Decision = Readonly<{ rules: readonly RuleState[]; reasons: readonly string[]; outcome: Outcome }>

export function evaluatePlaybook(pack: PlaybookPack | null, context: Context, facts: Facts | null): Decision {
  const c = context
  if (!digestValue(c.operationDigest) || !digestValue(c.sessionDigest) || !time(c.nowMs)) throw new TypeError('playbook_invalid_context')
  const current = facts && facts.sessionDigest === c.sessionDigest && facts.operationDigest === c.operationDigest
    && time(facts.observedAtMs) && time(facts.validUntilMs) && facts.observedAtMs <= c.nowMs && c.nowMs <= facts.validUntilMs ? facts : null
  const rules: RuleState[] = []
  const reasons: string[] = []
  let halted = false, failed = false, review = false
  const consequential = c.operationClass === 'apply' || c.operationClass === 'hand-off' || c.operationClass === 'stage'
  if (!pack) { reasons.push('pack_unavailable'); review = consequential }
  for (const halt of pack?.halts ?? []) {
    if (consequential && get(current?.haltFacts, halt) !== false) { halted = true; reasons.push('halt:' + halt) }
  }
  for (const rule of pack?.rules ?? []) {
    if (!rule.operations.includes(c.operation) || (rule.phase !== 'both' && rule.phase !== c.phase)) continue
    const state = current ? evaluateRule(rule,current,c) : 'UNKNOWN'
    const reason = state === 'PASS' ? 'satisfied' : state === 'FAIL' ? 'condition_failed'
      : !current ? 'facts_missing_or_stale' : 'parameter_or_fact_unknown'
    rules.push(Object.freeze({ id: rule.id, state, reason }))
    failed ||= state === 'FAIL'
    review ||= state === 'UNKNOWN'
  }
  if (c.operationClass === 'apply') {
    if (c.principal !== 'host') {
      failed ||= c.principal === 'agent'; review = true; reasons.push('host_required')
    }
    const required = pack?.approvals.find(row => row.operation === c.operation)
    const state = current && required ? approval(current,c,required.role?.value,required.expiryMs?.value) : 'UNKNOWN'
    if (state !== 'PASS') { failed ||= state === 'FAIL'; review = true; reasons.push('approval_' + state.toLowerCase()) }
  }
  return Object.freeze({ rules: Object.freeze(rules), reasons: Object.freeze(reasons),
    outcome: halted ? 'HALT' : failed ? 'FAIL' : review ? 'REVIEW' : 'PASS' })
}

