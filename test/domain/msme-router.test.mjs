import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { createGatewayMcpServer } from 'agentic-gateway/mcp/server'
import { FINANCE_TOOL_NAME } from '../../packages/agentic-msme-mcp/finance.mjs'
import { JOURNAL_SUMMARY_TOOL, journalLedgerRows } from '../../public/local-first/merchant-journal-core.mjs'
import { PAGES, PLANNING_TOOLS } from '../../public/local-first/planning-catalog.js'
import { projectPlan } from '../../public/local-first/planning-model.js'
import { createPlan } from '../../public/local-first/planning-scenarios.js'
import { WORKSPACE_TOOLS } from '../../public/local-first/workspace-capabilities.js'
import { SME_PACK_TOOLS } from '../../src/local-first/sme-reference-tools.ts'

const at = path => new URL(`../../${path}`, import.meta.url)
const read = path => readFileSync(at(path), 'utf8')
const skillPath = 'skills/msme-router/SKILL.md'
const list = JSON.parse(read('skills/msme-router/references/capabilities.json'))
const runnable = list.jobs.filter(job => job.status !== 'not-built')
const targetsOf = (provider, kinds) => runnable.flatMap(job => job.targets)
  .filter(target => target.provider === provider && kinds.includes(target.kind)).map(target => target.name)

test('the router skill stays portable and is registered in every plugin manifest', () => {
  const text = read(skillPath)
  assert.ok(statSync(at(skillPath)).size < 8_192)
  assert.ok(text.split('\n').length <= 120)
  assert.doesNotMatch(text, /\.\.\//u)
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---\n/u)?.[1] ?? ''
  assert.deepEqual(frontmatter.split('\n').map(line => line.split(':')[0]), ['name', 'description'])
  assert.match(frontmatter, /^name: msme-router$/mu)
  // Open questions belong to whichever skill already guides the owner, so two routers never answer the same one.
  assert.doesNotMatch(frontmatter, /what can you do|where do I start|open requests/iu)
  assert.match(frontmatter, /skip when another installed skill already guides this owner/u)

  assert.ok(JSON.parse(read('plugins/agentic-msme-mcp/plugin.json')).skills.includes('../../skills/msme-router'))
  assert.ok(JSON.parse(read('.cursor-plugin/plugin.json')).skills.includes('skills/msme-router'))
  assert.equal(JSON.parse(read('.claude-plugin/plugin.json')).skills, './skills/')
})

test('every job is complete, and a job that is not built never names a target', () => {
  assert.equal(list.schema, 'commerce/msme-capabilities/v1')
  assert.equal(list.authority, false)
  const ids = list.jobs.map(job => job.id)
  assert.equal(new Set(ids).size, ids.length)
  const phrases = list.jobs.flatMap(job => job.ask).map(phrase => phrase.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ''))
  assert.equal(new Set(phrases).size, phrases.length, 'one phrase must not lead to two jobs')

  for (const job of list.jobs) {
    assert.ok(Object.hasOwn(list.buckets, job.bucket), job.id)
    assert.ok(job.ask.length > 0, job.id)
    if (job.status === 'not-built') {
      assert.deepEqual(Object.keys(job).filter(key => key !== 'nearest'), ['id', 'bucket', 'status', 'ask'], job.id)
      if (job.nearest) assert.ok(runnable.some(other => other.id === job.nearest), `${job.id} points to ${job.nearest}`)
      continue
    }
    assert.ok(['built', 'partial'].includes(job.status), job.id)
    for (const key of ['does', 'limits', 'bring']) assert.ok(job[key]?.trim(), `${job.id}.${key}`)
    assert.ok(job.targets.length > 0, job.id)
    for (const target of job.targets) {
      assert.deepEqual(Object.keys(target), ['provider', 'kind', 'name'], job.id)
      assert.ok(['agentic-commerce-os', 'msme-launch', 'agentic-gateway'].includes(target.provider), job.id)
      assert.ok(['page', 'mcp-tool', 'webmcp-tool', 'command'].includes(target.kind), job.id)
    }
  }
})

test('Commerce and Gateway targets exist', () => {
  const html = read('public/local-first/index.html')
  for (const target of targetsOf('agentic-commerce-os', ['page'])) {
    const [page, query] = target.split('?page=')
    assert.ok(html.includes(`href="${page}"`), target)
    if (query) assert.ok(page === '#vendor-planning' && PAGES.some(item => item.id === query), target)
  }

  const browserTools = new Set([...PLANNING_TOOLS, ...WORKSPACE_TOOLS, JOURNAL_SUMMARY_TOOL].map(tool => tool.name))
  for (const name of targetsOf('agentic-commerce-os', ['webmcp-tool'])) assert.ok(browserTools.has(name), name)
  const serverTools = new Set([...SME_PACK_TOOLS.map(tool => tool.name), FINANCE_TOOL_NAME])
  for (const name of targetsOf('agentic-commerce-os', ['mcp-tool'])) assert.ok(serverTools.has(name), name)

  const gateway = new Set(createGatewayMcpServer({ enableOpenData: true }).listTools().map(tool => tool.name))
  const gatewayTargets = targetsOf('agentic-gateway', ['mcp-tool'])
  assert.ok(gatewayTargets.length > 0)
  for (const name of gatewayTargets) assert.ok(gateway.has(name), name)
})

test('stated limits still match the product', () => {
  const job = id => list.jobs.find(entry => entry.id === id)
  // If journal totals ever start changing the forecast, this fails: update the cash-plan row with that change.
  assert.match(job('cash-plan').limits, /never change the forecast/u)
  const plan = createPlan([], new Date('2027-01-10T00:00:00Z')), forecast = JSON.stringify(projectPlan(plan).map(month => month.data))
  const { rows } = journalLedgerRows({ schema: 'commerce/merchant-journal/v1', settings: [{ id: 'merchant', businessTimeZone: 'UTC' }], drafts: [], reversals: [],
    entries: [{ id: 'entry', kind: 'sale', currency: plan.currency, amountMinor: 2550, businessDate: '2027-01-20' }] },
  { currency: plan.currency, from: '2027-01-01', through: '2027-12-31' })
  assert.equal(rows[0].amount, 25.5)
  assert.equal(JSON.stringify(projectPlan({ ...plan, ledger: rows }).map(month => month.data)), forecast)
  // When a reviewed source ships with the plugin, update the official-figure row.
  assert.match(job('official-figure').limits, /a default install has no figures/u)
})
