import { COMPONENT_RECORDS } from "./component-catalog.js";
import { buildTokenCatalog, createTokenReader, TOKEN_CATEGORIES, TOKEN_THEMES } from "./token-catalog.js";

// One owner for section identity and order. The page navigation, search and agent tools all read this list.
export const SECTION_ROUTES = Object.freeze([
  { id: "overview", path: "/overview", label: "Overview" },
  { id: "colors", path: "/colors", label: "Colors" },
  { id: "typography", path: "/typography", label: "Typography" },
  { id: "spacing", path: "/spacing", label: "Spacing" },
  { id: "corner-radius", path: "/corner-radius", label: "Corner radius" },
  { id: "shadows", path: "/shadows", label: "Shadows" },
  { id: "sizing", path: "/sizing", label: "Sizing" },
  { id: "layout", path: "/layout", label: "Layout" },
  { id: "layering", path: "/layering", label: "Layering" },
  { id: "motion", path: "/motion", label: "Motion values" },
  { id: "borders", path: "/borders", label: "Borders" },
  { id: "components", path: "/components", label: "Components" },
  { id: "assets", path: "/assets", label: "Assets" },
  { id: "tokens", path: "/tokens", label: "Token owners" },
]);

const RECORD_KINDS = Object.freeze(["owner", "profile", "token", "component", "record", "section"]);
export const REGISTRY_TOOL_DEFINITIONS = Object.freeze([
  Object.freeze({
    name: "design_registry_search",
    title: "Search the design registry",
    description: "Search the local design registry by text, /section, @owner, or #scope. Text also finds a shared component by a common name, such as toast or accordion, and returns how to use it. When no record holds the exact phrase, it matches every word, so “focus ring” finds tokens. Search before building one. This tool only reads the checked-in registry.",
    inputSchema: Object.freeze({
      type: "object",
      properties: { query: { type: "string", maxLength: 160, description: "Text, /section, @owner, or #scope." } },
      required: ["query"],
      additionalProperties: false,
    }),
    annotations: Object.freeze({ readOnlyHint: true }),
  }),
  Object.freeze({
    name: "design_registry_get",
    title: "Get a design registry record",
    description: "Read one exact owner, profile, token, component, catalog record, or section by its stable registry ID. A token section, such as section:/colors, lists each token with the value every theme uses; section:/components lists every component.",
    inputSchema: Object.freeze({
      type: "object",
      properties: {
        id: { type: "string", minLength: 1, maxLength: 320 },
        kind: { type: "string", enum: RECORD_KINDS },
      },
      required: ["id"],
      additionalProperties: false,
    }),
    annotations: Object.freeze({ readOnlyHint: true }),
  }),
]);

const SEARCH_TOOL = REGISTRY_TOOL_DEFINITIONS[0].name;
const GET_TOOL = REGISTRY_TOOL_DEFINITIONS[1].name;
const MAX_QUERY_CODE_POINTS = 160;
const lower = value => String(value ?? "").toLocaleLowerCase();
/** A phrase must appear as written. A list of words must all appear somewhere in the same record. */
const includesTerm = (values, term) => Array.isArray(term)
  ? term.every(word => includesTerm(values, word))
  : values.some(value => lower(value).includes(term));

function object(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  return value;
}

function exactArgs(value, required, optional = []) {
  object(value, "Tool arguments");
  const allowed = new Set([...required, ...optional]);
  if (Object.keys(value).some(key => !allowed.has(key)) || required.some(key => !Object.hasOwn(value, key))) {
    throw new TypeError("Tool arguments do not match the declared input schema");
  }
}

function validateOwnerInventory(owners) {
  const ownerIds = new Set();
  const ownerRepositories = new Set();
  for (const owner of owners) {
    if (!owner || typeof owner.id !== "string" || ownerIds.has(owner.id)
      || typeof owner.repository !== "string" || ownerRepositories.has(owner.repository)
      || !Array.isArray(owner.scopes) || !Array.isArray(owner.sources)) {
      throw new TypeError("Registry owner inventory is incomplete or duplicated");
    }
    ownerIds.add(owner.id);
    ownerRepositories.add(owner.repository);
  }
}

