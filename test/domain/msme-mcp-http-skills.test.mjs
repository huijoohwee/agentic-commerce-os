import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { PassThrough } from 'node:stream'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { evaluateRepaymentScenario, FINANCE_TOOL_NAME } from '../../packages/agentic-msme-mcp/finance.mjs'
import { serveMsmeHttp } from '../../packages/agentic-msme-mcp/http.mjs'
import {
  createMsmeMcpServer,
  loadLocalMsmeHost,
  MODERN_PROTOCOL_VERSION,
  READ_ONLY_ANNOTATIONS,
  serveMsmeStdio,
} from '../../packages/agentic-msme-mcp/server.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const cliPath = join(root, 'packages/agentic-msme-mcp/cli.mjs')
const modernMeta = {
  'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': { name: 'msme-modern-test', version: '1.0.0' },
}

function rawHttp({ port, path = '/mcp', method = 'POST', headers = {}, body = '' }) {
  return new Promise((resolvePromise, rejectPromise) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method, headers }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.once('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        resolvePromise({ status: res.statusCode, headers: res.headers, text })
      })
    })
    req.once('error', rejectPromise)
    if (body) req.write(body)
    req.end()
  })
}

async function spawnHttpCli(extraArgs = []) {
  const child = spawn(process.execPath, [cliPath, 'serve', '--demo', '--http', '--host', '127.0.0.1', '--port', '0', ...extraArgs], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const info = await new Promise((resolvePromise, rejectPromise) => {
    let buf = ''
    const timer = setTimeout(() => rejectPromise(new Error('HTTP CLI readiness timed out')), 15_000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      buf += chunk
      const nl = buf.indexOf('\n')
      if (nl !== -1) {
        clearTimeout(timer)
        resolvePromise(JSON.parse(buf.slice(0, nl)))
      }
    })
    child.once('exit', code => {
      clearTimeout(timer)
      rejectPromise(new Error(`HTTP CLI exited early (${code})`))
    })
  })
  return {
    info,
    stop: () => new Promise(resolvePromise => {
      child.once('exit', () => resolvePromise())
      child.kill('SIGTERM')
    }),
  }
}

test('finance.repayment.scenario computes deterministic amortisation, stress deltas, headroom, and provenance', async () => {
  const input = {
    principal: 120_000,
    annualRatePercent: 4.5,
    termMonths: 60,
    currencyCode: 'SGD',
    monthlyNetOperatingCashflow: 4_500,
    existingMonthlyDebtService: 500,
  }
  const first = await evaluateRepaymentScenario(input)
  const second = await evaluateRepaymentScenario(input)
  assert.deepEqual(first, second)
  assert.equal(first.schema, 'commerce.finance.repayment-scenario/v1')
  assert.equal(first.currencyCode, 'SGD')
  assert.equal(first.conversionApplied, false)
  assert.equal(first.baseline.monthlyPayment, 2237.1623)
  assert.equal(first.baseline.totalMonthlyDebtService, 2737.1623)
  assert.equal(first.baseline.monthlyCashflowHeadroom, 1762.8377)
  assert.equal(first.baseline.debtServiceCoverageRatio, 1.644)
  assert.equal(
    Math.round((first.baseline.year1PrincipalPaid + first.baseline.endingBalanceYear1) * 100),
    120_000 * 100,
  )
  assert.deepEqual(first.stressScenarios.map(s => s.deltaBps), [100, 200, 300])
  assert.ok(first.stressScenarios.every(s => s.monthlyPaymentDelta > 0 && s.totalInterestDelta > 0))
  assert.deepEqual(first.provenance, {
    kind: 'deterministic-local-formula',
    formula: 'fixed-payment-monthly-amortisation',
    sourceInputs: 'caller-supplied',
    networkCalls: 0,
    inferenceTokens: 0,
    costUsd: 0,
    persisted: false,
  })
  assert.match(first.caveat, /not a credit offer.*financial advice/iu)
  assert.match(first.answerDigest, /^[0-9a-f]{64}$/u)

  const cliOut = JSON.parse(execFileSync(
    process.execPath,
    [cliPath, 'read', FINANCE_TOOL_NAME, JSON.stringify(input)],
    { cwd: root, encoding: 'utf8' },
  ))
  assert.equal(cliOut.answerDigest, first.answerDigest)

  const zeroRate = await evaluateRepaymentScenario({
    principal: 12_000,
    annualRatePercent: 1,
    termMonths: 12,
    stressRateBps: [-200, 0, 250],
  })
  assert.equal(zeroRate.baseline.monthlyCashflowHeadroom, null)
  assert.equal(zeroRate.baseline.debtServiceCoverageRatio, null)
  assert.equal(zeroRate.stressScenarios[0].annualRatePercent, 0)
  assert.equal(zeroRate.stressScenarios[0].rateFloorClamped, true)
  assert.equal(zeroRate.stressScenarios[0].monthlyPayment, 1000)
  assert.equal(zeroRate.stressScenarios[0].totalInterest, 0)

  for (const invalid of [
    null,
    [],
    { principal: 0, annualRatePercent: 4, termMonths: 12 },
    { principal: -100, annualRatePercent: 4, termMonths: 12 },
    { principal: 1000.12345, annualRatePercent: 4, termMonths: 12 },
    { principal: 1000, annualRatePercent: 101, termMonths: 12 },
    { principal: 1000, annualRatePercent: 4, termMonths: 0 },
    { principal: 1000, annualRatePercent: 4, termMonths: 12, currencyCode: 'sgd' },
    { principal: 1000, annualRatePercent: 4, termMonths: 12, stressRateBps: [] },
    { principal: 1000, annualRatePercent: 4, termMonths: 12, extraField: true },
  ]) {
    await assert.rejects(() => evaluateRepaymentScenario(invalid), /sme_pack_arguments_invalid/)
  }
})

