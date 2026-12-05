import { createServer } from 'node:http'
import { MAX_WIRE_BYTES } from './server.mjs'

export const MAX_HTTP_BODY_BYTES = MAX_WIRE_BYTES
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', '[::1]', 'localhost'])
const SUPPORTED_HEADER_VERSIONS = new Set([
  '2026-07-28',
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
])

export const SECURITY_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
})

const normalizeHostToken = value => {
  const trimmed = String(value ?? '').trim().toLowerCase()
  return trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
}

export function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host ?? '').trim().toLowerCase())
}

function parseHostHeader(rawHost) {
  if (typeof rawHost !== 'string' || !rawHost.trim() || rawHost.includes('/') || rawHost.includes('@') || /\s/u.test(rawHost)) {
    return null
  }
  try {
    const parsed = new URL(`http://${rawHost.trim()}`)
    if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null
    return {
      hostname: normalizeHostToken(parsed.hostname),
      port: parsed.port ? Number(parsed.port) : null,
    }
  } catch {
    return null
  }
}

function allowedHostSet(boundHost) {
  const normalized = normalizeHostToken(boundHost)
  if (LOOPBACK_HOSTS.has(normalized) || LOOPBACK_HOSTS.has(`[${normalized}]`)) {
    return new Set(['127.0.0.1', '::1', 'localhost'])
  }
  return new Set([normalized])
}

function checkRebindingAndOrigin(req, allowedHosts, boundPort) {
  const hostInfo = parseHostHeader(req.headers.host)
  if (!hostInfo || !allowedHosts.has(hostInfo.hostname)) {
    return { ok: false, status: 403, code: 'host_rebinding_refused', message: 'Host header is not permitted' }
  }
  if (hostInfo.port !== null && boundPort !== null && hostInfo.port !== boundPort) {
    return { ok: false, status: 403, code: 'host_rebinding_refused', message: 'Host port does not match bound port' }
  }
  if (req.headers.cookie || req.headers.authorization) {
    return { ok: false, status: 403, code: 'ambient_credentials_refused', message: 'Ambient credentials and cookies are refused' }
  }
  const rawOrigin = req.headers.origin
  if (rawOrigin !== undefined) {
    if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) {
      return { ok: false, status: 403, code: 'origin_refused', message: 'Malformed Origin header' }
    }
    let parsedOrigin
    try {
      parsedOrigin = new URL(rawOrigin)
    } catch {
      return { ok: false, status: 403, code: 'origin_refused', message: 'Malformed Origin header' }
    }
    if (!['http:', 'https:'].includes(parsedOrigin.protocol)) {
      return { ok: false, status: 403, code: 'origin_refused', message: 'Origin protocol is not permitted' }
    }
    const originHost = normalizeHostToken(parsedOrigin.hostname)
    const originPort = parsedOrigin.port ? Number(parsedOrigin.port) : (parsedOrigin.protocol === 'https:' ? 443 : 80)
    if (!allowedHosts.has(originHost) || (boundPort !== null && originPort !== boundPort)) {
      return { ok: false, status: 403, code: 'origin_refused', message: 'Cross-origin MCP requests are refused' }
    }
    return { ok: true, approvedOrigin: parsedOrigin.origin }
  }
  return { ok: true, approvedOrigin: null }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = payload === null ? '' : JSON.stringify(payload)
  const headers = {
    ...SECURITY_HEADERS,
    ...(payload === null ? {} : { 'content-type': 'application/json; charset=utf-8', 'content-length': String(Buffer.byteLength(body)) }),
    ...extraHeaders,
  }
  res.writeHead(status, headers)
  res.end(body)
}

function readBoundedBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let done = false
    req.on('data', chunk => {
      if (done) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.byteLength
      if (total > maxBytes) {
        done = true
        req.resume()
        resolve({ ok: false, code: 'body_too_large' })
        return
      }
      chunks.push(buf)
    })
    req.once('end', () => {
      if (done) return
      done = true
      resolve({ ok: true, bytes: Buffer.concat(chunks, total) })
    })
    req.once('error', error => {
      if (done) return
      done = true
      reject(error)
    })
  })
}

