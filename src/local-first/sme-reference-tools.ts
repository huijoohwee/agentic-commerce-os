import { referenceOperations, referenceOverBound } from '../domain/reference-answer.ts'
import type { ReferenceReader } from '../domain/reference-reader.ts'
// @ts-expect-error Browser-safe pack core also serves the local UI.
import { invokeSmePackTool, smeToolResult, TOOL_SCHEMAS } from '../../public/local-first/sme-business-pack-core.js'

export const SME_PACK_LIMITS = Object.freeze({ requestBytes: 32768, responseBytes: 65536, deadlineMs: 2000 })
export type ReferenceHost = { reader: ReferenceReader; now?: () => number }
const descriptions: Record<string, string> = {
  'pack.list': 'List the versioned neutral planning contract available to this runtime. No inference or external data call.',
  'pack.protocol': 'Read the canonical planning fields, pitch artifact, deterministic model outputs and evidence guidance.',
  'business.plan.build': 'Build a bounded pitch deck outline, business-plan draft and deterministic monthly model from supplied inputs.',
  'business.plan.compare': 'Compare two or three plan sets in entry order and one declared currency; no conversion, ranking or winner.',
}
const object = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: 'object' as const, properties, required, additionalProperties: false })
const string = { type: 'string' }, scalar = { type: ['string', 'integer'] }
const condition = object({ field: string, op: { enum: ['equals', 'at-least', 'at-most'] }, value: scalar }, ['field', 'op', 'value'])
const [list, describe, find] = referenceOperations
const annotations = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false })
const reads = [
  { name: list, description: 'List admitted reference sources and their dates.', inputSchema: object({}) },
  { name: describe, description: 'Describe the fields, units, licence, limits and pin of one source.',
    inputSchema: object({ sourceId: string }, ['sourceId']) },
  { name: find, description: 'Read dated rows from one pinned source. Cite its publisher, licence and as-of date. Decimals use strings.',
    inputSchema: object({ sourceId: string, key: scalar, conditions: { type: 'array', items: condition } }, ['sourceId']) },
].map(tool => ({ ...tool, annotations }))

export const SME_PACK_TOOLS = Object.freeze([
  ...TOOL_SCHEMAS.map((tool: { name: string }) => ({ ...tool, description: descriptions[tool.name] })),
  ...reads,
].map(tool => Object.freeze({ ...tool,
  title: tool.name.replaceAll('.', ' ').replace(/\b\w/g, (letter: string) => letter.toUpperCase()) })))

export async function invokeSmeServiceTool(name: string, args: Record<string, unknown>, host?: ReferenceHost) {
  if (!referenceOperations.some(read => read === name)) return invokeSmePackTool(name, args)
  if (name === list && Object.keys(args).length || name === describe
      && (Object.keys(args).length !== 1 || typeof args.sourceId !== 'string'))
    throw new TypeError('sme_pack_arguments_invalid')
  const reader = host?.reader ?? (await import('../domain/reference-reader.ts')).openReferenceReader([], new Map(), {
    maxDescriptorBytes: SME_PACK_LIMITS.requestBytes, maxSnapshotBytes: SME_PACK_LIMITS.responseBytes,
    maxAnswerBytes: SME_PACK_LIMITS.responseBytes, maxReviewAgeMs: null,
  })
  if (name === list) return { sources: reader.list() }
  if (name === describe) {
    const source = reader.describe(args.sourceId as string)
    return source ? { source } : { source: null, reason: 'source-unknown' }
  }
  const answer = await reader.find(args, host?.now?.() ?? Date.now())
  if (answer.state === 'KNOWN') {
    // Keep the same answer on every adapter, including the MCP transport wrapper.
    try { smeToolResult(answer) } catch (error) {
      if (!(error instanceof Error) || error.message !== 'sme_pack_response_too_large') throw error
      return referenceOverBound(answer)
    }
  }
  return answer
}
