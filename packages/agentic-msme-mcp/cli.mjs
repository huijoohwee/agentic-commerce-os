import { parseArgs } from 'node:util'
import { referenceFind, referenceOperations } from '../../src/domain/reference-answer.ts'
import { invokeSmeServiceTool, REFERENCE_TOOLS, SME_PACK_LIMITS } from '../../src/local-first/sme-reference-tools.ts'
import { loadLocalReferenceHost, serveSmeTools } from '../../scripts/reference-stdio.mjs'

const usage = 'agentic-msme-mcp [read [TOOL JSON] | serve] [--demo | --pack FILE …]'
const demoQuery = { sourceId: 'XA/financial-reference', key: 'F1' }

function toolArguments(text) {
  if (new TextEncoder().encode(text).byteLength > SME_PACK_LIMITS.requestBytes)
    throw new TypeError('reference_arguments_over_bound')
  const value = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('reference_arguments_invalid')
  return value
}

async function run(args) {
  const { values, positionals: [mode = 'read', tool, text, extra] } = parseArgs({
    args, allowPositionals: true,
    options: { demo: { type: 'boolean' }, pack: { type: 'string', multiple: true },
      help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } },
  })
  if (values.help) return console.log(usage)
  if (values.version) return console.log(JSON.stringify(BUILD_ID))
  if (extra !== undefined || !['read', 'serve'].includes(mode) || mode === 'serve' && tool !== undefined)
    throw new TypeError('reference_command_invalid')
  if (tool !== undefined && !referenceOperations.includes(tool)) throw new TypeError('reference_tool_unknown')
  const host = await loadLocalReferenceHost(values.pack ?? [], values.demo)
  if (mode === 'serve') return serveSmeTools({ ...BUILD_ID, tools: REFERENCE_TOOLS, host })
  const operation = tool ?? (values.demo ? referenceFind : referenceOperations[0])
  const input = text !== undefined ? toolArguments(text) : tool === undefined && values.demo ? demoQuery : {}
  console.log(JSON.stringify(await invokeSmeServiceTool(operation, input, host)))
}

try { await run(process.argv.slice(2)) }
catch (error) {
  console.error(error instanceof Error ? error.message : 'reference_command_failed')
  process.exitCode = 1
}