export function validateRegistryContext(catalog, profiles) {
  object(catalog, "Catalog");
  const registry = object(catalog.registry, "Registry");
  if (catalog.catalogId !== "agentic-design-system"
    || registry.schema !== "agentic-design-system/owner-registry/v1"
    || registry.registryId !== "agentic-design-system"
    || !/^\d+\.\d+\.\d+$/u.test(registry.revision ?? "")
    || !Array.isArray(registry.owners) || !Array.isArray(registry.profiles)
    || !Array.isArray(profiles) || profiles.length !== registry.profiles.length
    || profiles.length < 1 || profiles.length > 12 || !Array.isArray(catalog.records)) {
    throw new TypeError("Registry context identity is incomplete");
  }
  validateOwnerInventory(registry.owners);
  const profileIds = new Set();
  const loadedProfiles = new Map();
  const globalKeys = new Set();
  const globalVariables = new Set();
  for (let index = 0; index < registry.profiles.length; index += 1) {
    const manifest = registry.profiles[index];
    const profile = object(profiles[index], "Profile");
    if (!manifest || typeof manifest.id !== "string" || profileIds.has(manifest.id)
      || manifest.status !== "candidate" || !Array.isArray(manifest.scope)
      || !Array.isArray(manifest.consumerPins) || profile.id !== manifest.id
      || profile.status !== "candidate"
      || (profile.schema !== `agentic-design-system/${manifest.id}-profile/v1`
        && !(manifest.id === "base" && profile.schema === "agentic-design-system/base-profile/v2"))
      || !Array.isArray(profile.tokens) || profile.tokens.length > 256) {
      throw new TypeError("Candidate profile inventory is incomplete or duplicated");
    }
    profileIds.add(manifest.id);
    const localKeys = new Set();
    const localVariables = new Set();
    for (const token of profile.tokens) {
      if (!token || typeof token.key !== "string" || typeof token.cssVar !== "string"
        || localKeys.has(token.key) || localVariables.has(token.cssVar)
        || globalKeys.has(`${manifest.id}:${token.key}`) || globalVariables.has(token.cssVar)) {
        throw new TypeError("Candidate token keys and CSS variables must be globally unique");
      }
      localKeys.add(token.key);
      localVariables.add(token.cssVar);
      globalKeys.add(`${manifest.id}:${token.key}`);
      globalVariables.add(token.cssVar);
    }
    loadedProfiles.set(manifest.id, profile);
  }
  const sectionIds = new Set();
  const sectionPaths = new Set();
  for (const route of SECTION_ROUTES) {
    if (!route.id || !/^\/[a-z0-9-]+$/u.test(route.path) || !route.label
      || sectionIds.has(route.id) || sectionPaths.has(route.path)) {
      throw new TypeError("Section navigation contains a duplicate or invalid route");
    }
    sectionIds.add(route.id);
    sectionPaths.add(route.path);
  }
  return { catalog, registry, profiles: loadedProfiles };
}

function parseQuery(query) {
  if (typeof query !== "string" || [...query].length > MAX_QUERY_CODE_POINTS) {
    throw new TypeError(`Search query must be a string of at most ${MAX_QUERY_CODE_POINTS} characters`);
  }
  const value = query.trim();
  if (value.startsWith("//")) throw new TypeError("Section queries must use a local /section path");
  const mode = value.startsWith("/") ? "section" : value.startsWith("@") ? "owner" : value.startsWith("#") ? "scope" : "text";
  const rawTerm = mode === "text" ? value : value.slice(1);
  const term = mode === "section" ? rawTerm.replace(/\/+$/u, "").toLocaleLowerCase() : lower(rawTerm);
  return { value, mode, term };
}

function ownerMatches(owner, { mode, term }) {
  if (mode === "section") return false;
  if (!term) return true;
  if (mode === "owner") return includesTerm([owner.id, owner.name, owner.repository], term);
  if (mode === "scope") return includesTerm(owner.scopes, term);
  return includesTerm([owner.id, owner.name, owner.repository, owner.role, ...owner.scopes,
    ...owner.sources.flatMap(source => [source.path, source.digest])], term);
}

