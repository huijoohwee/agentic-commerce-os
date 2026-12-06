import {
  createInvocationClient,
  DOCS_INVOCATION_ENDPOINT,
  type InvocationCatalogEntry,
  type InvocationCatalogSnapshot,
  type InvocationClient,
} from '../invocation/index.js'
import capabilityMapJson from '../../config/capability-token-map.json' with { type: 'json' }
import {
  coverageFindings,
  readCapabilityMap,
} from '../invocation/capability-map.js'
import { CATALOG_LIMIT } from '../invocation/catalog.js'
import { readSelectionPolicy, type SelectionPolicy } from '../domain/selection-policy.js'
import { isRecord } from '../shared/http.js'
import type { InvocationPinProof } from './agent-registry.js'

const TOKEN_PATTERN = /^[/#@][A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}|[A-Za-z0-9._-]{0,125}:)$/u
const MAXIMUM_PRESENTED_TOKENS = CATALOG_LIMIT
const CAPABILITY_MAP = readCapabilityMap(capabilityMapJson)

type InvocationCatalogCache = Readonly<{
  binding: Fetcher
  bearerToken: string
  client: InvocationClient
  snapshot: InvocationCatalogSnapshot
  priorSourceRevision: string | null
}>

let invocationCatalogCache: InvocationCatalogCache | null = null
let invocationCatalogHydration: Promise<InvocationCatalogCache> | null = null

export async function resolvePinnedInvocations(
  env: CoreEnv,
  tokens: readonly string[],
  options: Readonly<{ refresh?: boolean }> = {},
) {
  const catalog = await pinnedInvocationCatalog(env, options.refresh === true)
  const invocations = tokens.map((token) => {
    if (!TOKEN_PATTERN.test(token)) throw new Error('configured_invocation_tokens_invalid')
    return catalog.snapshot.entries.find((entry) => entry.token === token)
      ?? throwConfiguration('configured_invocation_token_unresolved')
  })
  return Object.freeze({
    ok: true,
    priorSourceRevision: catalog.priorSourceRevision,
    sourceRevision: catalog.snapshot.sourceRevision,
    catalogDigest: catalog.snapshot.catalogDigest,
    routingSchema: catalog.snapshot.routingSchema,
    routingDigest: catalog.snapshot.routingDigest,
    counts: catalog.snapshot.counts,
    invocations: Object.freeze(invocations),
  })
}

export async function resolvePresentedInvocations(env: CoreEnv, tokens: readonly string[]): Promise<unknown> {
  if (tokens.length < 1 || tokens.length > MAXIMUM_PRESENTED_TOKENS) {
    return Object.freeze({ ok: false, code: 'invocation_tokens_malformed' })
  }
  const syntacticallyValid = tokens.filter((token) => TOKEN_PATTERN.test(token))
  let catalog: InvocationCatalogCache | null = null
  if (syntacticallyValid.length > 0) {
    try {
      catalog = await pinnedInvocationCatalog(env, false)
    } catch {
      return Object.freeze({
        ok: false,
        code: 'invocation_catalog_unavailable',
        source: DOCS_INVOCATION_ENDPOINT,
        tokens: Object.freeze([...tokens]),
      })
    }
  }
  const results = tokens.map((token) => {
    const invocation = catalog?.snapshot.entries.find((entry) => entry.token === token) ?? null
    return catalog && invocation
      ? resolvedPresentedInvocation(invocation, catalog)
      : Object.freeze({ ok: false, code: 'invocation_token_unresolved', token })
  })
  return Object.freeze({
    ok: results.every((result) => result.ok),
    priorSourceRevision: catalog?.priorSourceRevision ?? null,
    sourceRevision: catalog?.snapshot.sourceRevision ?? null,
    catalogDigest: catalog?.snapshot.catalogDigest ?? null,
    counts: catalog?.snapshot.counts ?? null,
    results: Object.freeze(results),
    invocations: Object.freeze(results.flatMap((result) => (
      result.ok && 'invocation' in result ? [result.invocation] : []
    ))),
  })
}

export async function authorizeCapabilityAction(env: CoreEnv, capabilityAction: string): Promise<unknown> {
  const entry = CAPABILITY_MAP?.find((candidate) => candidate.capabilityAction === capabilityAction)
  if (!entry) {
    return Object.freeze({ ok: false, code: 'invocation_capability_unmapped', capabilityAction })
  }
  let catalog: InvocationCatalogCache
  try {
    catalog = await pinnedInvocationCatalog(env, false)
  } catch {
    return Object.freeze({
      ok: false,
      code: 'invocation_catalog_unavailable',
      capabilityAction,
      source: DOCS_INVOCATION_ENDPOINT,
    })
  }
  const findings = coverageFindings(Object.freeze([entry]), catalog.snapshot)
  if (findings.length > 0) {
    return Object.freeze({
      ok: false,
      code: 'invocation_capability_upstream_coverage_missing',
      capabilityAction,
      source: DOCS_INVOCATION_ENDPOINT,
      sourceRevision: catalog.snapshot.sourceRevision,
      findings,
    })
  }
  return Object.freeze({
    ok: true,
    capabilityAction,
    commandToken: entry.commandToken,
    semanticTokens: entry.semanticTokens,
    bindingTokens: entry.bindingTokens,
    mcpTool: entry.mcpTool,
    priorSourceRevision: catalog.priorSourceRevision,
    sourceRevision: catalog.snapshot.sourceRevision,
    catalogDigest: catalog.snapshot.catalogDigest,
    counts: catalog.snapshot.counts,
  })
}

export function configuredTokens(env: CoreEnv): readonly string[] {
  return readTokenArray(JSON.parse(env.ACOS_REQUIRED_TOKENS_JSON) as unknown)
    ?? throwConfiguration('configured_invocation_tokens_invalid')
}

export function configuredInvocationProof(env: CoreEnv): InvocationPinProof {
  const counts = JSON.parse(env.ACOS_CATALOG_COUNTS_JSON) as unknown
  if (!isRecord(counts)) throw new Error('invocation_catalog_pin_mismatch')
  return Object.freeze({
    sourceRevision: env.ACOS_SOURCE_REVISION,
    catalogDigest: env.ACOS_CATALOG_DIGEST,
    routingSchema: env.ACOS_ROUTING_SCHEMA,
    routingDigest: env.ACOS_ROUTING_DIGEST,
    counts: Object.freeze({ command: Number(counts.command), semantic: Number(counts.semantic), binding: Number(counts.binding) }),
    requiredTokens: configuredTokens(env),
  })
}

export function invocationProofFromResolution(
  resolution: Awaited<ReturnType<typeof resolvePinnedInvocations>>,
  requiredTokens: readonly string[],
): InvocationPinProof {
  if (JSON.stringify(resolution.invocations.map(({ token }) => token)) !== JSON.stringify(requiredTokens)) {
    throw new Error('invocation_catalog_pin_mismatch')
  }
  return Object.freeze({
    sourceRevision: resolution.sourceRevision,
    catalogDigest: resolution.catalogDigest,
    routingSchema: resolution.routingSchema,
    routingDigest: resolution.routingDigest,
    counts: Object.freeze({ ...resolution.counts }),
    requiredTokens: Object.freeze([...requiredTokens]),
  })
}

export function readSelectionPolicyFromEnv(env: CoreEnv): SelectionPolicy | null {
  try {
    return readSelectionPolicy(JSON.parse(env.AG_SELECTION_POLICY_JSON) as unknown)
  } catch {
    return null
  }
}

export function readTokenArray(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > CATALOG_LIMIT) return null
  const tokens = value.filter((entry): entry is string => typeof entry === 'string')
  if (tokens.length !== value.length
    || new Set(tokens).size !== tokens.length
    || tokens.some((token) => !TOKEN_PATTERN.test(token))) return null
  return Object.freeze(tokens)
}