test('stdio MCP supports 2025-11-25 SDK client, 2026-07-28 modern _meta, annotations, profiles, resources, and prompts', async () => {
  for (const [profile, expected] of [
    ['all', ['reference.sources.list', 'reference.source.describe', 'reference.records.find', FINANCE_TOOL_NAME]],
    ['reference', ['reference.sources.list', 'reference.source.describe', 'reference.records.find']],
    ['finance', [FINANCE_TOOL_NAME]],
  ]) {
    const client = new Client({ name: 'stdio-profile-check', version: '1.0.0' })
    try {
      await client.connect(new StdioClientTransport({
        command: process.execPath,
        args: [cliPath, 'serve', '--demo', '--profile', profile],
        cwd: root,
      }))
      const listed = await client.listTools()
      assert.deepEqual(listed.tools.map(t => t.name), expected)
      for (const tool of listed.tools) {
        assert.deepEqual(tool.annotations, READ_ONLY_ANNOTATIONS)
      }
      const resources = await client.listResources()
      assert.deepEqual(resources.resources.map(r => r.uri), [
        'msme-mcp://server/about',
        'msme-mcp://reference/sources',
        'msme-mcp://finance/repayment-formula',
      ])
      const sourcesRes = await client.readResource({ uri: 'msme-mcp://reference/sources' })
      assert.equal(JSON.parse(sourcesRes.contents[0].text).sources[0].sourceId, 'XA/financial-reference')
      const prompts = await client.listPrompts()
      assert.deepEqual(prompts.prompts.map(p => p.name), ['msme_reference_check', 'msme_repayment_stress_check'])
      const promptMsg = await client.getPrompt({ name: 'msme_repayment_stress_check', arguments: { principal: '50000' } })
      assert.match(promptMsg.messages[0].content.text, /finance\.repayment\.scenario/u)

      if (profile === 'reference') {
        const blocked = await client.callTool({
          name: FINANCE_TOOL_NAME,
          arguments: { principal: 10000, annualRatePercent: 5, termMonths: 24 },
        })
        assert.equal(blocked.isError, true)
      }
      if (profile === 'finance') {
        const blocked = await client.callTool({ name: 'reference.sources.list', arguments: {} })
        assert.equal(blocked.isError, true)
        const ok = await client.callTool({
          name: FINANCE_TOOL_NAME,
          arguments: { principal: 10000, annualRatePercent: 5, termMonths: 24 },
        })
        assert.equal(ok.isError, undefined)
        assert.equal(ok.structuredContent.schema, 'commerce.finance.repayment-scenario/v1')
      }
    } finally {
      await client.close()
    }
  }

  const host = await loadLocalMsmeHost([], true)
  const server = createMsmeMcpServer({ buildId: { name: 'agentic-msme-mcp', version: '0.2.0' }, host, profile: 'all' })
  const input = new PassThrough(), output = new PassThrough()
  const lines = []
  output.setEncoding('utf8')
  output.on('data', chunk => lines.push(...chunk.trim().split('\n').filter(Boolean).map(line => JSON.parse(line))))
  const serving = serveMsmeStdio(server, { input, output })
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 'd1', method: 'server/discover', params: { _meta: modernMeta } })}\n`)
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 't1', method: 'tools/list', params: { _meta: modernMeta } })}\n`)
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 'c1', method: 'tools/call', params: {
    name: FINANCE_TOOL_NAME,
    arguments: { principal: 24000, annualRatePercent: 3.5, termMonths: 24 },
    _meta: modernMeta,
  } })}\n`)
  input.end()
  await serving
  assert.equal(lines.find(m => m.id === 'd1').result.resultType, 'complete')
  assert.equal(lines.find(m => m.id === 't1').result.tools.length, 4)
  assert.equal(lines.find(m => m.id === 'c1').result.structuredContent.schema, 'commerce.finance.repayment-scenario/v1')
})

test('Streamable HTTP serves /mcp and /healthz with security headers, Origin/Host guards, 405, and 256 KiB cap', async t => {
  const host = await loadLocalMsmeHost([], true)
  const mcp = createMsmeMcpServer({ buildId: { name: 'agentic-msme-mcp', version: '0.2.0' }, host })
  await assert.rejects(() => serveMsmeHttp(mcp, { host: '0.0.0.0', port: 0 }), /reference_http_loopback_required/)

  const running = await spawnHttpCli()
  t.after(() => running.stop())
  const { port, mcpUrl, healthUrl } = running.info

  const healthRes = await fetch(healthUrl)
  assert.equal(healthRes.status, 200)
  assert.equal(healthRes.headers.get('cache-control'), 'no-store')
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(healthRes.headers.get('x-frame-options'), 'DENY')
  assert.match(healthRes.headers.get('content-security-policy') ?? '', /default-src 'none'/u)
  const health = await healthRes.json()
  assert.equal(health.status, 'ok')
  assert.equal(health.toolCount, 4)

  for (const method of ['GET', 'DELETE']) {
    const res = await fetch(mcpUrl, { method })
    assert.equal(res.status, 405)
    assert.equal(res.headers.get('allow'), 'POST, OPTIONS')
  }

  const preflight = await fetch(mcpUrl, {
    method: 'OPTIONS',
    headers: { Origin: `http://127.0.0.1:${port}` },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('allow'), 'POST, OPTIONS')
  assert.equal(preflight.headers.get('access-control-allow-origin'), `http://127.0.0.1:${port}`)

  const badOrigin = await rawHttp({
    port,
    headers: { 'content-type': 'application/json', origin: 'https://untrusted.example' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  })
  assert.equal(badOrigin.status, 403)

  const badHost = await rawHttp({
    port,
    headers: { host: 'attacker.example', 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  })
  assert.equal(badHost.status, 403)

  const oversized = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(270_000) } })
  const tooLarge = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: oversized,
  })
  assert.equal(tooLarge.status, 413)

  const modernDiscover = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'mcp-protocol-version': MODERN_PROTOCOL_VERSION },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'm1', method: 'server/discover', params: { _meta: modernMeta } }),
  })
  assert.equal(modernDiscover.status, 200)
  assert.equal((await modernDiscover.json()).result.resultType, 'complete')

  const sdkClient = new Client({ name: 'http-sdk-check', version: '1.0.0' })
  try {
    await sdkClient.connect(new StreamableHTTPClientTransport(new URL(mcpUrl)))
    const listed = await sdkClient.listTools()
    assert.equal(listed.tools.length, 4)
    const refCall = await sdkClient.callTool({
      name: 'reference.records.find',
      arguments: { sourceId: 'XA/financial-reference', key: 'F1' },
    })
    assert.equal(refCall.structuredContent.state, 'KNOWN')
    assert.equal(refCall.structuredContent.rows[0].rate, '1.2300')
    const finCall = await sdkClient.callTool({
      name: FINANCE_TOOL_NAME,
      arguments: { principal: 60_000, annualRatePercent: 5, termMonths: 36, monthlyNetOperatingCashflow: 3_000 },
    })
    assert.equal(finCall.structuredContent.schema, 'commerce.finance.repayment-scenario/v1')
    assert.equal(JSON.parse(finCall.content[0].text).answerDigest, finCall.structuredContent.answerDigest)
  } finally {
    await sdkClient.close()
  }
})