function profileMatches(profile, manifest, { mode, term }) {
  if (mode === "section") return false;
  if (!term) return true;
  if (mode === "owner") return includesTerm([manifest.owner, manifest.repository, profile.scope?.repository ?? "",
    ...(manifest.consumerPins ?? []).map(pin => pin.repository)], term);
  if (mode === "scope") return includesTerm(manifest.scope, term);
  if (Array.isArray(term)) return false; // Words spread over different tokens describe no profile; its tokens match on their own.
  return includesTerm([profile.id, manifest.name, manifest.owner, manifest.repository, profile.status,
    ...manifest.scope, ...profile.tokens.flatMap(token => [token.key, token.cssVar, token.type])], term);
}

function tokenMatches(token, query, reader) {
  if (!query.term || query.mode === "owner" || query.mode === "scope") return true;
  const category = reader && TOKEN_CATEGORIES.find(({ id }) => id === reader.category(token));
  return query.mode === "text" && includesTerm([token.key, token.cssVar, token.type,
    ...(category ? [category.id, category.names] : [])], query.term);
}

/** Components belong to this system alone, so an owner or scope query leaves them out. */
function componentMatches(component, { mode, term }) {
  return mode === "text" && includesTerm([component.name, component.note, component.entry, component.group,
    ...component.react, ...component.terms, ...Object.values(component.guide)], term);
}

function sectionMatches(route, query) {
  if (query.mode === "section") return !query.term || route.path.slice(1).startsWith(query.term);
  return Boolean(query.term && query.mode === "text" && includesTerm([route.path, route.label, route.id], query.term));
}

function profileRow(manifest, profile, tokens) {
  return {
    ...manifest,
    kind: "profile",
    id: `profile:${manifest.id}`,
    tokenCount: profile.tokens.length,
    tokens: tokens.map(token => ({
      ...token,
      kind: "token",
      profileId: manifest.id,
      canonicalKey: `${manifest.id}:${token.key}`,
      id: `token:${manifest.id}:${token.key}`,
    })),
  };
}

function findRecords(catalog, context, parsed) {
  const { registry } = context;
  const reader = Array.isArray(parsed.term) && createTokenReader([...context.profiles.values()]);
  const owners = registry.owners.filter(owner => ownerMatches(owner, parsed)).map(owner => ({
    ...owner, kind: "owner", id: `owner:${owner.id}`, ownerId: owner.id,
  }));
  const profileRows = [];
  for (const manifest of registry.profiles) {
    const profile = context.profiles.get(manifest.id);
    const tokens = profile.tokens.filter(token => tokenMatches(token, parsed, reader));
    if (profileMatches(profile, manifest, parsed) || (parsed.mode === "text" && tokens.length > 0)) {
      profileRows.push(profileRow(manifest, profile, tokens));
    }
  }
  const records = catalog.records.filter(record => {
    if (parsed.mode === "section") return false;
    if (parsed.mode === "owner") return includesTerm([record.owner], parsed.term);
    return includesTerm([record.id, record.name, record.concern, record.status, record.summary, record.owner], parsed.term);
  }).map(record => ({ ...record, kind: "record", id: `catalog:${record.id}` }));
  const components = COMPONENT_RECORDS.filter(component => componentMatches(component, parsed));
  const sections = SECTION_ROUTES.filter(route => sectionMatches(route, parsed)).map(route => ({
    ...route, kind: "section", href: `#${route.id}`, id: `section:${route.path}`,
  }));
  return [...owners, ...profileRows, ...components, ...records, ...sections];
}

export function searchRegistry(catalog, profiles, query) {
  const context = validateRegistryContext(catalog, profiles);
  const parsed = parseQuery(query);
  let results = findRecords(catalog, context, parsed);
  const words = parsed.mode === "text" ? parsed.term.split(/[^\p{L}\p{N}]+/u).filter(Boolean) : [];
  if (!results.length && words.length > 1) results = findRecords(catalog, context, { ...parsed, term: words });
  return { registryId: context.registry.registryId, registryRevision: context.registry.revision, query, mode: parsed.mode, results };
}

