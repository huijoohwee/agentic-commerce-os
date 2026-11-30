import { canonicalJson, sha256Hex } from '../shared/digest.ts'
import type { Source } from './reference-source.ts'

export type Row = Record<string, number | string | null>
export type Reason = 'matched' | 'not-in-snapshot' | 'source-unknown' | 'source-unpinned' | 'snapshot-unverified'
  | 'snapshot-expired' | 'licence-unreviewed' | 'query-invalid' | 'result-over-bound'
export const referenceFind = 'reference.records.find'
export const referenceOperations = Object.freeze(['reference.sources.list', 'reference.source.describe', referenceFind] as const)

export async function referenceAnswer(sourceId: string | null, descriptor: Source | undefined, query: unknown,
    reason: Reason, rows: Row[] = [], matchedCount: number | null = null) {
  const snapshot = descriptor?.snapshot
  const answer = {
    schema: 'reference.answer/v1',
    state: reason === 'matched' || reason === 'not-in-snapshot' ? 'KNOWN' as const : 'UNKNOWN' as const,
    reason,
    label: 'published reference data; not verified by the host; not advice',
    source: { id: sourceId, revision: descriptor?.identity.revision ?? null,
      publisher: descriptor ? { ...descriptor.publisher } : null, licence: descriptor?.licence.id ?? null,
      attribution: descriptor?.licence.attribution ?? null,
      units: descriptor ? Object.fromEntries(descriptor.fields.map(field => [field.name, field.unit])) : null },
    asOf: snapshot?.asOf ?? null, retrievedAt: snapshot?.retrievedAt ?? null, snapshotDigest: snapshot?.digest ?? null,
    queryDigest: await sha256Hex(canonicalJson(query ?? null)), matchedCount, rows,
  }
  return { ...answer, answerDigest: await sha256Hex(canonicalJson(answer)) }
}

export type ReferenceAnswer = Awaited<ReturnType<typeof referenceAnswer>>
export async function referenceOverBound({ answerDigest: _digest, ...answer }: ReferenceAnswer): Promise<ReferenceAnswer> {
  const refusal = { ...answer, state: 'UNKNOWN' as const, reason: 'result-over-bound' as const, rows: [] }
  return { ...refusal, answerDigest: await sha256Hex(canonicalJson(refusal)) }
}

/** A host can attach this fact only to the session and staged operation that observed the read. */
export function referencePriorRead(answer: ReferenceAnswer, observedAtMs: number): Record<string, number> {
  if (!Number.isSafeInteger(observedAtMs) || observedAtMs < 0) throw new TypeError('reference_invalid_clock')
  return answer.state === 'KNOWN' ? { [referenceFind]: observedAtMs } : {}
}
