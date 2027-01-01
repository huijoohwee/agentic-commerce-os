import { createUsageNotes } from "./usage-notes.js";
import { mountFloatingPanel } from "./floating-panel.js";
import { installHoverLabels } from "./hover.js";
import { installPanelSections } from "./panel-section.js";
import { rgbToHex } from "./color.js";
import { COMPONENT_RECORDS } from "./component-catalog.js";
import { COMPONENT_GROUPS, el, mountPreview } from "./registry-previews.js";
import { registerWebMcpTools, searchRegistry, SECTION_ROUTES, validateRegistryContext } from "./registry-query.js";
import { buildTokenCatalog, TOKEN_THEMES } from "./token-catalog.js";
import { createDesignIcon, hydrateDesignIcons, hydratePanelControls } from "./toolbar-icons.js";

const $ = selector => document.querySelector(selector);
const catalogUrl = new URL("./catalog.json", location.href);
const navigation = $("#catalog-navigation");
const search = $("#catalog-search");
const searchStatus = $("#search-status");
const empty = $("#catalog-empty");
const icons = Object.freeze({ overview: "FileText", colors: "Palette", typography: "Type", spacing: "SlidersHorizontal",
  "corner-radius": "Square", shadows: "Copy", borders: "LayoutGrid", sizing: "Maximize2", layout: "Table", layering: "Rows3",
  motion: "Play", components: "Cuboid", assets: "ImageIcon", tokens: "GitBranch" });
let registry = null;

function exactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join(",") !== [...keys].sort().join(",")) throw new TypeError(`${label} fields are invalid`);
}

function assertCatalog(catalog) {
  exactKeys(catalog, ["$schema", "catalogId", "schemaVersion", "release", "requestedPath", "records", "registry", "iconLibrary"], "Catalog");
  exactKeys(catalog.release, ["version", "status", "sourceRevision", "manifestDigest", "predecessor"], "Release");
  if (catalog.$schema !== "./catalog.schema.json" || catalog.catalogId !== "agentic-design-system"
    || catalog.release.status !== "draft" || catalog.requestedPath !== "/agentic-design-system/"
    || !Array.isArray(catalog.records) || catalog.records.length !== 0
    || !Array.isArray(catalog.registry?.profiles) || catalog.registry.profiles.length !== 4) {
    throw new TypeError("The local catalog is incomplete or is not a draft");
  }
}

/* Tables share one shape: a name column, then one column for each view. */
function table(label, columns, rows) {
  return el("div", { className: "agentic-table-frame", tabIndex: 0, role: "region", ariaLabel: label },
    el("table", { className: "registry-table" },
      el("thead", {}, el("tr", {}, ...columns.map(column => el("th", { scope: "col" }, column)))),
      el("tbody", {}, ...rows)));
}

function row(name, cells, searchText = "") {
  const node = el("tr", {}, el("th", { scope: "row" }, ...[name].flat()), ...cells.map(cell => el("td", {}, ...[cell].flat())));
  node.dataset.search = searchText.toLocaleLowerCase();
  return node;
}

/** Annotation tools can name a region: every section, group, token, component and icon carries one stable target. */
const targetName = (...parts) => parts.map(part => part.toLocaleLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "")).join(".");
function target(node, ...parts) {
  node.dataset.selectionTarget = targetName(...parts);
  return node;
}

function group(section, label, content) {
  return target(el("section", { className: "registry-group", ariaLabel: `${label}, ${section}` }, el("h3", {}, label), content), section, label);
}

function copyButton(label, value, ...children) {
  const button = el("button", { type: "button", className: "registry-copy", title: `Copy ${value}` }, ...children, label);
  button.dataset.copy = value;
  return button;
}

/** Read the theme adapter's own rule, so its mapping is never copied into this page. */
function themeBindings() {
  const imports = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]).filter(rule => rule.styleSheet);
  const adapter = imports.find(rule => rule.href.endsWith("graph-theme.css")).styleSheet.cssRules[0].style;
  return new Map([...adapter].filter(name => name.startsWith("--")).map(name => [name, adapter.getPropertyValue(name).trim()]));
}

