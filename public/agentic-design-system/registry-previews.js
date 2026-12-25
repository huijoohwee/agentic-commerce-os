// The one list of live component previews. Each entry mounts the owner's native runtime; none restyles it.
import { createCalendarNavigator } from "./calendar.mjs";
import { mountCollectionLayoutPicker } from "./collection-layout.js";
import { createDashboardRange } from "./dashboard-range.mjs";
import { createNativeDashboard } from "./dashboard.mjs";
import { createHoverPanel } from "./hover.js";
import { buildSettingsKeyTooltip, buildSettingsValueTooltip } from "./hover-text.js";
import { mountInlineEditor } from "./inline-editor.js";
import { createFieldTypeIcon, createKeyTypeValueRow, createKeyTypeValueRows } from "./key-type-value.js";
import { createColorPalette } from "./color.js";
import { createTabList } from "./floating-panel.js";
import { attachMarkdownEditor } from "./markdown.js";
import { enhanceSelect } from "./native-select.js";
import { createPanelSectionSummary, createPanelSectionsAction, setPanelSectionExpanded } from "./panel-section.js";
import { mountSkillsCommandsReference } from "./skills-commands.js";
import { mountSourceExplorer } from "./source-explorer.js";
import { createDesignIcon, createWebAppActionButton, updatePanelControlGroup, webAppActions } from "./toolbar-icons.js";
import { mountTransitControl } from "./transit-control.mjs";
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
        el("h4", {}, "Editor workspace"), el("p", {}, "Content stays inside the available stage.")),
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
  return el("div", { className: "agentic-table-frame", role: "region", tabIndex: 0, ariaLabel: "Example data table" }, grid);
}

const webAppToolbar = () => el("div", { className: "agentic-toolbar", role: "toolbar", ariaLabel: "Web app actions" },
  ...Object.keys(webAppActions).map(action => createWebAppActionButton(action)));

/** `entry` is the package export a consumer imports, and `react` names its React bindings. A mount returns nodes, or appends to its host. */
export const COMPONENT_GROUPS = Object.freeze([
  { label: "Panels and dialogs", components: [
    { name: "FloatingPanel", entry: "floating-panel", note: "Tabs, controls and focus in one shell.", react: ["FloatingPanelShell", "FloatingPanelCloseButton"], mount: openPanel },
    { name: "Tabs", entry: "floating-panel", note: "One selected tab, with arrow keys.", react: ["FloatingPanelTabs"], mount: tabs },
    { name: "Panel controls", entry: "toolbar.css", note: "Reset, minimize, restore and close.", react: ["PanelControlGroup", "PanelControlButton"], mount: panelControls },
    { name: "Editor workspace", entry: "panels.css", note: "MainPanel and BottomPanel around one stage.", mount: editorWorkspace },
    { name: "Panel sections", entry: "sections", note: "Sticky, collapsible groups that keep their inputs.", react: ["PanelTabHeader", "HeadingActions", "SettingsSectionHeader", "CollapsibleSection", "PanelDisclosure", "PanelScrollRegion", "ExpandCollapseAllButton"], mount: panelSections },
    { name: "Dialog", entry: "react/panels", note: "Modal confirmation with icon and text actions.", react: ["DialogShell", "DialogActionButton"], mount: dialog },
    { name: "Toolbar", entry: "toolbar.css", note: "Compact actions with accessible names.", react: ["CanvasToolIcon", "DesignIcon"], mount: toolbar },
  ] },
  { label: "Forms and menus", components: [
    { name: "Key, type, value rows", entry: "ktv", note: "One row for each value that can be edited alone.", react: ["KeyTypeValueRow", "KeyTypeValueRows"],
      mount: () => createKeyTypeValueRows({ rows: [numberRow("ktv-preview-minimum", "Capacity minimum"), numberRow("ktv-preview-maximum", "Capacity maximum")] }) },
    { name: "Dropdown", entry: "dropdown/native", note: "A native select with the shared menu.", react: ["SemanticSelect", "DropdownMenuSurface", "PanelMenuItem"], mount: dropdown },
    { name: "Hover help", entry: "hover", note: "The same help on hover and focus.", react: ["NativeTitleTooltip"], mount: hoverHelp },
    { name: "Inline editor", entry: "inline-editor", note: "One draft field; the host decides what to save.", mount: inlineEditor },
    { name: "Calendar", entry: "calendar", note: "Date choice within a limit.", mount: calendar },
    { name: "Transit control", entry: "transit-control", note: "Starting stop and time budget.", mount: transit },
    { name: "Color palette", entry: "color", note: "Swatches and channels for one hex value.", react: ["ColorPalette", "ColorPicker"], mount: colorPalette },
    { name: "Markdown editor", entry: "markdown", note: "Formatting commands on a plain text field.", react: ["MarkdownEditor", "MarkdownToolbar"], mount: markdown },
  ] },
  { label: "Dashboard", components: [
    { name: "Card grid", entry: "dashboard", note: "Accent, title, copy and columns.", react: ["DashboardCanvasLayout", "DashboardCardGrid"], mount: () => dashboard().DashboardCardGrid({ ariaLabel: "Example cards", columns: 3, headingLevel: 4, cards: [
      { id: "one", accent: "primary", eyebrow: "Primary", title: "Coverage", description: "Four pinned profiles." },
      { id: "two", accent: "secondary", eyebrow: "Secondary", title: "Consumers", description: "Read-only projections." },
      { id: "three", accent: "success", eyebrow: "Success", title: "Checks", description: "One owner for each key." }] }) },
    { name: "Primitives", entry: "dashboard", note: "Heading, text, divider, container and disclosure.", react: ["DashboardPrimitive"], mount: dashboardPrimitives },
    { name: "Range", entry: "dashboard/range", note: "Open, high, low and close on one scale.", mount: range },
  ] },
  { label: "Content and navigation", components: [
    { name: "Tree", entry: "source-explorer", note: "Folders and files with ancestor guides.", react: ["TreeScope", "TreeSectionHeader"], mount: tree },
    { name: "Collection", entry: "collection-layout", note: "List, card and grid from one item.", react: ["CollectionCardPreview"], mount: collection },
    { name: "Data table", entry: "collection-layout.css", note: "Headers and cells that fill or scroll their frame.", react: ["TableToolbar"], mount: dataTable },
    { name: "Web app actions", entry: "toolbar.css", note: "Share, export and open file.", react: ["WebAppActionIcon"], mount: webAppToolbar },
    { name: "Viewer", entry: "viewer", note: "Read and edit on the same surface.", react: ["ViewerSurface", "CodeBlock"], mount: viewer },
    { name: "Skills and commands", entry: "skills-commands", note: "A searchable command reference.", mount: skills },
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
