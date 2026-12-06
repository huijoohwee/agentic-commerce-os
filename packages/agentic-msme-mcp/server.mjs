import { once } from 'node:events'
import { open } from 'node:fs/promises'
import demoPack from './demo.json' with { type: 'json' }
import {
  FINANCE_FORMULA_SPEC,
  FINANCE_REPAYMENT_TOOL,
  FINANCE_TOOL_NAME,
  evaluateRepaymentScenario,
} from './finance.mjs'
import { smePackFailure, smeToolResult } from '../../public/local-first/sme-business-pack-core.js'
import { referenceOperations } from '../../src/domain/reference-answer.ts'
import {
  invokeSmeServiceTool,
  openReferenceDemonstration,
  openReferencePackHost,
  REFERENCE_TOOLS,
  SME_PACK_LIMITS,
} from '../../src/local-first/sme-reference-tools.ts'

export const MODERN_PROTOCOL_VERSION = '2026-07-28'
export const LEGACY_PROTOCOL_VERSION = '2025-11-25'
export const SUPPORTED_PROTOCOL_VERSIONS = Object.freeze([MODERN_PROTOCOL_VERSION, LEGACY_PROTOCOL_VERSION])
export const PROFILES = Object.freeze(['all', 'reference', 'finance'])
export const MAX_WIRE_BYTES = 262_144
export const MAX_IN_FLIGHT = 8

const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion'
const CLIENT_INFO_KEY = 'io.modelcontextprotocol/clientInfo'
const CLIENT_CAPABILITIES_KEY = 'io.modelcontextprotocol/clientCapabilities'
const SERVER_INFO_KEY = 'io.modelcontextprotocol/serverInfo'

export const READ_ONLY_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
})

const ANNOTATED_REFERENCE_TOOLS = Object.freeze(REFERENCE_TOOLS.map(tool => Object.freeze({
  ...tool,
  title: tool.name.replaceAll('.', ' ').replace(/\b\w/gu, letter => letter.toUpperCase()),
  annotations: READ_ONLY_ANNOTATIONS,
})))

export const CLI_TOOL_NAMES = Object.freeze([...referenceOperations, FINANCE_TOOL_NAME])

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const validId = value => typeof value === 'string' || Number.isSafeInteger(value)
const onlyKeys = (value, allowed) => Object.keys(value).every(key => allowed.includes(key))
const rpcErr = (code, message, data) => Object.assign(new Error(message), { code, ...(data === undefined ? {} : { data }) })

export async function loadLocalMsmeHost(paths = [], demo = false) {
  if (demo && paths.length) throw new TypeError('reference_demonstration_cannot_load_packs')
  if (demo) return openReferenceDemonstration(demoPack)
  if (!paths.length) return undefined
  const maxReviewAgeMs = Number(process.env.REFERENCE_REVIEW_AGE_MS)
  if (!process.env.REFERENCE_REVIEW_AGE_MS?.trim() || !Number.isSafeInteger(maxReviewAgeMs) || maxReviewAgeMs < 0)
    throw new TypeError('reference_review_age_required')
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
    } finally {
      await file.close()
    }
  }
  return openReferencePackHost(packs, maxReviewAgeMs)
}

export async function invokeMsmeCliTool(name, args = {}, host) {
  if (name === FINANCE_TOOL_NAME) return evaluateRepaymentScenario(args)
  if (referenceOperations.includes(name)) return invokeSmeServiceTool(name, args, host)
  throw new TypeError('reference_tool_unknown')
}

