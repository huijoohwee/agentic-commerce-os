import { canonicalJson, sha256Hex } from '../shared/digest.ts'
import type { OperationClass } from '../invocation/capability-map.ts'
import { evaluatePlaybook, type Context, type Decision, type Facts } from './playbook-evaluator.ts'
import type { Phase, PlaybookPack } from './playbook-pack.ts'

export type DecisionRecord = Readonly<{
  schema: 'commerce.playbook-decision/v1'; operation: string; operationClass: OperationClass
  operationDigest: string; packId: string | null; packRevision: string | null
  phase: Phase; sessionDigest: string; evaluatedAtMs: number; decision: Decision
  native: 'PASS' | 'FAIL' | null; disagreement: 'native_guard_disagreement' | null; digest: string
}>

export function createDecisionJournal(maxRecords: number) {
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1) throw new TypeError('playbook_invalid_journal_capacity')
  const records: DecisionRecord[] = []
  return Object.freeze({
    append(record: DecisionRecord) {
      if (records.length >= maxRecords) throw new Error('playbook_journal_full')
      records.push(record)
    },
    records: (): readonly DecisionRecord[] => Object.freeze([...records]),
  })
}

export type Host = Readonly<{
  operations: ReadonlyMap<string, OperationClass>; pack: () => PlaybookPack | null
  sessionDigest: () => string; principal: () => Context['principal']; nowMs: () => number
  facts: (context: Context, payload: unknown) => Facts | null
  append: (record: DecisionRecord) => void | Promise<void>
}>

type Observation = Readonly<{ operation: string; phase: Phase; payload: unknown; native: DecisionRecord['native'] }>

// Reject values that JSON would silently drop or coerce before binding a decision to them.
function assertJson(value: unknown, parents = new Set<object>()): void {
  if (value === null || typeof value === 'boolean' || typeof value === 'string'
    || (typeof value === 'number' && Number.isFinite(value))) return
  if (typeof value !== 'object' || parents.has(value)) throw new TypeError('playbook_invalid_payload')
  const array = Array.isArray(value)
  const proto = Object.getPrototypeOf(value)
  if ((!array && proto !== Object.prototype && proto !== null) || Object.getOwnPropertySymbols(value).length)
    throw new TypeError('playbook_invalid_payload')
  parents.add(value)
  const keys = Object.keys(value)
  if (Object.getOwnPropertyNames(value).length !== keys.length + Number(array)) throw new TypeError('playbook_invalid_payload')
  if (array && (keys.length !== value.length || keys.some((key, i) => key !== String(i)))) throw new TypeError('playbook_invalid_payload')
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value,key)!
    if (!Object.hasOwn(property,'value')) throw new TypeError('playbook_invalid_payload')
    assertJson(property.value,parents)
  }
  parents.delete(value)
}

async function prepareDecision(host: Host, { operation, phase, payload }: Omit<Observation, 'native'>) {
  const operationClass = host.operations.get(operation)
  if (!operationClass) throw new TypeError('playbook_unknown_operation')
  const pack = host.pack()
  const sessionDigest = host.sessionDigest(), principal = host.principal(), nowMs = host.nowMs()
  // Snapshot the same JSON data for hashing and for the host's fact projection.
  assertJson(payload)
  const encoded = canonicalJson({ operation, payload })
  const snapshot = JSON.parse(encoded)
  if (!Object.hasOwn(snapshot, 'payload')) throw new TypeError('playbook_invalid_payload')
  const operationDigest = await sha256Hex(encoded)
  const context = Object.freeze({ operation, operationClass, operationDigest, sessionDigest, phase, principal, nowMs })
  const decision = evaluatePlaybook(pack, context, host.facts(context, snapshot.payload))
  return async (native: DecisionRecord['native']): Promise<DecisionRecord> => {
    const disagrees = (native === 'FAIL' && decision.outcome === 'PASS')
      || (native === 'PASS' && (decision.outcome === 'FAIL' || decision.outcome === 'HALT'))
    const data = Object.freeze({ schema: 'commerce.playbook-decision/v1' as const,
      operation, operationClass, operationDigest, packId: pack?.identity.id ?? null,
      packRevision: pack?.identity.revision ?? null, phase, sessionDigest, evaluatedAtMs: nowMs, decision,
      native, disagreement: disagrees ? 'native_guard_disagreement' as const : null })
    const record = Object.freeze({ ...data, digest: await sha256Hex(canonicalJson(data)) })
    await host.append(record)
    return record
  }
}

export async function recordDecision(host: Host, observation: Observation): Promise<DecisionRecord> {
  const finish = await prepareDecision(host, observation)
  return finish(observation.native)
}

export function createRecordOnlyObserver(host: Host, onError: (error: unknown) => void) {
  return Object.freeze({
    begin: (observation: Omit<Observation, 'native'>) => prepareDecision(host, observation),
    onError,
  })
}
export type RecordOnlyObserver = ReturnType<typeof createRecordOnlyObserver>

export async function observeNative<T>(observer: RecordOnlyObserver, operation: string, phase: Phase,
  payload: unknown, action: () => Promise<T>): Promise<T> {
  const report = (error: unknown) => {
    try { observer.onError(error) } catch { console.error('playbook_observer_report_failed') }
  }
  // Start the native call in its original order, including while an observer is hashing.
  let pending: Promise<Awaited<ReturnType<typeof prepareDecision>> | void> | undefined
  try { pending = observer.begin({ operation, phase, payload }).catch(report) } catch (error) { report(error) }
  const append = async (native: 'PASS' | 'FAIL') => {
    try { const finish = await pending; if (finish) await finish(native) } catch (error) { report(error) }
  }
  let result: T
  try { result = await action() } catch (error) { await append('FAIL'); throw error }
  const denied = result !== null && typeof result === 'object' && 'ok' in result && result.ok === false
  await append(denied ? 'FAIL' : 'PASS')
  return result
}
