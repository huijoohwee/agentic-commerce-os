import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { smePackFailure, smeToolResult } from '../public/local-first/sme-business-pack-core.js'

import { invokeSmeServiceTool, SME_PACK_LIMITS, SME_PACK_TOOLS } from '../src/local-first/sme-reference-tools.ts'

// Offline provisioning is explicit and finishes before stdio starts accepting requests.
async function loadLocalPacks(paths) {
  if (!paths.length) return undefined
  const { open } = await import('node:fs/promises')
  const { openReferenceReader } = await import('../src/domain/reference-reader.ts')
  const descriptors = [], bodies = new Map()
  for (const path of paths) {
    const file = await open(path, 'r')
    try {
      if (!(await file.stat()).isFile()) throw new TypeError('reference_pack_invalid_file')
      const buffer = Buffer.alloc(SME_PACK_LIMITS.responseBytes + 1)
      let length = 0
      while (length < buffer.length) {
        const { bytesRead } = await file.read(buffer, length, buffer.length - length)
        if (!bytesRead) break
        length += bytesRead
      }
      if (length === buffer.length) throw new TypeError('reference_pack_over_bound')
      const { descriptor, snapshotText } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)))
      descriptors.push(JSON.stringify(descriptor))
      if (descriptor.snapshot && typeof snapshotText === 'string') bodies.set(descriptor.snapshot.digest, snapshotText)
    } finally { await file.close() }
  }
  const maxReviewAgeMs = Number(process.env.REFERENCE_REVIEW_AGE_MS)
  if (!process.env.REFERENCE_REVIEW_AGE_MS?.trim() || !Number.isSafeInteger(maxReviewAgeMs) || maxReviewAgeMs < 0)
    throw new TypeError('reference_review_age_required')
  return { reader: openReferenceReader(descriptors, bodies, { maxDescriptorBytes: SME_PACK_LIMITS.requestBytes,
    maxSnapshotBytes: SME_PACK_LIMITS.responseBytes, maxAnswerBytes: SME_PACK_LIMITS.responseBytes, maxReviewAgeMs }) }
}
const host = await loadLocalPacks(process.argv.slice(2))

const server = new Server({ name: 'sme-business-pack', version: '0.9.2' }, { capabilities: { tools: {} } })
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: SME_PACK_TOOLS,
}))
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    const value = await invokeSmeServiceTool(params.name, params.arguments ?? {}, host)
    return smeToolResult(value)
  } catch (error) {
    const failure = smePackFailure(error)
    return { isError: true, structuredContent: failure, content: [{ type: 'text', text: failure.reasons ? JSON.stringify(failure) : failure.code }] }
  }
})

await server.connect(new StdioServerTransport())