function buildResources(serverInfo, profile, host) {
  const descriptors = Object.freeze([
    Object.freeze({
      uri: 'msme-mcp://server/about',
      name: 'about',
      title: 'MSME MCP Overview and Guardrails',
      description: 'Read-only provenance, staleness, profile, and non-advice rules for agentic-msme-mcp.',
      mimeType: 'text/markdown',
    }),
    Object.freeze({
      uri: 'msme-mcp://reference/sources',
      name: 'sources',
      title: 'Admitted Reference Sources',
      description: 'Metadata inventory of admitted reference snapshots without opening snapshot rows.',
      mimeType: 'application/json',
    }),
    Object.freeze({
      uri: 'msme-mcp://finance/repayment-formula',
      name: 'repayment-formula',
      title: 'Repayment and Rate-Stress Formula Contract',
      description: 'Deterministic amortisation, rate-stress, and debt-service headroom specification.',
      mimeType: 'application/json',
    }),
  ])

  const aboutMarkdown = [
    `# ${serverInfo.name} (${serverInfo.version})`,
    '',
    `- Active profile: \`${profile}\` (\`all | reference | finance\`)`,
    '- Cost & network posture: `$0`, zero runtime network calls, zero model invocations, zero persistence.',
    '- Reference reads (`reference.sources.list`, `reference.source.describe`, `reference.records.find`) return dated, licensed records or explicit `UNKNOWN` reasons.',
    '- Financing scenarios (`finance.repayment.scenario`) compute deterministic amortisation, multi-rate stress deltas, and cashflow headroom over caller-supplied inputs.',
    '- Outputs are factual reference records or arithmetic projections, never legal, tax, valuation, credit, or financial advice.',
  ].join('\n')

  async function readResource(uri) {
    if (uri === 'msme-mcp://server/about') {
      return { contents: [{ uri, mimeType: 'text/markdown', text: aboutMarkdown }] }
    }
    if (uri === 'msme-mcp://reference/sources') {
      const resolvedHost = host ?? await openReferencePackHost([], null)
      const payload = {
        profile,
        syntheticDemo: Boolean(host?.demonstration),
        sources: resolvedHost.reader.list(),
        costUsd: 0,
      }
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(payload) }] }
    }
    if (uri === 'msme-mcp://finance/repayment-formula') {
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(FINANCE_FORMULA_SPEC) }] }
    }
    throw rpcErr(-32602, `Unknown resource URI: ${String(uri)}`)
  }

  return { descriptors, readResource }
}

const PROMPTS = Object.freeze([
  Object.freeze({
    name: 'msme_reference_check',
    title: 'Verify Dated Reference Record',
    description: 'Inspect admitted reference sources, read one dated record, and cite its publisher, licence, and as-of date.',
    arguments: Object.freeze([
      Object.freeze({ name: 'sourceId', description: 'Optional admitted source identifier (e.g. XA/financial-reference).', required: false }),
      Object.freeze({ name: 'key', description: 'Optional primary key to look up.', required: false }),
    ]),
  }),
  Object.freeze({
    name: 'msme_repayment_stress_check',
    title: 'Stress-Test Loan Repayment and Headroom',
    description: 'Evaluate loan amortisation, +100/+200/+300 bps rate shocks, and monthly operating cashflow headroom.',
    arguments: Object.freeze([
      Object.freeze({ name: 'principal', description: 'Loan principal amount in major units.', required: false }),
      Object.freeze({ name: 'annualRatePercent', description: 'Baseline nominal annual rate in percent.', required: false }),
      Object.freeze({ name: 'termMonths', description: 'Loan repayment term in months.', required: false }),
      Object.freeze({ name: 'currencyCode', description: 'Optional 3-letter currency code.', required: false }),
    ]),
  }),
])

function renderPrompt(name, args = {}) {
  if (!plain(args)) throw rpcErr(-32602, 'Prompt arguments must be an object')
  if (name === 'msme_reference_check') {
    const target = args.sourceId ? `source \`${String(args.sourceId)}\`` : 'admitted sources via `reference.sources.list`'
    const keyHint = args.key ? ` for key \`${String(args.key)}\`` : ''
    return {
      description: PROMPTS[0].description,
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Inspect ${target}, verify licence/freshness metadata with \`reference.source.describe\`, and query \`reference.records.find\`${keyHint}. Cite publisher, licence, \`asOf\`, and \`answerDigest\`; if \`state\` is \`UNKNOWN\`, report the exact \`reason\` without guessing.`,
        },
      }],
    }
  }
  if (name === 'msme_repayment_stress_check') {
    const summary = ['principal', 'annualRatePercent', 'termMonths', 'currencyCode']
      .filter(k => args[k] !== undefined && args[k] !== '')
      .map(k => `${k}=${String(args[k])}`)
      .join(', ')
    return {
      description: PROMPTS[1].description,
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Call \`finance.repayment.scenario\`${summary ? ` (${summary})` : ''} to compute baseline monthly debt service, +100/+200/+300 bps rate-stress deltas, and debt-service coverage / cashflow headroom. Keep missing operating cashflow explicitly unknown and include the non-advice caveat.`,
        },
      }],
    }
  }
  throw rpcErr(-32602, `Unknown prompt: ${String(name)}`)
}