export async function capabilityCoverage(env: CoreEnv): Promise<unknown> {
  if (!CAPABILITY_MAP) {
    return Object.freeze({ ok: false, code: 'invocation_capability_map_invalid' })
  }
  const catalog = await pinnedInvocationCatalog(env, false)
  const findings = coverageFindings(CAPABILITY_MAP, catalog.snapshot)
  return Object.freeze({
    ok: findings.length === 0,
    source: DOCS_INVOCATION_ENDPOINT,
    sourceRevision: catalog.snapshot.sourceRevision,
    actionCount: CAPABILITY_MAP.length,
    findings,
  })
}

function assertPinnedSnapshot(env: CoreEnv, snapshot: InvocationCatalogSnapshot): void {
  const expectedCounts = JSON.parse(env.ACOS_CATALOG_COUNTS_JSON) as unknown
  if (snapshot.sourceRevision !== env.ACOS_SOURCE_REVISION
    || snapshot.catalogDigest !== env.ACOS_CATALOG_DIGEST
    || snapshot.routingSchema !== env.ACOS_ROUTING_SCHEMA
    || snapshot.routingDigest !== env.ACOS_ROUTING_DIGEST
    || JSON.stringify(snapshot.counts) !== JSON.stringify(expectedCounts)) throw new Error('invocation_catalog_pin_mismatch')
}

async function pinnedInvocationCatalog(env: CoreEnv, refresh: boolean): Promise<InvocationCatalogCache> {
  const current = invocationCatalogCache?.binding === env.DOCS_MCP
    && invocationCatalogCache.bearerToken === env.DISCOVERY_PROVIDER_BEARER_TOKEN
    ? invocationCatalogCache
    : null
  if (current && !refresh) return current
  if (invocationCatalogHydration) return invocationCatalogHydration
  const client = current?.client
    ?? createInvocationClient({
      endpoint: DOCS_INVOCATION_ENDPOINT,
      fetcher: env.DOCS_MCP,
      bearerToken: env.DISCOVERY_PROVIDER_BEARER_TOKEN,
    })
  invocationCatalogHydration = (async () => {
    const snapshot = current
      ? await client.refresh({ signal: AbortSignal.timeout(10_000) })
      : await client.hydrate({ signal: AbortSignal.timeout(10_000) })
    assertPinnedSnapshot(env, snapshot)
    const priorSourceRevision = current && current.snapshot.sourceRevision !== snapshot.sourceRevision
      ? current.snapshot.sourceRevision
      : current?.priorSourceRevision ?? null
    const next = Object.freeze({
      binding: env.DOCS_MCP,
      bearerToken: env.DISCOVERY_PROVIDER_BEARER_TOKEN,
      client,
      snapshot,
      priorSourceRevision,
    })
    invocationCatalogCache = next
    return next
  })().catch(async (error) => {
    invocationCatalogCache = null
    await client.close({ signal: AbortSignal.timeout(1_000) })
    throw error
  }).finally(() => {
    invocationCatalogHydration = null
  })
  return invocationCatalogHydration
}

function resolvedPresentedInvocation(
  invocation: InvocationCatalogEntry,
  catalog: InvocationCatalogCache,
): Readonly<Record<string, unknown> & { ok: true; invocation: InvocationCatalogEntry }> {
  return Object.freeze({
    ok: true,
    token: invocation.token,
    invocation,
    priorSourceRevision: catalog.priorSourceRevision,
    sourceRevision: catalog.snapshot.sourceRevision,
    catalogDigest: catalog.snapshot.catalogDigest,
    counts: catalog.snapshot.counts,
  })
}

function throwConfiguration(message: string): never {
  throw new Error(message)
}
