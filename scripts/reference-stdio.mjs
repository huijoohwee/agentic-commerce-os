import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { smePackFailure, smeToolResult } from '../public/local-first/sme-business-pack-core.js'
import { invokeSmeServiceTool, openReferenceDemonstration, openReferencePackHost, SME_PACK_LIMITS } from '../src/local-first/sme-reference-tools.ts'

export async function loadLocalReferenceHost(paths, demo = false) {
  if (demo && paths.length) throw new TypeError('reference_demonstration_cannot_load_packs')
  if (demo) {
    const { default: pack } = await import('../packages/agentic-msme-mcp/demo.json', { with: { type: 'json' } })
    return openReferenceDemonstration(pack)
  }
  if (!paths.length) return undefined
  const maxReviewAgeMs = Number(process.env.REFERENCE_REVIEW_AGE_MS)
  if (!process.env.REFERENCE_REVIEW_AGE_MS?.trim() || !Number.isSafeInteger(maxReviewAgeMs) || maxReviewAgeMs < 0)
    throw new TypeError('reference_review_age_required')
  const { open } = await import('node:fs/promises')
  const packs = []
  for (const path of paths) {
    const file = await open(path, 'r')
    try {
      if (!(await file.stat()).isFile()) throw new TypeError('reference_pack_invalid_file')
      const bytes = Buffer.alloc(SME_PACK_LIMITS.responseBytes + 1)
      let length = 0
      while (length < bytes.length) {
        const { bytesRead } = await file.read(bytes, length, bytes.length - length)
        if (!bytesRead) break
        length += bytesRead
      }
      if (length === bytes.length) throw new TypeError('reference_pack_over_bound')
      packs.push(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length))))
    } finally { await file.close() }
  }
  return openReferencePackHost(packs, maxReviewAgeMs)
}

export async function serveSmeTools({ name, version, tools, host }) {
  const allowed = new Set(tools.map(tool => tool.name))
  const server = new Server({ name, version }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      if (!allowed.has(params.name)) throw new TypeError('sme_pack_tool_not_found')
      return smeToolResult(await invokeSmeServiceTool(params.name, params.arguments ?? {}, host))
    } catch (error) {
      const failure = smePackFailure(error)
      return { isError: true, structuredContent: failure,
        content: [{ type: 'text', text: failure.reasons ? JSON.stringify(failure) : failure.code }] }
    }
  })
  await server.connect(new StdioServerTransport())
}
