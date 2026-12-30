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

/**
 * How to import and call each component, under the name its preview has in registry-previews.js. `module` is the React entry of
 * the first name in that preview's `react`, or of the `default` export, with its `properties`. Other components say how to
 * `apply` their entry.
 */
export const COMPONENT_USAGE = Object.freeze({
  "FloatingPanel": { module: "react/panels", properties: [
    ["header", "ReactNode", "Usually FloatingPanelTabs."],
    ["children", "ReactNode", "The scrolling body."],
    ["panelKind", "'main' | 'floating' | 'bottom'", "Defaults to floating."],
    ["rootPlacement", "'flow' | 'dock' | 'viewport-overlay'", "Defaults to flow."],
    ["minimized / onMinimizedChange", "boolean / callback", "Shows Minimize and Restore."],
    ["onClose", "callback", "Shows Close."],
    ["ariaLabel", "string", "Accessible name."],
    ["selected", "boolean", "Draws the shared selection outline."],
    ["rootStyle / panelStyle", "geometry only", "Position and size. Visuals stay with the system."],
    ["theme", "'system' | 'light' | 'dark'", "Inherits by default."]] },
  "Tabs": { module: "react/panels", properties: [
    ["label", "string", "Accessible name of the tab list."],
    ["activeKey", "string", "The selected tab. The only source of selection."],
    ["onSelect", "(tabKey) => void", "Called by click and arrow keys."],
    ["children", "FloatingPanelTab", "Each takes tabKey, label and an optional icon, disabled or ariaControls."]] },
  "Panel controls": { module: "react/panels", properties: [
    ["actions", "{ search, pin, apply, reset, minimize, restore, close }", "One callback for each control you want shown."],
    ["disabled", "same keys, boolean", "Disables a control in place."],
    ["minimized", "boolean", "Swaps Minimize for Restore."],
    ["pinned", "boolean", "Pressed state of Pin."]] },
  "Editor workspace": { apply: ["Classes ", { code: "agentic-editor-workspace" }, ", ", { code: "agentic-editor-workspace-stage" }, ", ", { code: "agentic-panel-main" }, " and ", { code: "agentic-panel-bottom" }, "."] },
  "Panel sections": { module: "react/panels", properties: [
    ["title", "ReactNode", "Name the group with a noun."],
    ["children", "ReactNode", "Mounted on first expansion, then kept."],
    ["actions", "ReactNode", "Row actions, outside the toggle."],
    ["collapsed / onToggle", "boolean / callback", "Controlled state. Or use defaultCollapsed."],
    ["stickyHeader / stickyOffset", "boolean / length", "Keeps the header in view."],
    ["headingAs", "'h1' to 'h6'", "Heading level from the page outline."]] },
  "Dialog": { module: "react/panels", properties: [
    ["open", "boolean", "Opens as a native modal dialog."],
    ["title", "ReactNode", "Ask the question here."],
    ["onClose", "callback", "Close button and Escape."],
    ["children", "ReactNode", "The body."],
    ["footer", "ReactNode", "DialogActionButton items. Each takes an icon, an optional destructive tone, and its label."]] },
  "Toolbar": { apply: ["Class ", { code: "agentic-toolbar" }, " with ", { code: "agentic-toolbar-item" }, " on each link or button. An icon-only action also takes ", { code: "data-icon-only" }, " and an accessible name. React pages put ", { code: "DesignIcon" }, " or ", { code: "CanvasToolIcon" }, " inside."] },
  "Bottom sheet": { apply: [{ code: "mountBottomSheet(dock, { label, position, onChange })" }, " on an ", { code: "agentic-panel-bottom-dock" }, " element. The three positions exist at 768px or narrower. Wider screens show the same dock as a BottomPanel."] },
  "Form controls": { apply: ["Class ", { code: "agentic-form-controls" }, " on the region styles native fields. ", { code: "agentic-toggle-group" }, " holds buttons with ", { code: "aria-pressed" }, ". ", { code: "agentic-checkbox-group" }, " holds labelled checkboxes."] },
  "Key, type, value rows": { module: "react/ktv", properties: [
    ["rows", "KeyTypeValueRowProps with a stable id", "One row for each value that can be edited alone."],
    ["keyNode", "ReactNode", "A label tied to the control."],
    ["typeNode", "ReactNode", "A type glyph."],
    ["valueNode", "ReactNode", "One control."],
    ["align", "'center' | 'start'", "Use start for a tall value."]] },
  "Dropdown": { module: "react/dropdown", properties: [
    ["children", "option, optgroup", "Native options only."],
    ["value / onValueChange", "string / callback", "Controlled value. Or use defaultValue."],
    ["required, name, form", "native", "Takes part in a form."],
    ["disabled", "boolean", "Native behavior."]] },
  "Hover help": { module: "react/hover", default: "Tooltip", more: [" Render it once to give every native ", { code: "title" }, " on the page the same panel."], properties: [
    ["content", "ReactNode", "Short text. Say what changes when the value changes."],
    ["children", "ReactNode", "The anchor. Or pass anchorElement."],
    ["open", "boolean", "Forces the panel open. By default it follows hover and focus."],
    ["interactive", "boolean", "Lets the pointer enter the panel."],
    ["maxWidthPx", "number", "Caps the width."]] },
  "Usage notes": { module: "react/usage-notes", properties: [
    ["name", "string", "What the note is about."],
    ["content", "string or (string | { code })[]", "Plain text with inline code. No markup."],
    ["points", "[term, text][]", "Labeled guidance under the text."],
    ["usage", "same as content", "How to import or apply the thing."],
    ["properties", "[prop, type, notes][]", "Rows of the API table."]] },
  "Inline editor": { apply: [{ code: "mountInlineEditor(host, { value, label, onInput, onCommit, onCancel })" }, ". Enter commits and Escape cancels. Call ", { code: "destroy()" }, " when editing ends."] },
  "Calendar": { apply: [{ code: "createCalendarNavigator(document, { label, value, max, onSelect })" }, "."] },
  "Transit control": { apply: [{ code: "mountTransitControl(root, { stops, scheduled, onChange })" }, "."] },
  "Color palette": { module: "react/rich-text", more: [" It puts the same palette behind a button."], properties: [
    ["value", "hex string", "The current color."],
    ["onValueChange", "(value) => void", "Called for each change."],
    ["swatches", "string[]", "Your product’s swatches."]] },
  "Markdown editor": { module: "react/rich-text", more: [" It is the command bar alone."], properties: [
    ["value / defaultValue", "string", "The Markdown source is the saved form."],
    ["onValueChange", "(value) => void", "Called on input and on each command."],
    ["onSlashCommand / onVariableCommand", "callback", "Shows those two commands."],
    ["…textarea props", "native", "Rows, name, aria-label and so on."]] },
  "Card grid": { module: "react/dashboard", more: [" It is the page around the grid: title, description, hero, metrics and sections."], properties: [
    ["ariaLabel", "string", "Accessible name of the grid."],
    ["cards", "{ id, title, accent?, eyebrow?, description?, content?, actions? }[]", "Accent is primary, secondary, success, warning, danger, neutral, orange or pink."],
    ["columns", "2 | 3 | 4", "Most columns. The grid drops to fewer by itself."],
    ["headingLevel", "2 | 3 | 4", "From the page outline."]] },
  "Primitives": { module: "react/dashboard", properties: [
    ["kind", "'heading' | 'text' | 'divider' | 'container' | 'disclosure' | 'metric' | 'figure' | 'table' | 'note'", "The role. The rest of the props follow from it."],
    ["level", "1 to 4, or 1 to 6 for a disclosure", "Heading level."],
    ["columns", "2 | 3 | 4", "For container."],
    ["title, open, onToggle", "ReactNode, boolean, callback", "For disclosure."]] },
  "Evidence": { apply: [{ code: "DashboardPrimitive" }, " with kind ", { code: "metric" }, ", ", { code: "figure" }, ", ", { code: "table" }, " or ", { code: "note" }, ". A figure and a table need a ", { code: "source" }, ". A missing metric or cell reads Unknown."] },
  "Range": { apply: [{ code: "createDashboardRange(document, { label, points })" }, ". Each point has a label, open, high, low and close."] },
  "Tree": { module: "react/tree", more: [" It heads a group of trees. Native pages use ", { code: "mountSourceExplorer" }, ", which adds the filter and arrow keys."], properties: [
    ["rows", "{ key, depth }[]", "Every visible row, in order. Ancestor guides come from it."],
    ["selectedKey", "string | null", "Draws the selected guide."],
    ["children", "TreeRow items", "Each holds a TreeDisclosure or TreeFileButton, then a TreeLabel."]] },
  "Collection": { apply: ["Class ", { code: "agentic-collection" }, " on the list and ", { code: "agentic-collection-item" }, " on each entry, with the same ", { code: "data-layout" }, " of ", { code: "list" }, ", ", { code: "card" }, " or ", { code: "grid" }, ". ", { code: "mountCollectionLayoutPicker" }, " adds the selector. React pages use ", { code: "CollectionCardPreview" }, " for a card with a preview frame."] },
  "Media grid": { apply: ["A collection with ", { code: "data-layout=\"grid\"" }, " and ", { code: "data-content=\"media\"" }, ". Set ", { code: "data-emphasis" }, " to ", { code: "strong" }, " or ", { code: "soft" }, ". Call ", { code: "bindCollectionPreviews" }, " for muted clips that play only in view and start paused under reduced motion."] },
  "Data table": { apply: ["Class ", { code: "agentic-table-frame" }, " on the scroll container and ", { code: "data-agentic-table-fit=\"container\"" }, " on the table. ", { code: "createFrozenPanes" }, " pins panes, and ", { code: "createColumnResizeHandle" }, " adds widths. React pages use ", { code: "TableToolbar" }, " and ", { code: "TableColumnHeader" }, "."] },
  "Web app actions": { module: "react/panels", properties: [
    ["action", "'share' | 'export' | 'openFile'", "Picks the icon. Your button supplies the name and the click handler."],
    ["className", "string", "Placement only."]] },
  "Viewer": { module: "react/viewer", properties: [
    ["children", "ReactNode", "The rendered content."],
    ["editable", "boolean", "Set false for read-only."],
    ["editing / onEditingChange", "boolean / callback", "Controlled mode."],
    ["onCommit / onCancel", "callbacks", "You serialize and save."],
    ["activation", "'click' | 'manual'", "How editing starts."]] },
  "Code block": { module: "react/viewer", properties: [
    ["language", "string", "Shown in the header."],
    ["children", "ReactNode", "Code, with your own syntax highlighting."],
    ["actions", "ReactNode", "Such as Copy."],
    ["selector", "{ value, options, onChange }", "Turns the language into a dropdown."],
    ["wrap", "boolean", "Wraps long lines."]] },
  "Map panel": { apply: [{ code: "createMapPanel(document, { title, fitLabel, onFit, credit })" }, ", with ", { code: "createMapMarker" }, " and ", { code: "createMapRouteList" }, ". You bring the map engine."] },
  "Skills and commands": { apply: [{ code: "mountSkillsCommandsReference(host, entries, sourceLabel)" }, "."] },
  "Status tag": { apply: ["Class ", { code: "agentic-status" }, " with ", { code: "data-intent" }, " of ", { code: "neutral" }, ", ", { code: "primary" }, ", ", { code: "info" }, ", ", { code: "success" }, ", ", { code: "warning" }, ", ", { code: "danger" }, " or ", { code: "example" }, "."] },
  "Selection marks": { apply: [{ code: "agentic-selection-outline" }, " for a selected card, ", { code: "agentic-control-selected" }, " for a selected item, and ", { code: "agentic-grid-cell" }, " for cells with roving focus. Pair a reference with its cell through the same ", { code: "data-agentic-reference" }, " of 1, 2 or 3."] },
  "Inline chip": { apply: ["Class ", { code: "agentic-inline-chip" }, " on a link or span, with ", { code: "agentic-inline-chip-label" }, " inside."] },
});