/** Read which shared classes use each variable from the loaded stylesheets, so usage notes cannot go stale. */
function tokenUses() {
  const uses = new Map();
  const visit = rules => {
    for (const rule of rules) {
      if (rule.styleSheet) visit(rule.styleSheet.cssRules);
      if (rule.cssRules) visit(rule.cssRules);
      const classes = rule.selectorText?.match(/\.agentic-[\w-]+/gu);
      if (!classes) continue;
      for (const [, variable] of rule.style.cssText.matchAll(/var\((--[\w-]+)/gu)) {
        if (!uses.has(variable)) uses.set(variable, new Set());
        for (const name of classes) uses.get(variable).add(name);
      }
    }
  };
  for (const sheet of document.styleSheets) visit(sheet.cssRules);
  return uses;
}

function usage(token, uses) {
  const names = [...uses.get(token.cssVar) ?? []], shown = names.slice(0, 4).join(", ");
  if (!names.length) return "No shared class on this page reads it directly.";
  return `Used by ${shown}${names.length > 4 ? ` and ${names.length - 4} more` : ""}.`;
}

/* Token views */
const profileOrder = ["shared-ui", "graph", "base", "commerce"];
const isLightOnly = profileId => profileId === "commerce";

/** Show a value the way a design tool does: a left part, and an optional quiet unit or opacity on the right. */
function chip([value, detail], ...before) {
  const node = el("span", { className: "agentic-icon-badge registry-value" }, ...before, el("code", {}, value));
  if (detail) node.append(el("small", {}, detail));
  return node;
}

const isReference = (value, catalog) => Boolean(catalog.reader.get(`--${value}`));
function splitUnit(value) {
  const match = /^(-?[\d.]+)(px|rem|em|ms|s|vw|vh|%)$/u.exec(value);
  return match ? [match[1], match[2]] : [value];
}

const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
function hex(value) {
  const alpha = /^(?:rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+%?)|[\w-]+\([^/]+\/\s*([\d.]+%?))\s*\)$/u.exec(value);
  const amount = alpha?.[1] ?? alpha?.[2];
  pixel.canvas.width = pixel.canvas.height = 1;
  pixel.fillStyle = amount ? value.replace(/\s*[,/]\s*[\d.]+%?\s*\)$/u, ")").replace(/^rgba/u, "rgb") : value;
  pixel.fillRect(0, 0, 1, 1);
  const [red, green, blue] = pixel.getImageData(0, 0, 1, 1).data;
  return [rgbToHex([red, green, blue]).toUpperCase(), amount ? amount.endsWith("%") ? amount : `${Math.round(Number(amount) * 100)}%` : ""];
}

function swatch(value, theme) {
  const node = el("span", { className: "agentic-color-swatch registry-swatch", ariaHidden: "true" }, el("span"));
  node.style.colorScheme = theme === "light" ? "light" : "dark";
  // A see-through color shows its solid hue on the left and its real opacity on the right.
  const [solid, opacity] = hex(value);
  if (opacity) node.firstChild.style.backgroundImage = `linear-gradient(90deg, ${solid} 50%, ${value} 50%)`;
  else node.firstChild.style.backgroundColor = value;
  return node;
}

function colorChip(token, theme, catalog) {
  const resolved = catalog.reader.resolve(token, theme), shown = catalog.reader.describe(token, theme);
  const color = /^\d+,/u.test(resolved) ? `rgb(${resolved})` : resolved;
  const node = chip(isReference(shown, catalog) || color !== resolved ? [shown] : hex(color), swatch(color, theme));
  node.title = resolved;
  return node;
}

function shadowChip(token, theme, catalog) {
  const resolved = catalog.reader.resolve(token, theme), shown = catalog.reader.describe(token, theme);
  const parts = /^(\S+)\s+(\S+)\s+(\S+)\s+(rgba?\(.+\))$/u.exec(resolved);
  const node = isReference(shown, catalog) ? chip([shown]) : !parts ? chip([shown === "none" ? "None" : shown])
    : chip([`${parseFloat(parts[1])}, ${parseFloat(parts[2])} · ${parts[3]}`, hex(parts[4])[1]], swatch(parts[4], theme));
  node.title = resolved;
  return node;
}

