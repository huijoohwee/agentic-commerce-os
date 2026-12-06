import { isRecord } from './http.ts'

export const LATEST_MCP_PROTOCOL_VERSION = '2025-11-25'
export const SUPPORTED_MCP_PROTOCOL_VERSIONS: readonly string[] = Object.freeze([
  LATEST_MCP_PROTOCOL_VERSION,
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
  '2024-10-07',
])

export class McpRpcError extends Error {
  readonly code: number
  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

export async function dispatchStatelessMcpPost(input: Readonly<{
  request: Request
  body: unknown
  serverInfo: Readonly<{ name: string; version: string }>
  listTools: () => unknown | Promise<unknown>
  callTool: (params: Readonly<{
    name: string
    arguments: Record<string, unknown> | undefined
    meta: Record<string, unknown> | undefined
  }>) => unknown | Promise<unknown>
}>): Promise<Response> {
  const accept = input.request.headers.get('accept') ?? ''
  if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
    return jsonRpcHttpError(406, -32_000, 'Not Acceptable: Client must accept both application/json and text/event-stream')
  }
  const contentType = (input.request.headers.get('content-type') ?? '').split(';', 1)[0]?.trim().toLowerCase()
  if (contentType !== 'application/json') {
    return jsonRpcHttpError(415, -32_000, 'Unsupported Media Type: Content-Type must be application/json')
  }
  const isBatch = Array.isArray(input.body)
  const messages = isBatch ? input.body : [input.body]
  if (messages.length === 0 || messages.some(msg => !isRecord(msg) || msg.jsonrpc !== '2.0')) {
    return jsonRpcHttpError(400, -32_700, 'Parse error: Invalid JSON-RPC message')
  }
  const records = messages as Record<string, unknown>[]
  const hasInitialize = records.some(msg => msg.method === 'initialize')
  if (hasInitialize && records.length > 1) {
    return jsonRpcHttpError(400, -32_600, 'Invalid Request: Only one initialization request is allowed')
  }
  if (!hasInitialize) {
    const versionHeader = input.request.headers.get('mcp-protocol-version')
    if (versionHeader !== null && !SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(versionHeader)) {
      return jsonRpcHttpError(400, -32_000, `Bad Request: Unsupported protocol version: ${versionHeader}`)
    }
  }
  const hasRequests = records.some(msg => typeof msg.method === 'string' && msg.id !== undefined)
  if (!hasRequests) {
    return new Response(null, { status: 202 })
  }
  const responses: Record<string, unknown>[] = []
  for (const msg of records) {
    if (typeof msg.method !== 'string') {
      if (msg.id !== undefined) {
        responses.push({ jsonrpc: '2.0', id: validRpcId(msg.id), error: { code: -32_600, message: 'Invalid Request' } })
      }
      continue
    }
    if (msg.id === undefined) continue
    if (typeof msg.id !== 'string' && typeof msg.id !== 'number') {
      return jsonRpcHttpError(400, -32_600, 'Invalid Request')
    }
    responses.push(await handleSingleRpcRequest(msg.id, msg.method, msg.params, input))
  }
  return Response.json(isBatch ? responses : responses[0])
}

async function handleSingleRpcRequest(
  id: string | number,
  method: string,
  params: unknown,
  input: Parameters<typeof dispatchStatelessMcpPost>[0],
): Promise<Record<string, unknown>> {
  if (method === 'initialize') {
    const p = isRecord(params) ? params : {}
    const requested = typeof p.protocolVersion === 'string' ? p.protocolVersion : ''
    const protocolVersion = SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : LATEST_MCP_PROTOCOL_VERSION
    return {
      jsonrpc: '2.0',
      id,
      result: { protocolVersion, capabilities: { tools: {} }, serverInfo: input.serverInfo },
    }
  }
  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} }
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: await input.listTools() } }
  }
  if (method === 'tools/call') {
    if (!isRecord(params) || typeof params.name !== 'string') {
      return { jsonrpc: '2.0', id, error: { code: -32_602, message: 'Invalid params' } }
    }
    if (params.arguments !== undefined && !isRecord(params.arguments)) {
      return { jsonrpc: '2.0', id, error: { code: -32_602, message: 'Invalid tool arguments' } }
    }
    try {
      const result = await input.callTool({
        name: params.name,
        arguments: params.arguments,
        meta: isRecord(params._meta) ? params._meta : undefined,
      })
      return { jsonrpc: '2.0', id, result }
    } catch (error) {
      if (error instanceof McpRpcError) {
        return { jsonrpc: '2.0', id, error: { code: error.code, message: error.message } }
      }
      throw error
    }
  }
  return { jsonrpc: '2.0', id, error: { code: -32_601, message: 'Method not found' } }
}

function validRpcId(id: unknown): string | number | null {
  return typeof id === 'string' || typeof id === 'number' ? id : null
}

function jsonRpcHttpError(status: number, code: number, message: string): Response {
  return Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status })
}