test('a default plugin install holds no fictional records and still checks loans', async () => {
  const pluginRoot = join(root, 'plugins/agentic-msme-mcp')
  // Claude also loads the root .mcp.json with the plugin. The same server name lets the plugin's entry replace it.
  for (const [file, name, cwd] of [['.mcp.json', 'agentic-msme-mcp', root], ['.claude-plugin/plugin.json', 'agentic-msme-mcp', tmpdir()],
    ['plugins/agentic-msme-mcp/mcp_config.json', 'agentic-msme-mcp_server', tmpdir()]]) {
    // Start the server exactly as the shipped configuration does. An installed plugin runs from the user's own folder.
    const { command, args, env } = JSON.parse(readFileSync(join(root, file), 'utf8')).mcpServers[name]
    const client = new Client({ name: 'default-install-check', version: '1.0.0' })
    try {
      await client.connect(new StdioClientTransport({ command: command === 'node' ? process.execPath : command,
        args: args.map(arg => arg.replace('${PLUGIN_ROOT}', pluginRoot).replace('${CLAUDE_PLUGIN_ROOT}', root)), env, cwd }))
      const call = (tool, input = {}) => client.callTool({ name: tool, arguments: input }).then(result => result.structuredContent)
      assert.deepEqual(await call('reference.sources.list'), { sources: [] }, file)
      const answer = await call('reference.records.find', { sourceId: 'XA/financial-reference', key: 'F1' })
      assert.deepEqual([answer.state, answer.reason, answer.rows], ['UNKNOWN', 'source-unknown', []], file)
      assert.equal(answer.demonstration, undefined, file)
      const loan = await call(FINANCE_TOOL_NAME, { principal: 10_000, annualRatePercent: 5, termMonths: 24 })
      assert.equal(loan.baseline.monthlyPayment, 438.7139, file)
    } finally { await client.close() }
  }
})