function perTheme(token, profileId, render) {
  return TOKEN_THEMES.map(({ id }) => isLightOnly(profileId) && id !== "light"
    ? el("span", { className: "registry-muted" }, "Light only") : render(id));
}

const valueChip = (token, { reader }) => chip(splitUnit(reader.describe(token, "light")));
function withSpecimen(style) {
  return { columns: ["Value", "Preview"], cells(token, profileId, catalog) {
    const node = el("span", { ariaHidden: "true" });
    style(node, token, catalog.reader.resolve(token, "light"));
    return [valueChip(token, catalog), node];
  } };
}

const bar = (node, token, value) => {
  node.className = "registry-bar";
  if (/^[\d.]+$/u.test(value)) node.hidden = true;
  else node.style.inlineSize = value.split(" ").at(-1);
};
const tokenViews = {
  colors: { columns: TOKEN_THEMES.map(theme => theme.label),
    cells: (token, profileId, catalog) => perTheme(token, profileId, theme => colorChip(token, theme, catalog)) },
  shadows: { columns: TOKEN_THEMES.map(theme => theme.label), cells: (token, profileId, catalog) =>
    perTheme(token, profileId, theme => {
      const color = variable => catalog.reader.resolve(catalog.reader.get(variable), theme);
      const tile = el("span", { className: "agentic-panel-card registry-shadow", ariaHidden: "true" }, el("span", { className: "agentic-panel-card" }));
      tile.style.backgroundColor = color("--kg-app-bg");
      tile.firstChild.style.backgroundColor = color("--kg-panel-bg");
      tile.firstChild.style.boxShadow = catalog.reader.resolve(token, theme);
      return [tile, shadowChip(token, theme, catalog)];
    }) },
  typography: { columns: ["Preview"], cells(token, profileId, { reader }, line) {
    const text = el("span", { className: "registry-specimen" }, "The quick brown fox jumps over the lazy dog");
    const value = reader.resolve(token, "light"), family = /font-(?:sans|mono|family)$/u.test(token.cssVar);
    if (family) text.style.fontFamily = value;
    else { text.style.fontSize = value; if (line) text.style.lineHeight = reader.resolve(line, "light"); }
    const shown = reader.describe(token, "light");
    return [[text, chip([line ? `${shown} · ${reader.describe(line, "light")}` : shown])]];
  } },
  spacing: withSpecimen(bar),
  sizing: withSpecimen(bar),
  "corner-radius": withSpecimen((node, token, value) => { node.className = "registry-box"; node.style.borderRadius = value; }),
  borders: withSpecimen((node, token, value) => {
    node.className = "registry-box";
    if (/\s/u.test(value)) node.style.border = value;
    else if (/offset$/u.test(token.cssVar)) node.style.outlineOffset = value;
    else node.style.borderWidth = value;
  }),
};
const plainView = { columns: ["Value"], cells: (token, profileId, catalog) => [valueChip(token, catalog)] };

/** A type step is one size with its line height, so the two tokens share a row. */
function lineFor(token, tokens) {
  const names = [`${token.cssVar}-line`, token.cssVar.replace("font-size", "line-height")].filter(name => name !== token.cssVar);
  return tokens.find(item => names.includes(item.cssVar));
}

function note(token, uses, catalog) {
  const alias = catalog.reader.describe(token, "light");
  const content = [token.key === "surface.panel.background"
    ? "Fill for panels, cards, toolbars and dialogs."
    : usage(token, uses)];
  if (isReference(alias, catalog) && TOKEN_THEMES.every(({ id }) => catalog.reader.describe(token, id) === alias)) {
    content.push(" Tracks the theme via ", { code: alias }, ".");
  }
  return createUsageNotes({ name: token.cssVar.slice(2), content });
}