export function createMsmeHttpHandler(mcpServer, { boundHost = '127.0.0.1', getBoundPort = () => null } = {}) {
  const allowedHosts = allowedHostSet(boundHost)

  return async function handleHttpRequest(req, res) {
    const boundPort = getBoundPort()
    const guard = checkRebindingAndOrigin(req, allowedHosts, boundPort)
    if (!guard.ok) {
      sendJson(res, guard.status, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: guard.message, data: { code: guard.code } },
      })
      return
    }
    const corsHeaders = guard.approvedOrigin
      ? { 'access-control-allow-origin': guard.approvedOrigin, vary: 'Origin' }
      : {}

    let url
    try {
      url = new URL(req.url ?? '/', `http://${req.headers.host || '127.0.0.1'}`)
    } catch {
      sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Malformed request URL' } }, corsHeaders)
      return
    }

    if (url.pathname === '/healthz') {
      if (url.search) {
        sendJson(res, 400, { ok: false, code: 'query_refused' }, corsHeaders)
        return
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { ok: false, code: 'method_not_allowed' }, { ...corsHeaders, allow: 'GET, HEAD' })
        return
      }
      const health = {
        status: 'ok',
        name: mcpServer.buildId.name,
        version: mcpServer.buildId.version,
        sourceRevision: mcpServer.buildId.sourceRevision ?? null,
        readerRevision: mcpServer.buildId.readerRevision ?? null,
        profile: mcpServer.profile,
        transport: 'streamable-http',
        endpoint: '/mcp',
        protocolVersions: ['2026-07-28', '2025-11-25'],
        toolCount: mcpServer.tools.length,
        resourceCount: mcpServer.resources.length,
        promptCount: mcpServer.prompts.length,
        syntheticDemo: mcpServer.syntheticDemo,
        maxBodyBytes: MAX_HTTP_BODY_BYTES,
        costUsd: 0,
      }
      if (req.method === 'HEAD') {
        const bytes = Buffer.byteLength(JSON.stringify(health))
        res.writeHead(200, { ...SECURITY_HEADERS, ...corsHeaders, 'content-type': 'application/json; charset=utf-8', 'content-length': String(bytes) })
        res.end()
        return
      }
      sendJson(res, 200, health, corsHeaders)
      return
    }

    if (url.pathname !== '/mcp') {
      sendJson(res, 404, { ok: false, code: 'not_found', endpoints: ['/mcp', '/healthz'] }, corsHeaders)
      return
    }

    if (url.search) {
      sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Query parameters are not permitted on /mcp' } }, corsHeaders)
      return
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...SECURITY_HEADERS,
        ...corsHeaders,
        allow: 'POST, OPTIONS',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'Content-Type, Accept, MCP-Protocol-Version',
      })
      res.end()
      return
    }

    if (req.method !== 'POST') {
      sendJson(
        res,
        405,
        { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Method not allowed; stateless Streamable HTTP accepts POST and OPTIONS' } },
        { ...corsHeaders, allow: 'POST, OPTIONS' },
      )
      return
    }

    if (req.headers['content-encoding']) {
      sendJson(res, 415, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Content-Encoding is not supported' } }, corsHeaders)
      return
    }

    const declaredVersion = req.headers['mcp-protocol-version']
    if (declaredVersion !== undefined && (typeof declaredVersion !== 'string' || !SUPPORTED_HEADER_VERSIONS.has(declaredVersion.trim()))) {
      sendJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32022, message: 'Unsupported MCP-Protocol-Version header', data: { supported: ['2026-07-28', '2025-11-25'] } },
      }, corsHeaders)
      return
    }

    const contentLengthHeader = req.headers['content-length']
    if (contentLengthHeader !== undefined) {
      const parsedLength = Number(contentLengthHeader)
      if (!Number.isSafeInteger(parsedLength) || parsedLength < 0) {
        sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Content-Length header' } }, corsHeaders)
        return
      }
      if (parsedLength > MAX_HTTP_BODY_BYTES) {
        sendJson(res, 413, { jsonrpc: '2.0', id: null, error: { code: -32600, message: `Request body exceeds ${MAX_HTTP_BODY_BYTES} bytes` } }, corsHeaders)
        return
      }
    }

    const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    if (contentType !== 'application/json') {
      sendJson(res, 415, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Content-Type must be application/json' } }, corsHeaders)
      return
    }

    const readOutcome = await readBoundedBody(req, MAX_HTTP_BODY_BYTES)
    if (!readOutcome.ok) {
      sendJson(res, 413, { jsonrpc: '2.0', id: null, error: { code: -32600, message: `Request body exceeds ${MAX_HTTP_BODY_BYTES} bytes` } }, corsHeaders)
      return
    }

    let parsedBody
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(readOutcome.bytes)
      parsedBody = JSON.parse(text)
    } catch {
      sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, corsHeaders)
      return
    }

    if (Array.isArray(parsedBody)) {
      if (parsedBody.length === 0 || parsedBody.length > 16) {
        sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batch must contain 1 to 16 messages' } }, corsHeaders)
        return
      }
      const responses = (await Promise.all(parsedBody.map(item => mcpServer.handleRequest(item, { stateless: true })))).filter(Boolean)
      if (responses.length === 0) {
        res.writeHead(202, { ...SECURITY_HEADERS, ...corsHeaders })
        res.end()
        return
      }
      const serialized = JSON.stringify(responses)
      if (Buffer.byteLength(serialized) > MAX_HTTP_BODY_BYTES) {
        sendJson(res, 503, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Response exceeds wire byte limit' } }, corsHeaders)
        return
      }
      sendJson(res, 200, responses, corsHeaders)
      return
    }

    const response = await mcpServer.handleRequest(parsedBody, { stateless: true })
    if (response === null) {
      res.writeHead(202, { ...SECURITY_HEADERS, ...corsHeaders })
      res.end()
      return
    }
    const serialized = JSON.stringify(response)
    if (Buffer.byteLength(serialized) > MAX_HTTP_BODY_BYTES) {
      sendJson(res, 503, { jsonrpc: '2.0', id: response.id ?? null, error: { code: -32001, message: 'Response exceeds wire byte limit' } }, corsHeaders)
      return
    }
    sendJson(res, 200, response, corsHeaders)
  }
}

export async function serveMsmeHttp(mcpServer, { host = '127.0.0.1', port = 3000, allowNonLoopback = false } = {}) {
  if (!allowNonLoopback && !isLoopbackHost(host)) {
    throw new TypeError('reference_http_loopback_required')
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new TypeError('reference_http_port_invalid')
  }
  let boundPort = port === 0 ? null : port
  const server = createServer(createMsmeHttpHandler(mcpServer, {
    boundHost: host,
    getBoundPort: () => boundPort,
  }))
  server.headersTimeout = 10_000
  server.requestTimeout = 15_000
  server.keepAliveTimeout = 5_000

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.removeListener('error', reject)
      const addr = server.address()
      boundPort = typeof addr === 'object' && addr ? addr.port : port
      resolve()
    })
  })

  const formattedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  return Object.freeze({
    server,
    host,
    port: boundPort,
    mcpUrl: `http://${formattedHost}:${boundPort}/mcp`,
    healthUrl: `http://${formattedHost}:${boundPort}/healthz`,
    close: () => new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve()))),
  })
}