export function hasModernMetadata(message) {
  const meta = message?.params?._meta
  return plain(meta) && (Object.hasOwn(meta, VERSION_KEY) || Object.hasOwn(meta, CLIENT_CAPABILITIES_KEY))
}

function validateModernMeta(params) {
  if (!plain(params?._meta)) throw rpcErr(-32602, 'params._meta is required')
  const requested = params._meta[VERSION_KEY]
  if (typeof requested !== 'string') throw rpcErr(-32602, `${VERSION_KEY} is required`)
  if (requested !== MODERN_PROTOCOL_VERSION) {
    throw rpcErr(-32022, 'Unsupported protocol version', { supported: [...SUPPORTED_PROTOCOL_VERSIONS], requested })
  }
  if (!plain(params._meta[CLIENT_CAPABILITIES_KEY])) {
    throw rpcErr(-32602, `${CLIENT_CAPABILITIES_KEY} must be an object`)
  }
  if (Object.hasOwn(params._meta, CLIENT_INFO_KEY)) {
    const info = params._meta[CLIENT_INFO_KEY]
    if (!plain(info) || typeof info.name !== 'string' || !info.name.trim() || typeof info.version !== 'string' || !info.version.trim()) {
      throw rpcErr(-32602, `${CLIENT_INFO_KEY} requires non-empty name and version`)
    }
  }
}