/* Named styles come from the shared rules themselves: the page renders each one and reports what it computes to. */
const TEXT_STYLES = Object.freeze([
  { name: "body", use: 'data-dashboard-primitive="text"', note: "Default copy, rows, controls and menus.", apply: node => { node.dataset.dashboardPrimitive = "text"; } },
  { name: "section-title", use: "agentic-panel-title", note: "Panel and section titles.", apply: node => { node.className = "agentic-panel-title"; } },
  { name: "page-heading", use: 'data-dashboard-primitive="heading"', note: "Dashboard heading.", apply: node => { node.dataset.dashboardPrimitive = "heading"; } },
  ...[1, 2, 3, 4, 5, 6].map(level => ({ name: `h${level}`, tag: `h${level}`, scale: "document", use: 'data-agentic-heading-scale="document"', note: `Markdown heading ${"#".repeat(level)} in a document region.`, apply: node => node.setAttribute("role", "presentation") })),
  { name: "mono-detail", use: "agentic-mono-detail", note: "Values, code, keys and timestamps.", apply: node => { node.className = "agentic-mono-detail"; } },
]);

function renderTextStyles() {
  const rows = TEXT_STYLES.map(({ name, use, note: text, apply, tag = "div", scale }) => {
    const specimen = el(tag, {}, "The quick brown fox jumps over the lazy dog");
    apply(specimen);
    const icon = createUsageNotes({ name, content: [text, " Apply ", { code: use }] });
    const node = row([target(copyButton(name, use), "text-style", name)], [[el("div", { className: "registry-specimen", ...(scale ? { "data-agentic-heading-scale": scale } : {}) }, specimen)], icon], `${name} ${use} ${text}`);
    node.specimen = specimen;
    return node;
  });
  const part = group("typography", "Text styles", table("Text styles", ["Name", "Preview", "Notes"], rows));
  $("#typography > .registry-sheet-header").after(part);
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
  for (const { specimen } of rows) {
    const { fontFamily, fontSize, lineHeight, fontWeight } = getComputedStyle(specimen);
    const rem = value => `${parseFloat(value) / root}rem`;
    specimen.parentElement.after(chip([`${fontFamily.split(",")[0]} · ${rem(fontSize)} · ${rem(lineHeight)}`, fontWeight]));
  }
}

function renderTokenSection(section, catalog, names, uses) {
  const view = tokenViews[section.id] ?? plainView;
  const label = SECTION_ROUTES.find(route => route.id === section.id).label;
  const groups = [...section.groups].sort((a, b) => profileOrder.indexOf(a.profileId) - profileOrder.indexOf(b.profileId));
  const sheet = target(el("article", { className: "agentic-panel-card registry-sheet", id: section.id, tabIndex: -1 },
    el("header", { className: "registry-sheet-header" }, el("h2", { id: `${section.id}-heading` }, label), el("p", {}, section.note)),
    ...groups.map(({ profileId, tokens }) => {
      const lines = new Map(section.id === "typography" ? tokens.map(token => [token, lineFor(token, tokens)]) : []);
      const paired = new Set(lines.values());
      const rows = tokens.filter(token => !paired.has(token)).map(token => {
        const line = lines.get(token);
        const copies = [token, line].filter(Boolean).map(item =>
          target(copyButton(item.cssVar.slice(2), `var(${item.cssVar})`), "token", item.cssVar));
        const node = row(copies, [...view.cells(token, profileId, catalog, line), note(token, uses, catalog)]);
        node.dataset.record = [token, line].filter(Boolean).map(item => item.id).join(" ");
        return node;
      });
      return group(section.id, names.get(profileId), table(`${label}: ${names.get(profileId)}`, ["Name", ...view.columns, "Notes"], rows));
    })), "section", section.id);
  sheet.setAttribute("aria-labelledby", `${section.id}-heading`);
  return sheet;
}

/* Components, assets and owners */
function componentNotes({ name, entry, note: content, guide, terms, react = [], usage: { module, default: main, apply, more = [], properties } }) {
  const code = value => ({ code: value }), source = `agentic-design-system/${module ?? entry}`;
  const related = main ? react : react.slice(1);
  const usage = module
    ? ["React: ", code(`import ${main ?? `{ ${react[0]} }`} from '${source}'`), ".",
      ...related.flatMap((item, index) => [index ? ", " : " Related: ", code(item)]), ...related.length ? ["."] : [], ...more]
    : [...apply, " Package entry: ", code(source), "."];
  return createUsageNotes({ name, content, usage, properties,
    points: [["You provide", guide.provide], ["Do", guide.prefer], ["Avoid", guide.avoid], ["Also called", terms.join(", ")]] });
}