test('portable skill and MCP/plugin manifests satisfy customization, size, and schema invariants', () => {
  const skillPath = join(root, 'skills/msme-readiness/SKILL.md')
  const skillStat = statSync(skillPath)
  assert.ok(skillStat.size < 8_192)
  const skillText = readFileSync(skillPath, 'utf8')
  const skillLines = skillText.split(/\r?\n/u)
  assert.ok(skillLines.length <= 120)
  const fmMatch = skillText.match(/^---\n([\s\S]*?)\n---\n/u)
  assert.ok(fmMatch, 'SKILL.md must start with YAML frontmatter')
  const fmKeys = fmMatch[1].split('\n').filter(Boolean).map(line => line.split(':')[0].trim())
  assert.deepEqual(fmKeys, ['name', 'description'])
  assert.match(fmMatch[1], /^name:\s*msme-readiness$/mu)
  assert.doesNotMatch(skillText, /\.\.\//u)

  const serverManifest = JSON.parse(readFileSync(join(root, 'packages/agentic-msme-mcp/server.json'), 'utf8'))
  assert.equal(serverManifest.name, 'io.github.huijoohwee/agentic-msme-mcp')
  // The package is private and its registry name is undecided (MRD-Q9); a host runs whatever a named package resolves to.
  assert.equal(serverManifest.packages, undefined, 'declare a registry package only under a name this project controls')
  assert.equal(serverManifest.remotes[0].type, 'streamable-http')
  assert.equal(serverManifest.remotes[0].url, 'http://127.0.0.1:3000/mcp')

  const bundleDir = join(root, 'plugins/agentic-msme-mcp')
  const bundleManifest = JSON.parse(readFileSync(join(bundleDir, 'plugin.json'), 'utf8'))
  assert.equal(bundleManifest.name, 'agentic-msme-mcp')
  assert.ok(existsSync(join( resolve(bundleDir, bundleManifest.skills[0]), 'SKILL.md')))
  const bundleMcp = JSON.parse(readFileSync( resolve(bundleDir, bundleManifest.mcpConfig), 'utf8'))
  assert.ok(bundleMcp.mcpServers['agentic-msme-mcp_server'])

  for (const rel of ['.claude-plugin/plugin.json', '.cursor-plugin/plugin.json', '.mcp.json']) {
    const parsed = JSON.parse(readFileSync(join(root, rel), 'utf8'))
    assert.ok(parsed && typeof parsed === 'object')
  }
})