function allRecords(catalog, profiles) {
  const context = validateRegistryContext(catalog, profiles);
  const { registry } = context;
  const rows = registry.owners.map(owner => ({ ...owner, kind: "owner", id: `owner:${owner.id}`, ownerId: owner.id }));
  for (const manifest of registry.profiles) {
    const profile = context.profiles.get(manifest.id);
    rows.push({ ...manifest, kind: "profile", id: `profile:${manifest.id}`, tokens: profile.tokens });
    for (const token of profile.tokens) rows.push({ ...token, kind: "token", profileId: manifest.id,
      canonicalKey: `${manifest.id}:${token.key}`, id: `token:${manifest.id}:${token.key}` });
  }
  rows.push(...COMPONENT_RECORDS);
  for (const record of catalog.records) rows.push({ ...record, kind: "record", id: `catalog:${record.id}` });
  for (const route of SECTION_ROUTES) rows.push({ ...route, kind: "section", id: `section:${route.path}`, href: `#${route.id}` });
  return rows;
}

/** What a section holds, so one read answers which tokens exist and what each theme uses. */
function sectionContents(id, profiles, bindings) {
  if (id === "components") return { components: COMPONENT_RECORDS.map(({ id: component, name, group, entry, react }) => ({ id: component, name, group, entry, react })) };
  const { reader, sections } = buildTokenCatalog(profiles, bindings);
  const section = sections.find(item => item.id === id);
  return section && { note: section.note, tokens: section.groups.flatMap(group => group.tokens.map(token => {
    const values = TOKEN_THEMES.map(theme => [theme.id, reader.resolve(token, theme.id)]);
    return { id: token.id, cssVar: token.cssVar, ...(new Set(values.map(([, value]) => value)).size > 1 ? Object.fromEntries(values) : { value: values[0][1] }) };
  })) };
}

export function getRegistryRecord(catalog, profiles, id, kind, bindings) {
  if (typeof id !== "string" || !id.length || [...id].length > 320) {
    throw new TypeError("Record ID must be a non-empty string of at most 320 characters");
  }
  if (kind !== undefined && !RECORD_KINDS.includes(kind)) {
    throw new TypeError("Record kind is not supported");
  }
  const found = allRecords(catalog, profiles).find(row => row.id === id && (!kind || row.kind === kind));
  if (!found) throw new RangeError(`No ${kind ?? "registry"} record matches ${id}`);
  return found.kind === "section" ? { ...found, ...sectionContents(found.path.slice(1), profiles, bindings) } : found;
}

export function invokeRegistryTool(name, args, context) {
  object(context, "Registry context");
  const { catalog, profiles, bindings } = context;
  const loadedProfiles = profiles instanceof Map ? [...profiles.values()] : profiles;
  if (name === SEARCH_TOOL) {
    exactArgs(args, ["query"]);
    const found = searchRegistry(catalog, loadedProfiles, args.query);
    // Rights evidence is long and rarely needed to choose a part. Reading the exact profile returns it.
    return { ...found, results: found.results.map(({ permissionEvidence, licenseEvidence, consumerPins, ...row }) => row) };
  }
  if (name === GET_TOOL) {
    exactArgs(args, ["id"], ["kind"]);
    return getRegistryRecord(catalog, loadedProfiles, args.id, args.kind, bindings);
  }
  throw new RangeError(`Unknown design registry tool: ${String(name)}`);
}

export async function registerWebMcpTools(modelContext, context) {
  if (!modelContext || typeof modelContext.registerTool !== "function") return { supported: false, names: [] };
  const names = [];
  for (const definition of REGISTRY_TOOL_DEFINITIONS) {
    await modelContext.registerTool({
      ...definition,
      execute: async args => JSON.stringify(invokeRegistryTool(definition.name, args, context)),
    });
    names.push(definition.name);
  }
  return { supported: true, names };
}