function renderComponents() {
  const host = $("#component-previews");
  for (const { label, components } of COMPONENT_GROUPS) {
    const rows = components.map(component => {
      const preview = target(el("section", { className: "registry-preview", ariaLabel: `${component.name} preview` }), "component", component.name);
      const node = row(component.name, [preview, componentNotes(component)]);
      // The shared search decides what matches, so the page and the agent tools find the same components.
      node.dataset.record = COMPONENT_RECORDS.find(({ name }) => name === component.name).id;
      node.preview = [preview, component];
      return node;
    });
    host.append(group("components", label, table(label, ["Name", "Preview", "Notes"], rows)));
    // Mount after insertion: several runtimes measure their host.
    for (const node of rows) mountPreview(...node.preview);
  }
  installPanelSections(document);
  installHoverLabels(document);
}

function renderAssets(library) {
  const tile = child => el("span", { className: "agentic-panel-card registry-tile" }, child);
  const asset = (name, preview, type, ...parts) => row(target(copyButton(name, name), ...parts), [tile(preview), type], name);
  const icons = Object.keys(library.icons).sort((a, b) => a.localeCompare(b));
  $("#asset-library").append(
    group("assets", "Logos", table("Logos", ["Name", "Preview", "Type"], [
      asset("favicon.svg", el("img", { src: "./favicon.svg", alt: "Agentic Design System logo", width: 32, height: 32 }), "SVG logo", "logo", "favicon")])),
    group("assets", "Fixed icon roles", table("Fixed icon roles", ["Name", "Preview", "Label"],
      [library.panelControls, library.canvasTools, library.webAppActions].flatMap(roles => Object.entries(roles)).map(([role, { icon, label, hotkey }]) =>
        asset(role, createDesignIcon(icon), hotkey ? `${label} (${hotkey})` : label, "icon-role", role)))),
    group("assets", "Icons", table("Icons", ["Name", "Preview", "Type"],
      icons.map(name => asset(name, createDesignIcon(name), "SVG, Lucide", "icon", name)))));
}

function evidence(summary, fields) {
  return el("details", {}, el("summary", {}, summary),
    el("dl", {}, ...fields.flatMap(([term, value]) => [el("dt", {}, term), el("dd", {}, String(value ?? ""))])));
}

function renderOwners({ owners, profiles }, loaded) {
  const profileRows = profiles.map(profile => {
    const node = row([profile.name, el("p", {}, `${profile.status} · ${profile.rights} reuse`)], [
      `${loaded.get(profile.id).tokens.length} tokens`,
      evidence("Source and rights", [["Owner", profile.owner], ["Scope", profile.scope.join(", ")],
        ["Source", `${profile.repository}@${profile.revision}:${profile.source}`], ["Profile digest", profile.digest],
        ["Permission", profile.permissionEvidence],
        ["License evidence", profile.licenseEvidence.map(item => `${item.repository}@${item.revision}:${item.path} · ${item.digest}`).join("; ")],
        ["Consumer pins", profile.consumerPins.map(pin => `${pin.repository}@${pin.revision}:${pin.path} · ${pin.digest}`).join("; ") || "No consumer pin; candidate values only."],
        ["Generated projection", `${profile.projection.path} · ${profile.projection.digest}`]])]);
    node.dataset.record = `profile:${profile.id}`;
    return node;
  });
  const ownerRows = owners.map(owner => {
    const node = row([owner.name, el("p", {}, owner.role)], [owner.scopes.join(", "),
      evidence("Source and reuse", [["Repository", owner.repository], ["Pinned revision", owner.revision], ["Reuse gate", owner.reuseGate],
        ...owner.sources.map(source => [source.kind, `${source.path} · ${source.digest}`])])]);
    node.dataset.record = `owner:${owner.id}`;
    return node;
  });
  $("#owner-registry").append(
    group("tokens", "Token profiles", table("Token profiles", ["Name", "Size", "Evidence"], profileRows)),
    group("tokens", "Repository owners", table("Repository owners", ["Name", "Scope", "Evidence"], ownerRows)));
}

