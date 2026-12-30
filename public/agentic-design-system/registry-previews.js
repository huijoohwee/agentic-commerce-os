// The one list of live component previews. Each entry mounts the owner's native runtime; none restyles it.
import { createCalendarNavigator } from "./calendar.mjs";
import { createColumnResizeHandle, createFrozenPanes, mountCollectionLayoutPicker } from "./collection-layout.js";
import { createDashboardRange } from "./dashboard-range.mjs";
import { createNativeDashboard } from "./dashboard.mjs";
import { createHoverPanel } from "./hover.js";
import { buildSettingsKeyTooltip, buildSettingsValueTooltip } from "./hover-text.js";
import { mountBottomSheet } from "./bottom-sheet.js";
import { mountInlineEditor } from "./inline-editor.js";
import { createFieldTypeIcon, createKeyTypeValueRow, createKeyTypeValueRows } from "./key-type-value.js";
import { createColorPalette } from "./color.js";
import { createTabList } from "./floating-panel.js";
import { createMapMarker, createMapPanel, createMapRouteList } from "./map-panel.js";
import { attachMarkdownEditor } from "./markdown.js";
import { enhanceSelect } from "./native-select.js";
import { createPanelSectionSummary, createPanelSectionsAction, setPanelSectionExpanded } from "./panel-section.js";
import { mountSkillsCommandsReference } from "./skills-commands.js";
import { mountSourceExplorer } from "./source-explorer.js";
import { createDesignIcon, createWebAppActionButton, updatePanelControlGroup, webAppActions } from "./toolbar-icons.js";
import { mountTransitControl } from "./transit-control.mjs";
import { createUsageNotes } from "./usage-notes.js";
import { attachViewerSurface } from "./viewer-surface.js";