export function createMsmeMcpServer({ buildId, host, profile = 'all' }) {
  if (!PROFILES.includes(profile)) throw new TypeError('reference_profile_invalid')
  const serverInfo = Object.freeze({
    name: String(buildId?.name ?? 'agentic-msme-mcp'),
    version: String(buildId?.version ?? '0.2.0'),
  })
  const serverMeta = Object.freeze({ [SERVER_INFO_KEY]: serverInfo })
  const capabilities = Object.freeze({ tools: {}, resources: {}, prompts: {} })
  const instructions = 'Read-only offline MSME reference records and deterministic repayment stress scenarios ($0, zero external calls).'
  const tools = Object.freeze(
    profile === 'reference'
      ? [...ANNOTATED_REFERENCE_TOOLS]
      : profile === 'finance'
        ? [FINANCE_REPAYMENT_TOOL]
        : [...ANNOTATED_REFERENCE_TOOLS, FINANCE_REPAYMENT_TOOL],
  )
  const allowedTools = new Set(tools.map(tool => tool.name))
  const { descriptors: resources, readResource } = buildResources(serverInfo, profile, host)

  async function callTool(params, modern) {
    if (!plain(params) || typeof params.name !== 'string' || !onlyKeys(params, ['name', 'arguments', '_meta'])) {
      throw rpcErr(-32602, 'tools/call requires name and optional arguments object')
    }
    const args = params.arguments ?? {}
    if (!plain(args)) throw rpcErr(-32602, 'tool arguments must be a JSON object')
    let result
    try {
      if (!allowedTools.has(params.name)) throw new TypeError('sme_pack_tool_not_found')
      const value = await invokeMsmeCliTool(params.name, args, host)
      result = smeToolResult(value)
    } catch (error) {
      const failure = smePackFailure(error)
      result = {
        isError: true,
        structuredContent: failure,
        content: [{ type: 'text', text: failure.reasons ? JSON.stringify(failure) : failure.code }],
      }
    }
    return modern ? { resultType: 'complete', ...result, _meta: serverMeta } : result
  }

  function checkListParams(params, modern) {
    const p = params ?? {}
    if (!plain(p) || !onlyKeys(p, modern ? ['_meta', 'cursor'] : ['cursor', '_meta'])) {
      throw rpcErr(-32602, 'Unexpected list parameters')
    }
    if (p.cursor !== undefined) throw rpcErr(-32602, 'Unknown pagination cursor')
  }

  async function dispatchModern(message) {
    if (message.method === 'initialize') {
      throw rpcErr(-32601, 'Modern stateless MCP does not use initialize', { supported: [MODERN_PROTOCOL_VERSION] })
    }
    validateModernMeta(message.params)
    const p = message.params
    switch (message.method) {
      case 'server/discover':
        if (!onlyKeys(p, ['_meta'])) throw rpcErr(-32602, 'server/discover accepts only _meta')
        return { resultType: 'complete', supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS], capabilities, _meta: serverMeta, instructions, ttlMs: 300_000, cacheScope: 'public' }
      case 'ping':
        if (!onlyKeys(p, ['_meta'])) throw rpcErr(-32602, 'ping accepts only _meta')
        return { resultType: 'complete', _meta: serverMeta }
      case 'tools/list':
        checkListParams(p, true)
        return { resultType: 'complete', tools, ttlMs: 300_000, cacheScope: 'public', _meta: serverMeta }
      case 'tools/call':
        return callTool(p, true)
      case 'resources/list':
        checkListParams(p, true)
        return { resultType: 'complete', resources, _meta: serverMeta }
      case 'resources/templates/list':
        checkListParams(p, true)
        return { resultType: 'complete', resourceTemplates: [], _meta: serverMeta }
      case 'resources/read':
        if (!plain(p) || typeof p.uri !== 'string' || !onlyKeys(p, ['uri', '_meta'])) throw rpcErr(-32602, 'resources/read requires uri')
        return { resultType: 'complete', ...(await readResource(p.uri)), _meta: serverMeta }
      case 'prompts/list':
        checkListParams(p, true)
        return { resultType: 'complete', prompts: PROMPTS, _meta: serverMeta }
      case 'prompts/get':
        if (!plain(p) || typeof p.name !== 'string' || !onlyKeys(p, ['name', 'arguments', '_meta'])) throw rpcErr(-32602, 'prompts/get requires name')
        return { resultType: 'complete', ...renderPrompt(p.name, p.arguments ?? {}), _meta: serverMeta }
      default:
        throw rpcErr(-32601, `Method not found: ${message.method}`)
    }
  }

  async function dispatchLegacy(message, { allowInitialize, legacyReady }) {
    const p = message.params ?? {}
    if (message.method === 'initialize') {
      if (!allowInitialize) throw rpcErr(-32600, 'Session is already initialized')
      if (!plain(p) || typeof p.protocolVersion !== 'string' || !p.protocolVersion.trim() || !plain(p.capabilities)
        || !plain(p.clientInfo) || typeof p.clientInfo.name !== 'string' || !p.clientInfo.name.trim()
        || typeof p.clientInfo.version !== 'string' || !p.clientInfo.version.trim()) {
        throw rpcErr(-32602, 'initialize requires protocolVersion, capabilities, and clientInfo')
      }
      const negotiated = p.protocolVersion === MODERN_PROTOCOL_VERSION ? MODERN_PROTOCOL_VERSION : LEGACY_PROTOCOL_VERSION
      return { protocolVersion: negotiated, capabilities, serverInfo, instructions }
    }
    if (message.method === 'ping') return {}
    if (!legacyReady) throw rpcErr(-32600, 'Initialization is not complete')
    switch (message.method) {
      case 'tools/list':
        checkListParams(p, false)
        return { tools }
      case 'tools/call':
        return callTool(p, false)
      case 'resources/list':
        checkListParams(p, false)
        return { resources }
      case 'resources/templates/list':
        checkListParams(p, false)
        return { resourceTemplates: [] }
      case 'resources/read':
        if (!plain(p) || typeof p.uri !== 'string') throw rpcErr(-32602, 'resources/read requires uri')
        return readResource(p.uri)
      case 'prompts/list':
        checkListParams(p, false)
        return { prompts: PROMPTS }
      case 'prompts/get':
        if (!plain(p) || typeof p.name !== 'string') throw rpcErr(-32602, 'prompts/get requires name')
        return renderPrompt(p.name, p.arguments ?? {})
      default:
        throw rpcErr(-32601, `Method not found: ${message.method}`)
    }
  }

  async function handleRequest(message, options = {}) {
    let id
    try {
      if (!plain(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || !message.method.length
        || (Object.hasOwn(message, 'params') && message.params !== undefined && !plain(message.params))
        || Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error')) {
        throw rpcErr(-32600, 'Invalid Request')
      }
      if (Object.hasOwn(message, 'id') && !validId(message.id)) throw rpcErr(-32600, 'Invalid Request')
      if (!Object.hasOwn(message, 'id')) return null
      id = message.id
      const modern = options.era ? options.era === 'modern' : hasModernMetadata(message)
      const result = modern
        ? await dispatchModern(message)
        : await dispatchLegacy(message, {
            allowInitialize: options.stateless ? true : Boolean(options.allowInitialize),
            legacyReady: options.stateless ? true : Boolean(options.legacyReady),
          })
      return { jsonrpc: '2.0', id, result }
    } catch (error) {
      const response = {
        jsonrpc: '2.0',
        error: {
          code: Number.isInteger(error?.code) ? error.code : -32603,
          message: Number.isInteger(error?.code) ? error.message : 'Internal error',
          ...(error?.data !== undefined ? { data: error.data } : {}),
        },
      }
      if (validId(id)) response.id = id
      else response.id = null
      return response
    }
  }

  return Object.freeze({
    serverInfo,
    buildId: Object.freeze({ ...buildId, name: serverInfo.name, version: serverInfo.version }),
    profile,
    tools,
    resources,
    prompts: PROMPTS,
    syntheticDemo: Boolean(host?.demonstration),
    handleRequest,
  })
}