/* Navigation and search */
function renderNavigation() {
  navigation.replaceChildren(...SECTION_ROUTES.map(route =>
    el("a", { className: "agentic-toolbar-item", href: `#${route.id}` }, createDesignIcon(icons[route.id]), route.label)));
  let queued = false;
  const update = () => {
    queued = false;
    const sheets = SECTION_ROUTES.map(route => document.getElementById(route.id)).filter(sheet => sheet && !sheet.hidden);
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2 && scrollY > 0;
    const current = atEnd ? sheets.at(-1) : sheets.findLast(sheet => sheet.getBoundingClientRect().top <= innerHeight / 4) ?? sheets[0];
    for (const link of navigation.children) {
      const selected = link.hash === `#${current?.id}`;
      if (selected === link.hasAttribute("aria-current")) continue;
      if (!selected) { link.removeAttribute("aria-current"); continue; }
      link.setAttribute("aria-current", "location");
      navigation.scrollTo({ left: link.offsetLeft - (navigation.clientWidth - link.offsetWidth) / 2 });
    }
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  return queue;
}

let refreshNavigation = () => {};

/** Text narrows rows. `/` picks sections, `@` an owner and `#` a scope, exactly as the agent tools do. */
function filterCatalog() {
  if (!registry) return;
  const query = search.value.trim();
  let results;
  try { results = searchRegistry(registry.catalog, [...registry.profiles.values()], query).results; }
  catch (error) { searchStatus.textContent = error instanceof Error ? error.message : "Search query is invalid."; return; }
  const records = new Set(), sections = new Set();
  for (const result of results) {
    if (result.kind === "section") sections.add(result.path.slice(1));
    else records.add(result.id);
    for (const token of result.tokens ?? []) records.add(token.id);
  }
  const text = /^[/@#]/u.test(query) ? null : query.toLocaleLowerCase();
  let count = 0;
  for (const { id } of SECTION_ROUTES) {
    const sheet = document.getElementById(id);
    const whole = !query || sections.has(id);
    let visible = whole;
    for (const item of sheet.querySelectorAll("[data-record], [data-search]")) {
      const match = whole || (item.dataset.record ?? "").split(" ").some(id => records.has(id)) || Boolean(text && item.dataset.search?.includes(text));
      item.hidden = !match;
      if (match) { visible = true; if (query) count += 1; }
    }
    for (const part of sheet.querySelectorAll(".registry-group")) part.hidden = !part.querySelector("[data-record]:not([hidden]), [data-search]:not([hidden])");
    sheet.hidden = !visible;
    navigation.querySelector(`[href="#${id}"]`).hidden = !visible;
  }
  const none = SECTION_ROUTES.every(({ id }) => document.getElementById(id).hidden);
  empty.hidden = !none;
  empty.textContent = none ? `Nothing matches “${query}”. Try a token name, a component or an icon.` : "";
  searchStatus.textContent = query ? `${count} ${count === 1 ? "match" : "matches"}` : registry.summary;
  // Results start at the top, so a shorter page never leaves the reader past the first match.
  if (query && scrollY > 0) scrollTo({ top: 0 });
  refreshNavigation();
}

function goToHash() {
  let id = location.hash.slice(1);
  try { id = decodeURIComponent(id); } catch { /* Keep the literal fragment. */ }
  if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
}

document.addEventListener("click", async event => {
  const button = event.target.closest?.("[data-copy]");
  if (!button) return;
  const value = button.dataset.copy;
  try { await navigator.clipboard.writeText(value); searchStatus.textContent = `Copied ${value}`; }
  catch { searchStatus.textContent = `Copy is unavailable here. The value is ${value}`; }
});
navigation.addEventListener("click", event => {
  // A link to the section already in the address bar does not fire hashchange.
  if (event.target.closest("a")?.hash === location.hash) goToHash();
});
document.addEventListener("keydown", event => {
  if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey
    || event.target.closest?.("input, textarea, select, [contenteditable]")) return;
  event.preventDefault();
  search.focus();
});
search.addEventListener("input", filterCatalog);

/* Load */
async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${[...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function loadPinned(path, digest, label) {
  const response = await fetch(new URL(path, catalogUrl), { cache: "no-cache" });
  if (!response.ok) throw new Error(`${label} request failed: ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (await sha256(bytes) !== digest) throw new Error(`${label} digest does not match its pin`);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function loadRegistry() {
  const response = await fetch(catalogUrl, { cache: "no-cache" });
  if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`);
  const catalog = await response.json();
  assertCatalog(catalog);
  if (!crypto.subtle) throw new Error("Pinned profile digests cannot be checked in this browser");
  const { profiles: manifests, owners } = catalog.registry;
  const profiles = await Promise.all(manifests.map(manifest => loadPinned(manifest.source, manifest.digest, `${manifest.id} profile`)));
  const library = await loadPinned(catalog.iconLibrary.path, catalog.iconLibrary.digest, "Icon library");
  const context = validateRegistryContext(catalog, profiles);

  const tokens = buildTokenCatalog(profiles, themeBindings());
  const names = new Map(manifests.map(manifest => [manifest.id, manifest.name]));
  const host = $("#token-sections");
  const uses = tokenUses();
  host.append(...tokens.sections.map(section => renderTokenSection(section, tokens, names, uses)));
  renderTextStyles();
  host.removeAttribute("aria-busy");
  renderAssets(library);
  renderOwners(catalog.registry, context.profiles);

  const tokenCount = profiles.reduce((total, profile) => total + profile.tokens.length, 0);
  registry = { ...context, summary: `${tokenCount} tokens · ${COMPONENT_RECORDS.length} components · ${Object.keys(library.icons).length} icons` };
  $("#release-summary").textContent = `Draft catalog: ${owners.length} source owners, ${manifests.length} pinned candidate profiles and ${tokenCount} unique tokens. No consumer migrations are claimed.`;
  filterCatalog();
  goToHash();
  const toolStatus = $("#agent-tool-status");
  try {
    const tools = await registerWebMcpTools(document.modelContext, { ...context, bindings: themeBindings() });
    toolStatus.textContent = tools.supported
      ? "Read-only browser tools are available to compatible agents."
      : "Compatible browser tools are unavailable here; local search remains available.";
  } catch {
    toolStatus.textContent = "Browser tool registration failed; local search remains available.";
  }
}

async function prepareOfflineRegistry() {
  const registration = await navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" });
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error("Offline cache has no registered worker");
  await new Promise((resolve, reject) => {
    const check = () => {
      if (worker.state !== "activated" && worker.state !== "redundant") return;
      worker.removeEventListener("statechange", check);
      if (worker.state === "activated") resolve();
      else reject(new Error("Offline cache installation failed"));
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

hydrateDesignIcons(document);
hydratePanelControls(document);
mountFloatingPanel(document.querySelector("#floating-panel-preview-trigger"), document.querySelector("#panel-preview"), {
  label: "FloatingPanel preview", tablistLabel: "Workspace panels", activeKey: "console", placement: "dock",
  selectionTarget: "floating-panel-preview-dialog",
});
refreshNavigation = renderNavigation();
renderComponents();
refreshNavigation();

loadRegistry().catch(error => {
  $("#token-sections").removeAttribute("aria-busy");
  $("#release-summary").textContent = "The ownership map is unavailable, or a pinned file failed its check.";
  empty.hidden = false;
  empty.textContent = error instanceof Error ? error.message : "The local registry failed validation.";
  searchStatus.textContent = "The local registry did not pass its ownership and digest checks.";
});

const offlineStatus = $("#offline-status");
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  prepareOfflineRegistry()
    .then(() => { offlineStatus.textContent = "Offline cache is ready for this site."; })
    .catch(() => { offlineStatus.textContent = "Offline caching is unavailable in this browser."; });
} else offlineStatus.textContent = "Offline caching is unavailable in this browser.";
