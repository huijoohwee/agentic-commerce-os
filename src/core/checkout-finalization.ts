import { canonicalJson } from '../shared/digest.ts'
import type { MarkupOutcome } from './checkout-markup.ts'
import type { StoredCheckout } from './checkout-state.ts'

export const MARKUP_RETRY_MAX_MS = 15 * 60 * 1_000

export type FinalizationOutcome = MarkupOutcome & Readonly<{
  evidenceDisposition: 'persisted' | 'response-only-deferred'
  observationStopDisposition: 'completed' | 'deferred'
  retryAt?: number | null
}>

type FinalizationActions = Readonly<{
  stopObservation: () => Promise<void>
  recordMarkup: () => Promise<MarkupOutcome>
  recordEvidence: (markup: MarkupOutcome) => void
}>

export async function finalizeSettledCheckout(
  providerResult: unknown,
  idempotent: boolean,
  actions: FinalizationActions,
): Promise<unknown> {
  let observationStopDisposition: FinalizationOutcome['observationStopDisposition'] = 'completed'
  try {
    await actions.stopObservation()
  } catch {
    observationStopDisposition = 'deferred'
  }

  let markup: MarkupOutcome
  try {
    markup = await actions.recordMarkup()
  } catch {
    markup = Object.freeze({ stage: 'deferred', failingStage: 'unexpected', attempts: 3 })
  }

  let evidenceDisposition: FinalizationOutcome['evidenceDisposition'] = 'persisted'
  try {
    actions.recordEvidence(markup)
  } catch {
    evidenceDisposition = 'response-only-deferred'
  }
  const finalization: FinalizationOutcome = Object.freeze({
    ...markup,
    evidenceDisposition,
    observationStopDisposition,
  })
  return settledResult(providerResult, idempotent, finalization)
}

export async function resumeStoredSettledFinalization(
  state: StoredCheckout,
  idempotent: boolean,
  callbacks: Readonly<{
    retryBaseMs: number
    armAndStopObservation: () => Promise<void>
    resolveSettlementIdAndMarkup: () => Promise<Readonly<{ settlementId: string | null; markup: MarkupOutcome }>>
    countDeferredEvents: () => number
    hasRecordedMarkupEvent: () => boolean
    persistFinalization: (
      eventType: 'markup_recorded' | 'markup_deferred' | null,
      evidence: Record<string, unknown>,
      nextState: 'completed' | 'pending',
      finalizationJson: string,
    ) => void
    updateAlarm: (retryAt: number | null) => Promise<void>
  }>,
): Promise<unknown> {
  const providerResult = JSON.parse(state.provider_result_json ?? 'null') as unknown
  if (state.markup_finalization_state === 'completed' && state.markup_finalization_json) {
    return settledResult(providerResult, idempotent, JSON.parse(state.markup_finalization_json) as unknown)
  }
  let observationStopDisposition: 'completed' | 'deferred' = 'completed'
  try {
    await callbacks.armAndStopObservation()
  } catch {
    observationStopDisposition = 'deferred'
  }
  let settlementId: string | null = null
  let markup: MarkupOutcome
  try {
    const resolved = await callbacks.resolveSettlementIdAndMarkup()
    settlementId = resolved.settlementId
    markup = resolved.markup
  } catch {
    markup = Object.freeze({ stage: 'deferred', failingStage: 'unexpected', attempts: 3 })
  }
  const retryAttempt = callbacks.countDeferredEvents() + 1
  const retryAt = markup.stage === 'deferred'
    ? Date.now() + Math.min(MARKUP_RETRY_MAX_MS, callbacks.retryBaseMs * (2 ** Math.min(retryAttempt - 1, 4)))
    : null
  const finalization = Object.freeze({
    ...markup,
    evidenceDisposition: 'persisted' as const,
    observationStopDisposition,
    retryAt,
  })
  try {
    const emitEvent = markup.stage === 'deferred'
      ? 'markup_deferred'
      : callbacks.hasRecordedMarkupEvent() ? null : 'markup_recorded'
    callbacks.persistFinalization(
      emitEvent,
      { settlementId, ...markup, retryAttempt, retryAt },
      markup.stage === 'recorded' ? 'completed' : 'pending',
      canonicalJson(finalization),
    )
  } catch {
    return settledResult(providerResult, idempotent, Object.freeze({
      ...markup,
      evidenceDisposition: 'response-only-deferred' as const,
      observationStopDisposition,
    }))
  }
  try {
    await callbacks.updateAlarm(retryAt)
  } catch { /* The already-armed recovery alarm remains the fallback. */ }
  return settledResult(providerResult, idempotent, finalization)
}

export function settledResult(result: unknown, idempotent: boolean, markup?: unknown): unknown {
  return Object.freeze({ ok: true, status: 'settled', idempotent, result, ...(markup ? { markup } : {}) })
}