export async function serveMsmeStdio(mcpServer, { input = process.stdin, output = process.stdout } = {}) {
  let era = 'unselected', legacyPhase = 'none', buffer = '', discarding = false, inFlight = 0
  const pending = new Set()
  const write = async payload => {
    const text = `${JSON.stringify(payload)}\n`
    if (!output.write(text)) await once(output, 'drain')
  }
  const track = task => { pending.add(task); task.finally(() => pending.delete(task)) }

  const onLine = line => {
    const clean = line.endsWith('\r') ? line.slice(0, -1) : line
    if (!clean.trim()) return
    if (Buffer.byteLength(clean) > MAX_WIRE_BYTES) {
      track(write({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds wire byte limit' } }))
      return
    }
    let message
    try { message = JSON.parse(clean) } catch {
      track(write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }))
      return
    }
    if (plain(message) && message.jsonrpc === '2.0' && !Object.hasOwn(message, 'id')) {
      if (message.method === 'notifications/initialized' && era === 'legacy' && legacyPhase === 'responded') legacyPhase = 'ready'
      return
    }
    if (era === 'unselected') {
      if (plain(message) && message.method === 'initialize') era = 'legacy'
      else if (hasModernMetadata(message)) era = 'modern'
    } else if (era === 'legacy' && hasModernMetadata(message)) {
      track(write({ jsonrpc: '2.0', id: validId(message?.id) ? message.id : null, error: { code: -32600, message: 'Cannot interleave modern and legacy MCP in one stdio session' } }))
      return
    }
    if (inFlight >= MAX_IN_FLIGHT) {
      track(write({ jsonrpc: '2.0', id: validId(message?.id) ? message.id : null, error: { code: -31000, message: 'Too many in-flight requests' } }))
      return
    }
    const reservesInit = era === 'legacy' && message?.method === 'initialize' && (legacyPhase === 'none' || legacyPhase === 'failed')
    if (reservesInit) legacyPhase = 'pending'
    inFlight += 1
    const task = mcpServer.handleRequest(message, {
      era: era === 'legacy' ? 'legacy' : 'modern',
      allowInitialize: reservesInit,
      legacyReady: legacyPhase === 'ready',
    }).then(async response => {
      if (reservesInit) legacyPhase = response?.result ? 'responded' : 'failed'
      if (response) await write(response)
    }).finally(() => { inFlight -= 1 })
    track(task)
  }

  input.setEncoding?.('utf8')
  await new Promise((resolve, reject) => {
    input.on('data', chunk => {
      let text = String(chunk)
      while (text.length > 0) {
        const idx = text.indexOf('\n')
        if (discarding) {
          if (idx === -1) return
          discarding = false; text = text.slice(idx + 1); continue
        }
        if (idx === -1) {
          buffer += text
          if (Buffer.byteLength(buffer) > MAX_WIRE_BYTES) {
            buffer = ''; discarding = true
            track(write({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds wire byte limit' } }))
          }
          return
        }
        onLine(buffer + text.slice(0, idx))
        buffer = ''; text = text.slice(idx + 1)
      }
    })
    input.once('end', resolve)
    input.once('error', reject)
  })
  if (!discarding && buffer.length > 0) onLine(buffer)
  await Promise.allSettled([...pending])
}