export const REGISTRY_TOOL_DEFINITIONS = Object.freeze([
  Object.freeze({
    name: "design_registry_search",
    title: "Search the design registry",
    description: "Search the local design ownership registry by text, /section, @owner, or #scope. This tool only reads the checked-in registry.",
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
    description: "Read one exact owner, profile, token, catalog record, or section by its stable registry ID.",
    inputSchema: Object.freeze({
      type: "object",
      properties: {
        id: { type: "string", minLength: 1, maxLength: 320 },
        kind: { type: "string", enum: ["owner", "profile", "token", "record", "section"] },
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
const includesTerm = (values, term) => values.some(value => lower(value).includes(term));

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
  return includesTerm([profile.id, manifest.name, manifest.owner, manifest.repository, profile.status,
    ...manifest.scope, ...profile.tokens.flatMap(token => [token.key, token.cssVar, token.type])], term);
}

function tokenMatches(token, query) {
  if (!query.term || query.mode === "owner" || query.mode === "scope") return true;
  return query.mode === "text" && includesTerm([token.key, token.cssVar, token.type], query.term);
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

export function searchRegistry(catalog, profiles, query) {
  const context = validateRegistryContext(catalog, profiles);
  const parsed = parseQuery(query);
  const { registry } = context;
  const owners = registry.owners.filter(owner => ownerMatches(owner, parsed)).map(owner => ({
    ...owner, kind: "owner", id: `owner:${owner.id}`, ownerId: owner.id,
  }));
  const profileRows = [];
  for (const manifest of registry.profiles) {
    const profile = context.profiles.get(manifest.id);
    const tokens = profile.tokens.filter(token => tokenMatches(token, parsed));
    if (profileMatches(profile, manifest, parsed) || (parsed.mode === "text" && tokens.length > 0)) {
      profileRows.push(profileRow(manifest, profile, tokens));
    }
  }
  const records = catalog.records.filter(record => {
    if (parsed.mode === "section") return false;
    if (parsed.mode === "owner") return includesTerm([record.owner], parsed.term);
    return includesTerm([record.id, record.name, record.concern, record.status, record.summary, record.owner], parsed.term);
  }).map(record => ({ ...record, kind: "record", id: `catalog:${record.id}` }));
  const sections = SECTION_ROUTES.filter(route => sectionMatches(route, parsed)).map(route => ({
    ...route, kind: "section", href: `#${route.id}`, id: `section:${route.path}`,
  }));
  return { registryId: registry.registryId, registryRevision: registry.revision, query, mode: parsed.mode,
    results: [...owners, ...profileRows, ...records, ...sections] };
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
  for (const record of catalog.records) rows.push({ ...record, kind: "record", id: `catalog:${record.id}` });
  for (const route of SECTION_ROUTES) rows.push({ ...route, kind: "section", id: `section:${route.path}`, href: `#${route.id}` });
  return rows;
}

export function getRegistryRecord(catalog, profiles, id, kind) {
  if (typeof id !== "string" || !id.length || [...id].length > 320) {
    throw new TypeError("Record ID must be a non-empty string of at most 320 characters");
  }
  if (kind !== undefined && !["owner", "profile", "token", "record", "section"].includes(kind)) {
    throw new TypeError("Record kind is not supported");
  }
  const found = allRecords(catalog, profiles).find(row => row.id === id && (!kind || row.kind === kind));
  if (!found) throw new RangeError(`No ${kind ?? "registry"} record matches ${id}`);
  return found;
}

export function invokeRegistryTool(name, args, context) {
  object(context, "Registry context");
  const { catalog, profiles } = context;
  const loadedProfiles = profiles instanceof Map ? [...profiles.values()] : profiles;
  if (name === SEARCH_TOOL) {
    exactArgs(args, ["query"]);
    return searchRegistry(catalog, loadedProfiles, args.query);
  }
  if (name === GET_TOOL) {
    exactArgs(args, ["id"], ["kind"]);
    return getRegistryRecord(catalog, loadedProfiles, args.id, args.kind);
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
