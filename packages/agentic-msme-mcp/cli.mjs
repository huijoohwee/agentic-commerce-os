import { parseArgs } from 'node:util'
import { referenceFind, referenceOperations } from '../../src/domain/reference-answer.ts'
import { SME_PACK_LIMITS } from '../../src/local-first/sme-reference-tools.ts'
import { serveMsmeHttp } from './http.mjs'
import {
  CLI_TOOL_NAMES,
  createMsmeMcpServer,
  invokeMsmeCliTool,
  loadLocalMsmeHost,
  serveMsmeStdio,
} from './server.mjs'

const usage = 'agentic-msme-mcp [read [TOOL [JSON]] | serve] [--demo | --pack FILE …] [--profile all|reference|finance] [--http [--host 127.0.0.1] [--port PORT]]'
const demoQuery = { sourceId: 'XA/financial-reference', key: 'F1' }
const fallbackBuildId = Object.freeze({
  name: 'agentic-msme-mcp',
  version: '0.2.0',
  sourceRevision: null,
  readerRevision: null,
})

function currentBuildId() {
  // eslint-disable-next-line no-undef
  return typeof BUILD_ID !== 'undefined' ? BUILD_ID : fallbackBuildId
}

function toolArguments(text) {
  if (new TextEncoder().encode(text).byteLength > SME_PACK_LIMITS.requestBytes)
    throw new TypeError('reference_arguments_over_bound')
  const value = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('reference_arguments_invalid')
  return value
}

function parseHttpPort(rawPort) {
  if (typeof rawPort !== 'string' || !/^\d+$/u.test(rawPort)) throw new TypeError('reference_http_port_invalid')
  const port = Number(rawPort)
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new TypeError('reference_http_port_invalid')
  return port
}

async function run(args) {
  const { values, positionals: [mode = 'read', tool, text, extra] } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      demo: { type: 'boolean' },
      pack: { type: 'string', multiple: true },
      profile: { type: 'string' },
      http: { type: 'boolean' },
      host: { type: 'string' },
      port: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
  if (values.help) return console.log(usage)
  const buildId = currentBuildId()
  if (values.version) return console.log(JSON.stringify(buildId))
  if (extra !== undefined || !['read', 'serve'].includes(mode) || (mode === 'serve' && tool !== undefined))
    throw new TypeError('reference_command_invalid')
  if (mode === 'read' && (values.http || values.host !== undefined || values.port !== undefined))
    throw new TypeError('reference_command_invalid')
  if (mode === 'serve' && !values.http && (values.host !== undefined || values.port !== undefined))
    throw new TypeError('reference_command_invalid')
  if (tool !== undefined && !CLI_TOOL_NAMES.includes(tool)) throw new TypeError('reference_tool_unknown')

  const profile = values.profile ?? (process.env.MSME_MCP_PROFILE?.trim() || 'all')
  const host = await loadLocalMsmeHost(values.pack ?? [], Boolean(values.demo))
  if (mode === 'serve') {
    const mcpServer = createMsmeMcpServer({ buildId, host, profile })
    if (!values.http) return serveMsmeStdio(mcpServer)
    const bindHost = values.host ?? (process.env.MSME_MCP_HOST?.trim() || '127.0.0.1')
    const bindPort = parseHttpPort(values.port ?? (process.env.MSME_MCP_PORT?.trim() || '3000'))
    const listener = await serveMsmeHttp(mcpServer, { host: bindHost, port: bindPort })
    console.log(JSON.stringify({
      status: 'listening',
      name: buildId.name,
      version: buildId.version,
      profile,
      host: listener.host,
      port: listener.port,
      mcpUrl: listener.mcpUrl,
      healthUrl: listener.healthUrl,
    }))
    await new Promise(resolve => {
      const stop = () => {
        process.off('SIGINT', stop)
        process.off('SIGTERM', stop)
        resolve()
      }
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
    })
    await listener.close()
    return undefined
  }
  const operation = tool ?? (values.demo ? referenceFind : referenceOperations[0])
  const input = text !== undefined ? toolArguments(text) : (tool === undefined && values.demo ? demoQuery : {})
  console.log(JSON.stringify(await invokeMsmeCliTool(operation, input, host)))
  return undefined
}

try {
  await run(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof Error ? error.message : 'reference_command_failed')
  process.exitCode = 1
}
