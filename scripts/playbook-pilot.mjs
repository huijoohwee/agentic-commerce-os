import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { loadPlaybook } from '../src/domain/playbook-pack.ts'
import { createDecisionJournal, recordDecision } from '../src/domain/playbook-record.ts'
import { playbookOperations, readCapabilityMap } from '../src/invocation/capability-map.ts'
import { canonicalJson, sha256Hex } from '../src/shared/digest.ts'

const usage = 'node scripts/playbook-pilot.mjs [--requested-hours H] [--maximum-hours H]'

function parseHours(value, option) {
  const hours = Number(value)
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value) || !Number.isFinite(hours)) {
    throw new Error(`--${option} must be a non-negative number of hours`)
  }
  return hours
}

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
}

async function run() {
  const { values } = parseArgs({
    options: {
      'requested-hours': { type: 'string', default: '2' },
      'maximum-hours': { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) {
    console.log(usage)
    console.log('The sample request is two hours. Omit --maximum-hours to leave the seller limit unset.')
    return
  }

  const hours = parseHours(values['requested-hours'], 'requested-hours')
  const maximumInput = values['maximum-hours']
  const maximum = maximumInput === undefined ? null : {
    value: parseHours(maximumInput, 'maximum-hours'),
    source: 'pilot-input',
  }
  const fixture = readJson('../test/fixtures/playbook/services.json')
  const capabilityMap = readCapabilityMap(readJson('../config/capability-token-map.json'))
  if (!capabilityMap) throw new Error('Commerce capability map is invalid')
  const operations = playbookOperations(capabilityMap)
  const operation = 'commerce.offer.select'
  const bound = fixture.rules.find(rule => rule.kind === 'bound' && rule.operations.includes(operation))
  if (bound?.parameters.field?.value !== 'hours') throw new Error('Services fixture is missing its hours rule')

  // Derive a local pack for the one question the seller is trying to answer.
  const draft = {
    ...fixture,
    identity: { ...fixture.identity, id: 'services-pilot' },
    plays: [],
    rules: [{
      ...bound,
      operations: [operation],
      parameters: {
        ...bound.parameters,
        minimum: { value: 0, source: 'pilot-hours-domain' },
        maximum,
      },
    }],
    approvals: [],
    halts: [],
  }
  draft.identity.revision = await sha256Hex(canonicalJson(draft))
  const pack = loadPlaybook(JSON.stringify(draft), operations, { maxBytes: 16_000, maxRules: 1 })
  const nowMs = Date.parse(pack.identity.asOf)
  const sessionDigest = await sha256Hex('commerce-playbook-pilot/' + pack.identity.asOf)
  const journal = createDecisionJournal(1)
  const payload = { hours }
  const record = await recordDecision({
    operations,
    pack: () => pack,
    nowMs: () => nowMs,
    principal: () => 'agent',
    sessionDigest: () => sessionDigest,
    facts: (context, request) => ({
      operationDigest: context.operationDigest,
      sessionDigest: context.sessionDigest,
      observedAtMs: nowMs,
      validUntilMs: nowMs,
      numbers: { hours: request.hours },
    }),
    append: journal.append,
  }, { operation, phase: 'stage', payload, native: null })

  console.error(`Sample request: ${hours} h. Seller maximum: ${maximum ? maximum.value + ' h' : 'unset'}. Result: ${record.decision.outcome}.`)
  console.log(JSON.stringify({ sample: true, request: payload, pack, record }, null, 2))
}

try {
  await run()
} catch (error) {
  console.error(error.message)
  console.error(usage)
  process.exitCode = 1
}