/** Create an element, set its properties, then append its children. */
export function el(tag, properties = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) {
    if (name in node) node[name] = value;
    else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

function numberRow(id, label, properties = {}) {
  const input = el("input", { id, type: "number", min: "0", ...properties });
  return { id: `${id}-row`, keyNode: el("label", { htmlFor: id }, label), typeNode: createFieldTypeIcon("number"), valueNode: input };
}

function openPanel() {
  return el("button", { type: "button", className: "agentic-form-control",
    onclick: () => document.querySelector("#floating-panel-preview-trigger").click() }, "Open FloatingPanel");
}

function editorWorkspace() {
  const panel = (tag, kind, title, note, copy) => el(tag, { className: `agentic-panel-surface agentic-panel-${kind}`, ariaLabel: `${title} preview` },
    el("header", { className: "agentic-panel-header" }, el("h4", { className: "agentic-panel-title" }, title), el("span", {}, note)),
    el("div", { className: "agentic-panel-body" }, el("p", {}, copy)));
  return el("div", { className: "agentic-editor-workspace-preview" },
    el("div", { className: "agentic-editor-workspace" },
      el("section", { className: "agentic-editor-workspace-stage", ariaLabel: "Editor canvas" },
        el("h4", {}, "Editor workspace"), el("p", {}, "Content stays in the stage.")),
      panel("aside", "main", "MainPanel", "Inspector", "Shared width, surface and spacing."),
      panel("section", "bottom", "BottomPanel", "Console", "Responsive, scrollable workspace content.")));
}

function panelSections() {
  const region = el("div", { className: "agentic-panel-scroll-region", tabIndex: 0, role: "region", ariaLabel: "Panel sections preview" });
  region.style.setProperty("--agentic-scroll-block-size", "18rem");
  const sections = ["Section mechanics", "Retained local inputs"].map((title, index) => {
    const id = `section-preview-value-${index}`;
    const section = el("details", { open: true }, createPanelSectionSummary(document, title),
      el("section", { className: "agentic-panel-section-body" },
        createKeyTypeValueRow({ keyNode: el("label", { htmlFor: id }, "Local value"), typeNode: createFieldTypeIcon("text"), valueNode: el("input", { id, type: "text" }) }),
        el("p", {}, "Collapse and reopen this section. Your input stays.")));
    section.dataset.agenticSection = "";
    return section;
  });
  const refresh = () => action.setExpanded(sections.some(section => section.open));
  const action = createPanelSectionsAction(document, () => {
    const expanded = sections.every(section => !section.open);
    for (const section of sections) setPanelSectionExpanded(section, expanded);
    refresh();
  });
  for (const section of sections) section.addEventListener("toggle", refresh);
  region.append(...sections);
  refresh();
  return [el("header", { className: "agentic-panel-tab-header" }, el("h2", {}, "Panel sections"),
    el("div", { className: "agentic-panel-section-actions" }, action.button)), region];
}

function dialog() {
  const action = (icon, label, tone) => {
    const button = el("button", { type: "button", className: "agentic-dialog-action", onclick: () => surface.close() },
      el("span", { className: "agentic-dialog-icon" }, createDesignIcon(icon)), label);
    if (tone) button.dataset.tone = tone;
    return button;
  };
  const surface = el("dialog", { className: "agentic-dialog-shell" },
    el("header", { className: "agentic-dialog-shell__header" }, el("h2", { id: "dialog-preview-title", className: "agentic-dialog-shell__title" }, "Clear this draft?")),
    el("div", { className: "agentic-dialog-shell__content" }, el("p", {}, "This preview changes nothing.")),
    el("footer", { className: "agentic-dialog-shell__footer" }, action("X", "Cancel"), action("Eraser", "Clear draft", "destructive")));
  surface.setAttribute("aria-labelledby", "dialog-preview-title");
  return [el("button", { type: "button", className: "agentic-form-control", onclick: () => surface.showModal() }, "Open dialog"), surface];
}

function dropdown(host) {
  const select = el("select", { id: "shared-dropdown-preview" }, ...["List", "Table", "Grid"].map(value => el("option", {}, value)));
  host.append(el("label", { htmlFor: select.id }, "View"), select);
  enhanceSelect(select);
}

function hoverHelp() {
  const row = numberRow("hover-preview-capacity", "Capacity", { value: "10", max: "20", step: "2" });
  row.keyNode.tabIndex = 0;
  row.keyNode.title = buildSettingsKeyTooltip({ area: "Example settings", key: "capacity", responsibility: "bound a local preview",
    role: "Preview editor", actions: ["adjust capacity", "inspect help"], outcome: "understand the setting before changing it" });
  row.valueNode.title = buildSettingsValueTooltip({ type: "number", key: "capacity", defaultValue: 10, min: 0, max: 20, interval: 2,
    impact: "increase capacity; reduce capacity" });
  const trigger = el("button", { type: "button", className: "agentic-form-control" }, "Hover or focus for help");
  createHoverPanel(trigger, { content: row.valueNode.title });
  return [createKeyTypeValueRow(row), trigger];
}

function calendar() {
  const navigator = createCalendarNavigator(document, { label: "Date", value: "2026-12-25", max: "2027-12-31", showLabel: true,
    onSelect: day => navigator.setValue(day) });
  return navigator.element;
}

function transit(host) {
  let state = { origin: "north", minutes: 20 };
  const stops = [["north", "North Hill", "A2"], ["harbour", "Harbour", "B4"], ["garden", "Garden Square", "C1"]]
    .map(([id, name, code]) => ({ id, name, codes: [code] }));
  const update = mountTransitControl(host, { stops, scheduled: false, onChange(change) { state = { ...state, ...change }; update(state); } });
  update(state);
}

function inlineEditor() {
  let saved = "Project brief", draft = saved;
  const text = el("span", {}, saved), cell = el("div", { className: "agentic-panel-card" }, text);
  const status = el("p", { role: "status" }, "Enter saves. Escape restores.");
  const editor = mountInlineEditor(cell, { value: saved, label: "Title", onInput: value => { draft = value; },
    onCommit() { saved = text.textContent = draft; status.textContent = `Saved “${saved}” for this preview.`; },
    onCancel() { draft = editor.input.value = saved; status.textContent = "Restored the saved title."; } });
  return [cell, status];
}

function markdown(host) {
  const field = el("textarea", { ariaLabel: "Markdown source", rows: 6, value: "Shared **Markdown** source. Select text, then choose a formatting command." });
  host.append(field);
  attachMarkdownEditor(field);
}

const dashboard = () => createNativeDashboard(document);

function dashboardPrimitives() {
  const { DashboardPrimitive } = dashboard();
  const content = document.createDocumentFragment();
  content.append(DashboardPrimitive({ kind: "heading", level: 5, children: "Heading" }),
    DashboardPrimitive({ kind: "text", children: "Text follows the available column width." }));
  return DashboardPrimitive({ kind: "disclosure", title: "Dashboard primitives", headingId: "dashboard-primitives", level: 4,
    "data-selection-target": "dashboard-primitives",
    children: DashboardPrimitive({ kind: "container", columns: 2, children: content }) });
}

function range() {
  const values = [[12, 18, 9, 15], [15, 21, 13, 19], [19, 20, 11, 13], [13, 17, 12, 16], [16, 24, 15, 22]];
  return createDashboardRange(document, { label: "Example range",
    points: values.map(([open, high, low, close], index) => ({ label: `Day ${index + 1}`, tickLabel: `${index + 1}`, open, high, low, close })) });
}

function dashboardEvidence() {
  const { DashboardPrimitive } = dashboard();
  const source = "Example data · five days";
  return [
    DashboardPrimitive({ kind: "metric", title: "Latest close", value: 22, unit: "points", detail: "Up from 12 on day 1" }),
    DashboardPrimitive({ kind: "figure", title: "Daily range", axes: { x: "Day", y: "Value (points)" }, source, children: range() }),
    DashboardPrimitive({ kind: "table", title: "Closing values", headers: ["Day", "Close (points)"], source,
      rows: [["1", 15], ["2", 19], ["3", null]] }),
    DashboardPrimitive({ kind: "note", title: "One value is missing", accent: "warning", children: "Day 3 has no recorded close." }),
  ];
}

function tree(host) {
  const target = el("div"), status = el("p", { role: "status" }, "Select a file, or use the arrow keys.");
  host.append(target, status);
  mountSourceExplorer(target, { label: "Tree controls", selectedId: "brief",
    items: [["brief", "Projects/Planning/Project brief.md"], ["notes", "Projects/Planning/Workshop notes.md"],
      ["report", "Projects/Reports/Draft report.md"], ["readme", "README.md"]].map(([id, name]) => ({ id, name })),
    onOpen(id) { status.textContent = `Selected file: ${id}`; } });
}

function collection(host) {
  const pickerHost = el("div");
  const items = ["Project brief", "Workshop notes", "Draft report"].map(name => el("li", { className: "agentic-collection-item" }, name));
  const list = el("ul", { className: "agentic-collection", ariaLabel: "Example items" }, ...items);
  const show = layout => { for (const node of [list, ...items]) node.dataset.layout = layout; };
  show("list");
  host.append(pickerHost, list);
  const picker = mountCollectionLayoutPicker(pickerHost, { layout: "list", label: "Collection layout",
    onChange(layout) { show(layout); picker.setLayout(layout); } });
}

function mediaGrid() {
  const list = el("ul", { className: "agentic-collection", ariaLabel: "Example pictures" }, ...[["358.3K", "strong"], ["153.1K", "strong"], ["70.3K", "soft"], ["694", "soft"]].map(([count, emphasis], index) => {
    const tile = el("button", { type: "button", className: "agentic-collection-item", ariaLabel: `Picture ${index + 1}, ${count} views` },
      el("span", { className: "agentic-collection-preview" }, el("img", { src: "./favicon.svg", alt: "" })),
      el("span", { className: "agentic-collection-trailing" }, count));
    Object.assign(tile.dataset, { content: "media", emphasis });
    return el("li", {}, tile);
  }));
  Object.assign(list.dataset, { layout: "grid", content: "media" });
  return list;
}

function viewer() {
  const surface = el("article", { className: "agentic-viewer-surface", ariaLabel: "Viewer view and edit surface" },
    el("p", {}, "Select this rendered content to edit it in place. ", el("strong", {}, "Bold text"), " and ", el("em", {}, "inline styling"), " keep their layout."),
    el("ul", {}, el("li", {}, "One mounted surface"), el("li", {}, "No source write on activation")));
  attachViewerSurface(surface);
  return surface;
}

function skills(host) {
  const target = el("div");
  host.append(target);
  mountSkillsCommandsReference(target, [
    { token: "/export", summary: "Export the current view", subject: "Workspace", verb: "Export", object: "View" },
    { token: "@reviewer", summary: "Ask a reviewer", subject: "Team", verb: "Ask", object: "Reviewer" },
  ], "Example entries");
}

function toolbar() {
  const items = [["Search", "Search"], ["Download", "Download"], ["Settings", "Settings"]].map(([icon, label]) => {
    const button = el("button", { type: "button", className: "agentic-toolbar-item", ariaLabel: label, title: label }, createDesignIcon(icon));
    button.dataset.iconOnly = "";
    return button;
  });
  return el("div", { className: "agentic-toolbar", role: "toolbar", ariaLabel: "Example toolbar" }, ...items);
}

function tabs() {
  const pages = [["overview", "Overview", "FileText"], ["activity", "Activity", "History"], ["people", "People", "Users"]].map(([key, label, icon]) => {
    const page = el("section", {}, el("p", {}, `${label} content.`));
    Object.assign(page.dataset, { panelTab: key, panelLabel: label, panelIcon: icon });
    return page;
  });
  const root = el("div", { id: "tabs-preview" }, ...pages);
  const { rail } = createTabList(root, { label: "Example tabs", activeKey: "overview" });
  return [rail, root];
}

function panelControls() {
  const status = el("p", { role: "status" }, "Each control has one icon and one name.");
  const controls = el("section", { role: "group", ariaLabel: "Panel controls", className: "agentic-panel-control-group" });
  let minimized = false;
  const refresh = () => updatePanelControlGroup(controls, { minimized, actions: {
    reset: () => { status.textContent = "Reset."; },
    minimize: () => { minimized = true; status.textContent = "Minimized."; refresh(); },
    restore: () => { minimized = false; status.textContent = "Restored."; refresh(); },
    close: () => { status.textContent = "Close belongs to the host."; } } });
  refresh();
  return [controls, status];
}

function colorPalette() {
  const root = el("div");
  createColorPalette(root, { value: "#60a5fa", onValueChange() {} });
  return root;
}

function dataTable() {
  const heading = text => el("th", { scope: "col", className: "agentic-table-column-header" }, text);
  const grid = el("table", {}, el("thead", { className: "agentic-table-head" }, el("tr", {}, ...["Profile", "Status", "Reuse"].map(heading))),
    el("tbody", {}, ...[["Shared UI", "Candidate", "Cleared"], ["Graph", "Candidate", "Scoped"], ["Base", "Candidate", "Cleared"]]
      .map(cells => el("tr", {}, ...cells.map(cell => el("td", {}, cell))))));
  grid.dataset.agenticTableFit = "container";
  for (const head of grid.tHead.rows[0].cells) {
    const name = head.textContent, resize = width => { head.style.inlineSize = width ? width + "px" : ""; };
    head.append(createColumnResizeHandle(document, { label: "Resize " + name, width: 120, onPreview: resize, onCommit: resize, onReset: () => resize(0) }).element);
  }
  const frame = el("div", { className: "agentic-table-frame", role: "region", tabIndex: 0, ariaLabel: "Example data table" }, grid);
  createFrozenPanes(grid).update({ columns: 1 });
  return frame;
}

function statusTags() {
  const tag = (intent, icon, label) => {
    const node = el("span", { className: "agentic-status" }, createDesignIcon(icon), label);
    node.dataset.intent = intent;
    return node;
  };
  return el("div", { className: "agentic-dashboard-actions" }, tag("neutral", "FileText", "Draft"), tag("info", "Search", "In review"),
    tag("success", "Check", "Verified"), tag("warning", "History", "Behind"), tag("danger", "X", "Failed"), tag("example", "Bot", "Example"));
}

const webAppToolbar = () => el("div", { className: "agentic-toolbar", role: "toolbar", ariaLabel: "Web app actions" },
  ...Object.keys(webAppActions).map(action => createWebAppActionButton(action)));

function bottomSheet() {
  const dock = el("section", { className: "agentic-panel-surface agentic-panel-bottom-dock", ariaLabel: "Bottom sheet preview" },
    el("div", { className: "agentic-panel-body" }, el("p", {}, "Three places within 20 minutes.")));
  // The three positions exist on phones only. Wider screens show the same dock as a BottomPanel.
  if (matchMedia("(max-width: 768px)").matches) mountBottomSheet(dock, { label: "Resize places", position: "half" });
  return el("div", { className: "registry-dock-stage" }, dock);
}

function formControls() {
  const field = (id, label, control) => { control.id = id; return el("div", {}, el("label", { htmlFor: id }, label), control); };
  const toggle = el("div", { className: "agentic-toggle-group", role: "group", ariaLabel: "Density" }, ...["Compact", "Default"].map((label, index) => {
    const button = el("button", { type: "button", onclick: () => { for (const item of toggle.children) item.ariaPressed = String(item === button); } }, label);
    button.ariaPressed = String(index === 1);
    return button;
  }));
  const layers = el("fieldset", { className: "agentic-checkbox-group", ariaLabel: "Layers" }, ...["Nodes", "Edges", "Labels"].map((label, index) =>
    el("label", {}, el("input", { type: "checkbox", checked: index < 2, disabled: index === 2 }), label)));
  return [field("form-preview-name", "Name", el("input", { type: "text", value: "Project brief" })),
    field("form-preview-stop", "Stop", el("input", { type: "search", placeholder: "Find stop" })),
    field("form-preview-locked", "Locked", el("input", { type: "text", value: "Read only", disabled: true })),
    el("div", { className: "agentic-dashboard-actions" }, toggle, layers)];
}

function codeBlock() {
  return el("figure", { className: "agentic-code-frame" },
    el("header", { className: "agentic-code-header" }, el("span", { className: "agentic-code-language" }, "css")),
    el("pre", { className: "agentic-code-text" }, el("code", {}, ".card {\n  background: var(--kg-panel-bg);\n  border: var(--agentic-panel-border);\n}")));
}

function mapPanel() {
  const map = createMapPanel(document, { title: "Places nearby", fitLabel: "Fit map", onFit() { map.status.textContent = "3 places."; }, credit: "Example data, no map tiles" });
  map.status.textContent = "3 places.";
  map.viewport.classList.add("registry-map-stage");
  for (const [label, glyph] of [["North Hill", "1"], ["Harbour", "2"], ["Garden Square", "3"]]) {
    map.viewport.append(createMapMarker(document, { label, glyph, onSelect() { map.status.textContent = `Selected ${label}.`; } }));
  }
  const routes = createMapRouteList(document, { label: "Journeys", emptyText: "No journeys yet.", onSelect() {} });
  routes.setRoutes([{ id: "harbour", label: "Harbour", detail: "12 min", basisLabel: "Street route", estimated: false },
    { id: "garden", label: "Garden Square", detail: "about 18 min", basisLabel: "Straight-line estimate", estimated: true }]);
  return [map.element, routes.element];
}

function selectionMarks() {
  const cell = (label, reference, active = false) => {
    const node = el("td", { className: "agentic-grid-cell", role: "gridcell", ariaSelected: String(active), tabIndex: active ? 0 : -1 }, label);
    if (reference) node.dataset.agenticReference = reference;
    return node;
  };
  const label = (reference, text) => {
    const node = el("span", { className: "agentic-reference-label" }, text);
    node.dataset.agenticReference = reference;
    return node;
  };
  const grid = el("table", { role: "grid", ariaLabel: "Example cells" }, el("tbody", {},
    el("tr", {}, cell("128", "", true), cell("16", "1"), cell("24", "2"), cell("8", "3"))));
  grid.dataset.agenticTableFit = "container";
  return [el("div", { className: "agentic-panel-card agentic-selection-outline" }, "Selected card"),
    el("div", { className: "agentic-panel-card agentic-control-selected" }, "Selected item"),
    el("div", { className: "agentic-table-frame" }, grid),
    el("div", { className: "agentic-reference-list" }, label("1", "B1 Tax"), label("2", "C1 Freight"), label("3", "D1 Fee"))];
}

const usageNotes = () => [
  el("p", {}, "Row height ", createUsageNotes({ name: "Row height", content: "Grows to 54px on touch and at 768px or narrower." })),
  el("p", {}, "Panel fill ", createUsageNotes({ name: "Panel fill", content: ["Uses ", { code: "agentic-panel-background" }, ". Select the note icon to read this."] }))];

const inlineChip = () => el("p", {}, "See ", el("a", { className: "agentic-inline-chip", href: "#components" },
  el("span", { className: "agentic-inline-chip-label" }, "Project brief")), " or ",
  el("span", { className: "agentic-inline-chip" }, el("span", { className: "agentic-inline-chip-label" }, "A reference that is long")), ".");

/**
 * `entry` is the package export a consumer imports, and `react` names its React bindings. A mount returns nodes, or appends to its host.
 * `guide` is the only usage guidance for a component: what the host provides, what to do, and what to avoid.
 * `usage` says how to use it. `module` is the React entry of the first name in `react`, or of the `default` export, with its
 * `properties`. Other components say how to `apply` their entry.
 */
export const COMPONENT_GROUPS = Object.freeze([
  { label: "Panels and dialogs", components: [
    { name: "FloatingPanel", entry: "floating-panel", note: "Tabs, controls and focus in one shell.",
      guide: { provide: "A header, usually tabs, the body content, an accessible name and the close and minimize callbacks.",
        prefer: "Keep the header one row high and let the body scroll.", avoid: "Restyling the shell, or building a second panel frame in a product." },
      usage: { module: "react/panels", properties: [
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
      react: ["FloatingPanelShell", "FloatingPanelCloseButton"], mount: openPanel },
    { name: "Tabs", entry: "floating-panel", note: "One selected tab, with arrow keys.",
      guide: { provide: "A label, the active key, a select callback and one tab per view.",
        prefer: "Use one or two words for each tab.", avoid: "Tabs for steps that must happen in order." },
      usage: { module: "react/panels", properties: [
        ["label", "string", "Accessible name of the tab list."],
        ["activeKey", "string", "The selected tab. The only source of selection."],
        ["onSelect", "(tabKey) => void", "Called by click and arrow keys."],
        ["children", "FloatingPanelTab", "Each takes tabKey, label and an optional icon, disabled or ariaControls."]] },
      react: ["FloatingPanelTabs"], mount: tabs },
    { name: "Panel controls", entry: "toolbar.css", note: "Reset, minimize, restore and close.",
      guide: { provide: "One callback for each control you want shown, plus the minimized and pinned state.",
        prefer: "Keep to the seven shared names and their order.", avoid: "The restore icon for history." },
      usage: { module: "react/panels", properties: [
        ["actions", "{ search, pin, apply, reset, minimize, restore, close }", "One callback for each control you want shown."],
        ["disabled", "same keys, boolean", "Disables a control in place."],
        ["minimized", "boolean", "Swaps Minimize for Restore."],
        ["pinned", "boolean", "Pressed state of Pin."]] },
      react: ["PanelControlGroup", "PanelControlButton"], mount: panelControls },
    { name: "Editor workspace", entry: "panels.css", note: "MainPanel and BottomPanel around one stage.",
      guide: { provide: "One stage, one MainPanel and one BottomPanel inside the workspace class.",
        prefer: "Let each panel scroll on its own.", avoid: "Shrinking one panel to make room for another." },
      usage: { apply: ["Classes ", { code: "agentic-editor-workspace" }, ", ", { code: "agentic-editor-workspace-stage" }, ", ", { code: "agentic-panel-main" }, " and ", { code: "agentic-panel-bottom" }, "."] },
      mount: editorWorkspace },
    { name: "Panel sections", entry: "sections", note: "Sticky, collapsible groups that keep their inputs.",
      guide: { provide: "A title, the content, and either a starting state or a controlled one.",
        prefer: "Name the group with a noun, and put row actions outside the toggle.", avoid: "Nesting more than two levels." },
      usage: { module: "react/panels", properties: [
        ["title", "ReactNode", "Name the group with a noun."],
        ["children", "ReactNode", "Mounted on first expansion, then kept."],
        ["actions", "ReactNode", "Row actions, outside the toggle."],
        ["collapsed / onToggle", "boolean / callback", "Controlled state. Or use defaultCollapsed."],
        ["stickyHeader / stickyOffset", "boolean / length", "Keeps the header in view."],
        ["headingAs", "'h1' to 'h6'", "Heading level from the page outline."]] },
      react: ["CollapsibleSection", "PanelTabHeader", "HeadingActions", "SettingsSectionHeader", "PanelDisclosure", "PanelScrollRegion", "ExpandCollapseAllButton"], mount: panelSections },
    { name: "Dialog", entry: "react/panels", note: "Modal confirmation with icon and text actions.",
      guide: { provide: "The open state, a title, a close callback, the content and the action buttons.",
        prefer: "Ask a question in the title and repeat its verb on the button.", avoid: "A dialog that only reports success." },
      usage: { module: "react/panels", properties: [
        ["open", "boolean", "Opens as a native modal dialog."],
        ["title", "ReactNode", "Ask the question here."],
        ["onClose", "callback", "Close button and Escape."],
        ["children", "ReactNode", "The body."],
        ["footer", "ReactNode", "DialogActionButton items. Each takes an icon, an optional destructive tone, and its label."]] },
      react: ["DialogShell", "DialogActionButton"], mount: dialog },
    { name: "Toolbar", entry: "toolbar.css", note: "Compact actions with accessible names.",
      guide: { provide: "A named toolbar with links or buttons, and an accessible name for each icon-only action.",
        prefer: "Mark the current place, and keep one toolbar on a page.", avoid: "A second row of actions." },
      usage: { apply: ["Class ", { code: "agentic-toolbar" }, " with ", { code: "agentic-toolbar-item" }, " on each link or button. An icon-only action also takes ", { code: "data-icon-only" }, " and an accessible name. React pages put ", { code: "DesignIcon" }, " or ", { code: "CanvasToolIcon" }, " inside."] },
      react: ["CanvasToolIcon", "DesignIcon"], mount: toolbar },
    { name: "Bottom sheet", entry: "bottom-sheet", note: "Collapsed, half and full positions on a phone.",
      guide: { provide: "A bottom dock element, a handle label and a change callback.",
        prefer: "Keep the most useful line visible at half height.", avoid: "A sheet on top of a dialog." },
      usage: { apply: [{ code: "mountBottomSheet(dock, { label, position, onChange })" }, " on an ", { code: "agentic-panel-bottom-dock" }, " element. The three positions exist at 768px or narrower. Wider screens show the same dock as a BottomPanel."] },
      mount: bottomSheet },
  ] },
  { label: "Forms and menus", components: [
    { name: "Form controls", entry: "profile.css", note: "Fields, toggles and checkboxes with one geometry.",
      guide: { provide: "Native fields inside a form-controls region, each with a visible label.",
        prefer: "Use a toggle group for two to four exclusive choices.", avoid: "Placeholder text as the only label." },
      usage: { apply: ["Class ", { code: "agentic-form-controls" }, " on the region styles native fields. ", { code: "agentic-toggle-group" }, " holds buttons with ", { code: "aria-pressed" }, ". ", { code: "agentic-checkbox-group" }, " holds labelled checkboxes."] },
      mount: formControls },
    { name: "Key, type, value rows", entry: "ktv", note: "One row for each value that can be edited alone.",
      guide: { provide: "A stable ID, a label, a type glyph and one control for each row.",
        prefer: "Give a minimum and a maximum their own rows.", avoid: "Two independent values in one row." },
      usage: { module: "react/ktv", properties: [
        ["rows", "KeyTypeValueRowProps with a stable id", "One row for each value that can be edited alone."],
        ["keyNode", "ReactNode", "A label tied to the control."],
        ["typeNode", "ReactNode", "A type glyph."],
        ["valueNode", "ReactNode", "One control."],
        ["align", "'center' | 'start'", "Use start for a tall value."]] },
      react: ["KeyTypeValueRows", "KeyTypeValueRow"],
      mount: () => createKeyTypeValueRows({ rows: [numberRow("ktv-preview-minimum", "Capacity minimum"), numberRow("ktv-preview-maximum", "Capacity maximum")] }) },
    { name: "Dropdown", entry: "dropdown/native", note: "A native select with the shared menu.",
      guide: { provide: "A value, a change callback and native options.",
        prefer: "Use it for four or more options.", avoid: "A dropdown for two choices. Use a toggle group." },
      usage: { module: "react/dropdown", properties: [
        ["children", "option, optgroup", "Native options only."],
        ["value / onValueChange", "string / callback", "Controlled value. Or use defaultValue."],
        ["required, name, form", "native", "Takes part in a form."],
        ["disabled", "boolean", "Native behavior."]] },
      react: ["SemanticSelect", "DropdownMenuSurface", "PanelMenuItem"], mount: dropdown },
    { name: "Hover help", entry: "hover", note: "The same help on hover and focus.",
      guide: { provide: "An anchor and short text.",
        prefer: "Say what changes when the value changes.", avoid: "Actions or required information inside the help." },
      usage: { module: "react/hover", default: "Tooltip", more: [" Render it once to give every native ", { code: "title" }, " on the page the same panel."], properties: [
        ["content", "ReactNode", "Short text. Say what changes when the value changes."],
        ["children", "ReactNode", "The anchor. Or pass anchorElement."],
        ["open", "boolean", "Forces the panel open. By default it follows hover and focus."],
        ["interactive", "boolean", "Lets the pointer enter the panel."],
        ["maxWidthPx", "number", "Caps the width."]] },
      react: ["NativeTitleTooltip"], mount: hoverHelp },
    { name: "Usage notes", entry: "usage-notes", note: "Short guidance behind one small trigger.",
      guide: { provide: "A descriptive name and plain text, or a list of text and inline code.",
        prefer: "Keep it to one or two sentences.", avoid: "Instructions a person needs before they can act." },
      usage: { module: "react/usage-notes", properties: [
        ["name", "string", "What the note is about."],
        ["content", "string or (string | { code })[]", "Plain text with inline code. No markup."],
        ["points", "[term, text][]", "Labeled guidance under the text."],
        ["usage", "same as content", "How to import or apply the thing."],
        ["properties", "[prop, type, notes][]", "Rows of the API table."]] },
      react: ["UsageNotes"], mount: usageNotes },
    { name: "Inline editor", entry: "inline-editor", note: "One draft field; the host decides what to save.",
      guide: { provide: "A host element, the starting value, a label, and input, commit and cancel callbacks.",
        prefer: "Say how to save and how to leave.", avoid: "Saving on every keystroke." },
      usage: { apply: [{ code: "mountInlineEditor(host, { value, label, onInput, onCommit, onCancel })" }, ". Enter commits and Escape cancels. Call ", { code: "destroy()" }, " when editing ends."] },
      mount: inlineEditor },
    { name: "Calendar", entry: "calendar", note: "Date choice within a limit.",
      guide: { provide: "A label, a date, optional limits and a select callback.",
        prefer: "Set a limit when some dates can’t be used.", avoid: "A picker for a distant year. Let people type it." },
      usage: { apply: [{ code: "createCalendarNavigator(document, { label, value, max, onSelect })" }, "."] },
      mount: calendar },
    { name: "Transit control", entry: "transit-control", note: "Starting stop and time budget.",
      guide: { provide: "The stops, the current choice and a change callback.",
        prefer: "List stops by the name on the sign.", avoid: "This control for general ranges." },
      usage: { apply: [{ code: "mountTransitControl(root, { stops, scheduled, onChange })" }, "."] },
      mount: transit },
    { name: "Color palette", entry: "color", note: "Swatches and channels for one hex value.",
      guide: { provide: "A hex value and a change callback, with optional swatches.",
        prefer: "Offer the product’s own swatches first.", avoid: "Choosing token values with it." },
      usage: { module: "react/rich-text", more: [" It puts the same palette behind a button."], properties: [
        ["value", "hex string", "The current color."],
        ["onValueChange", "(value) => void", "Called for each change."],
        ["swatches", "string[]", "Your product’s swatches."]] },
      react: ["ColorPalette", "ColorPicker"], mount: colorPalette },
    { name: "Markdown editor", entry: "markdown", note: "Formatting commands on a plain text field.",
      guide: { provide: "The source text and a change callback.",
        prefer: "Keep the source as the saved form.", avoid: "Rendering untrusted HTML from it." },
      usage: { module: "react/rich-text", more: [" It is the command bar alone."], properties: [
        ["value / defaultValue", "string", "The Markdown source is the saved form."],
        ["onValueChange", "(value) => void", "Called on input and on each command."],
        ["onSlashCommand / onVariableCommand", "callback", "Shows those two commands."],
        ["…textarea props", "native", "Rows, name, aria-label and so on."]] },
      react: ["MarkdownEditor", "MarkdownToolbar"], mount: markdown },
  ] },
  { label: "Dashboard", components: [
    { name: "Card grid", entry: "dashboard", note: "Accent, title, copy and columns.",
      guide: { provide: "Cards with an ID and a title, a column count and an accessible name.",
        prefer: "Name the state in the eyebrow, since color only supports it.", avoid: "A different accent on every card." },
      usage: { module: "react/dashboard", more: [" It is the page around the grid: title, description, hero, metrics and sections."], properties: [
        ["ariaLabel", "string", "Accessible name of the grid."],
        ["cards", "{ id, title, accent?, eyebrow?, description?, content?, actions? }[]", "Accent is primary, secondary, success, warning, danger, neutral, orange or pink."],
        ["columns", "2 | 3 | 4", "Most columns. The grid drops to fewer by itself."],
        ["headingLevel", "2 | 3 | 4", "From the page outline."]] },
      react: ["DashboardCardGrid", "DashboardCanvasLayout"], mount: () => dashboard().DashboardCardGrid({ ariaLabel: "Example cards", columns: 3, headingLevel: 4, cards: [
      { id: "one", accent: "primary", eyebrow: "Primary", title: "Coverage", description: "Four pinned profiles." },
      { id: "two", accent: "secondary", eyebrow: "Secondary", title: "Consumers", description: "Read-only projections." },
      { id: "three", accent: "success", eyebrow: "Success", title: "Checks", description: "One owner for each key." }] }) },
    { name: "Primitives", entry: "dashboard", note: "Heading, text, divider, container and disclosure.",
      guide: { provide: "A kind and its content, and a title for a disclosure.",
        prefer: "Pick the heading level from the page outline.", avoid: "Restyling a primitive in a product." },
      usage: { module: "react/dashboard", properties: [
        ["kind", "'heading' | 'text' | 'divider' | 'container' | 'disclosure' | 'metric' | 'figure' | 'table' | 'note'", "The role. The rest of the props follow from it."],
        ["level", "1 to 4, or 1 to 6 for a disclosure", "Heading level."],
        ["columns", "2 | 3 | 4", "For container."],
        ["title, open, onToggle", "ReactNode, boolean, callback", "For disclosure."]] },
      react: ["DashboardPrimitive"], mount: dashboardPrimitives },
    { name: "Evidence", entry: "dashboard", note: "Metric, labeled figure, table and note.",
      guide: { provide: "A title, the data and its source. A figure also names both axes.",
        prefer: "Put the unit in the axis label or column heading.", avoid: "Filling a missing value with zero." },
      usage: { apply: [{ code: "DashboardPrimitive" }, " with kind ", { code: "metric" }, ", ", { code: "figure" }, ", ", { code: "table" }, " or ", { code: "note" }, ". A figure and a table need a ", { code: "source" }, ". A missing metric or cell reads Unknown."] },
      mount: dashboardEvidence },
    { name: "Range", entry: "dashboard/range", note: "Open, high, low and close on one scale.",
      guide: { provide: "A label and points with open, high, low and close values.",
        prefer: "Name the period and the unit nearby.", avoid: "This chart for a single series." },
      usage: { apply: [{ code: "createDashboardRange(document, { label, points })" }, ". Each point has a label, open, high, low and close."] },
      mount: range },
  ] },
  { label: "Content and navigation", components: [
    { name: "Tree", entry: "source-explorer", note: "Folders and files with ancestor guides.",
      guide: { provide: "Items with an ID and a path, the selected ID and an open callback.",
        prefer: "Keep file names as they are on disk.", avoid: "Hiding the file extension." },
      usage: { module: "react/tree", more: [" It heads a group of trees. Native pages use ", { code: "mountSourceExplorer" }, ", which adds the filter and arrow keys."], properties: [
        ["rows", "{ key, depth }[]", "Every visible row, in order. Ancestor guides come from it."],
        ["selectedKey", "string | null", "Draws the selected guide."],
        ["children", "TreeRow items", "Each holds a TreeDisclosure or TreeFileButton, then a TreeLabel."]] },
      react: ["TreeScope", "TreeSectionHeader"], mount: tree },
    { name: "Collection", entry: "collection-layout", note: "List, card and grid from one item.",
      guide: { provide: "A collection, its items, and the same layout name on both.",
        prefer: "Remember the layout a person chose.", avoid: "A fourth layout." },
      usage: { apply: ["Class ", { code: "agentic-collection" }, " on the list and ", { code: "agentic-collection-item" }, " on each entry, with the same ", { code: "data-layout" }, " of ", { code: "list" }, ", ", { code: "card" }, " or ", { code: "grid" }, ". ", { code: "mountCollectionLayoutPicker" }, " adds the selector. React pages use ", { code: "CollectionCardPreview" }, " for a card with a preview frame."] },
      react: ["CollectionCardPreview"], mount: collection },
    { name: "Media grid", entry: "collection-layout", note: "The same grid, holding pictures and clips that preview by themselves.",
      guide: { provide: "Upright tiles with a number, a control that pauses the previews, and a still picture under each clip.",
        prefer: "Color for the entries that stand out.", avoid: "A second grid in a host stylesheet." },
      usage: { apply: ["A collection with ", { code: "data-layout=\"grid\"" }, " and ", { code: "data-content=\"media\"" }, ". Set ", { code: "data-emphasis" }, " to ", { code: "strong" }, " or ", { code: "soft" }, ". Call ", { code: "bindCollectionPreviews" }, " for muted clips that play only in view and start paused under reduced motion."] },
      mount: mediaGrid },
    { name: "Data table", entry: "collection-layout", note: "Cells that fill or scroll their frame, with pinned panes and column widths.",
      guide: { provide: "A named frame, a native table, one heading for each column, and a width callback if columns resize.",
        prefer: "Pin the column that names each row.", avoid: "Centered text columns." },
      usage: { apply: ["Class ", { code: "agentic-table-frame" }, " on the scroll container and ", { code: "data-agentic-table-fit=\"container\"" }, " on the table. ", { code: "createFrozenPanes" }, " pins panes, and ", { code: "createColumnResizeHandle" }, " adds widths. React pages use ", { code: "TableToolbar" }, " and ", { code: "TableColumnHeader" }, "."] },
      react: ["TableToolbar"], mount: dataTable },
    { name: "Web app actions", entry: "toolbar.css", note: "Share, export and open file.",
      guide: { provide: "A click handler for each action.",
        prefer: "Keep the names “Share”, “Export” and “Open file”.", avoid: "Another icon for these actions." },
      usage: { module: "react/panels", properties: [
        ["action", "'share' | 'export' | 'openFile'", "Picks the icon. Your button supplies the name and the click handler."],
        ["className", "string", "Placement only."]] },
      react: ["WebAppActionIcon"], mount: webAppToolbar },
    { name: "Viewer", entry: "viewer", note: "Read and edit on the same surface.",
      guide: { provide: "The rendered content and, for editing, commit and cancel callbacks.",
        prefer: "Keep the person’s formatting.", avoid: "A separate edit screen for the same text." },
      usage: { module: "react/viewer", properties: [
        ["children", "ReactNode", "The rendered content."],
        ["editable", "boolean", "Set false for read-only."],
        ["editing / onEditingChange", "boolean / callback", "Controlled mode."],
        ["onCommit / onCancel", "callbacks", "You serialize and save."],
        ["activation", "'click' | 'manual'", "How editing starts."]] },
      react: ["ViewerSurface"], mount: viewer },
    { name: "Code block", entry: "viewer.css", note: "Code with its language and actions.",
      guide: { provide: "The language and the code, with optional actions.",
        prefer: "Offer Copy.", avoid: "Prose in a code block." },
      usage: { module: "react/viewer", properties: [
        ["language", "string", "Shown in the header."],
        ["children", "ReactNode", "Code, with your own syntax highlighting."],
        ["actions", "ReactNode", "Such as Copy."],
        ["selector", "{ value, options, onChange }", "Turns the language into a dropdown."],
        ["wrap", "boolean", "Wraps long lines."]] },
      react: ["CodeBlock"], mount: codeBlock },
    { name: "Map panel", entry: "map-panel", note: "Frame, markers and journeys around a map.",
      guide: { provide: "The map engine, the data, a fit callback and a visible credit.",
        prefer: "Name every marker after its place.", avoid: "An estimate drawn like a measured route." },
      usage: { apply: [{ code: "createMapPanel(document, { title, fitLabel, onFit, credit })" }, ", with ", { code: "createMapMarker" }, " and ", { code: "createMapRouteList" }, ". You bring the map engine."] },
      mount: mapPanel },
    { name: "Skills and commands", entry: "skills-commands", note: "A searchable command reference.",
      guide: { provide: "Entries with a token, a summary, and a subject, verb and object.",
        prefer: "Start each summary with a verb.", avoid: "Commands the person can’t use." },
      usage: { apply: [{ code: "mountSkillsCommandsReference(host, entries, sourceLabel)" }, "."] },
      mount: skills },
  ] },
  { label: "State and references", components: [
    { name: "Status tag", entry: "profile.css", note: "One state, named in words with an icon.",
      guide: { provide: "An intent and one or two words, with an optional icon.",
        prefer: "Say the state plainly, such as “Draft” or “Verified”.", avoid: "A tag that works as a button, or color without a word." },
      usage: { apply: ["Class ", { code: "agentic-status" }, " with ", { code: "data-intent" }, " of ", { code: "neutral" }, ", ", { code: "primary" }, ", ", { code: "info" }, ", ", { code: "success" }, ", ", { code: "warning" }, ", ", { code: "danger" }, " or ", { code: "example" }, "."] },
      mount: statusTags },
    { name: "Selection marks", entry: "profile.css", note: "Selected cards, active cells and paired references.",
      guide: { provide: "The selected or active state. The host turns each mark on and off.",
        prefer: "Use one mark on a surface.", avoid: "A second outline, offset or glow." },
      usage: { apply: [{ code: "agentic-selection-outline" }, " for a selected card, ", { code: "agentic-control-selected" }, " for a selected item, and ", { code: "agentic-grid-cell" }, " for cells with roving focus. Pair a reference with its cell through the same ", { code: "data-agentic-reference" }, " of 1, 2 or 3."] },
      mount: selectionMarks },
    { name: "Inline chip", entry: "inline-chip.css", note: "A short reference inside a line of text.",
      guide: { provide: "A link or label with a short name.",
        prefer: "Link the chip to the thing it names.", avoid: "A chip for status. Use a status tag." },
      usage: { apply: ["Class ", { code: "agentic-inline-chip" }, " on a link or span, with ", { code: "agentic-inline-chip-label" }, " inside."] },
      mount: inlineChip },
  ] },
]);

export function mountPreview(host, component) {
  // One broken preview reports itself and leaves the rest of the page working. The browser check fails on it.
  try {
    const nodes = component.mount(host);
    if (nodes) host.append(...[nodes].flat());
  } catch (error) {
    host.dataset.previewError = "";
    host.append(el("p", { role: "alert" }, `This preview could not start: ${error instanceof Error ? error.message : "unknown error"}`));
  }
}
