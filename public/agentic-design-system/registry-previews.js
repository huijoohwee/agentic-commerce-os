// One live preview for each component in the catalog. Each mounts the owner's native runtime; none restyles it.
import { createActionButton, setActionBusy } from "./action.js";
import { createCalendarNavigator } from "./calendar.mjs";
import { createColumnResizeHandle, createFrozenPanes, mountCollectionLayoutPicker } from "./collection-layout.js";
import { createDashboardRange } from "./dashboard-range.mjs";
import { createNativeDashboard } from "./dashboard.mjs";
import { createHoverPanel } from "./hover.js";
import { buildSettingsKeyTooltip, buildSettingsValueTooltip } from "./hover-text.js";
import { mountBottomSheet } from "./bottom-sheet.js";
import { COMPONENT_GROUPS as CATALOG } from "./component-catalog.js";
import { createNotice, createPlaceholder, createRegionMessage, notify } from "./feedback.js";
import { createField, createSwitch } from "./field.js";
import { mountInlineEditor } from "./inline-editor.js";
import { createFieldTypeIcon, createKeyTypeValueRow, createKeyTypeValueRows } from "./key-type-value.js";
import { createColorPalette } from "./color.js";
import { createTabList } from "./floating-panel.js";
import { createMapMarker, createMapPanel, createMapRouteList } from "./map-panel.js";
import { attachMarkdownEditor } from "./markdown.js";
import { enhanceSelect } from "./native-select.js";
import { bindContextMenu, bindMenuButton } from "./command-menu.js";
import { mountCommandRibbon } from "./command-ribbon.js";
import { openDialog, openFormDialog } from "./dialog.js";
import { createPanelSectionSummary, createPanelSectionsAction, setPanelSectionExpanded } from "./panel-section.js";
import { mountSkillsCommandsReference } from "./skills-commands.js";
import { mountSourceExplorer } from "./source-explorer.js";
import { createDesignIcon, createWebAppActionButton, updatePanelControlGroup, webAppActions } from "./toolbar-icons.js";
import { mountTransitControl } from "./transit-control.mjs";
import { createUsageNotes } from "./usage-notes.js";
import { attachViewerSurface } from "./viewer-surface.js";
import { createFillHandle, createFilterButton } from "./worksheet.js";
import { createReviewBar, describeChange, showReviewChange } from "./document-review.js";
import { createSlideBar, createSlideShow } from "./slide-deck.js";
import { createZoomControl } from "./zoom-control.js";
import { createNativeWidgetCard, WIDGET_CARD_CLASSES, WIDGET_CARD_LAYOUTS } from "./widget-card.js";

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
  return createActionButton({ label: "Open FloatingPanel", onAction: () => document.querySelector("#floating-panel-preview-trigger").click() });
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
  const answer = el("output", { ariaLive: "polite" }, "");
  return [
    createActionButton({ label: "Open dialog", onAction: () => openDialog({ title: "Clear this draft?", content: el("p", {}, "This preview changes nothing."),
      actions: [{ icon: "X", label: "Cancel" }, { icon: "Eraser", label: "Clear draft", tone: "destructive" }] }) }),
    createActionButton({ label: "Open form dialog", onAction: () => openFormDialog({ title: "Name this range", submitLabel: "Save name",
      fields: [{ key: "name", label: "Name", required: true, hint: "Start with a letter." }, { key: "scope", label: "Scope", kind: "select", options: ["Workbook", "Worksheet"] }],
      onSubmit({ name, scope }) {
        if (!/^[a-z]/iu.test(name)) throw new Error("Start the name with a letter.");
        answer.textContent = `${name}, for the ${scope.toLowerCase()}.`;
      } }) }), answer];
}

function commandMenu() {
  const chosen = el("output", { ariaLive: "polite" }, "Nothing chosen yet."), area = el("p", { tabIndex: 0 }, "Right-click here for the same menu."), trigger = createActionButton({ label: "Open menu" });
  const menu = { label: "Row commands", onSelect: id => { chosen.textContent = `Chosen: ${id}.`; }, items: [
    { id: "copy", label: "Copy", icon: "Copy", shortcut: "Ctrl+C" }, { id: "paste", label: "Paste", icon: "ClipboardPaste", shortcut: "Ctrl+V", disabled: true }, { separator: true },
    { label: "Insert", items: [{ id: "above", label: "Row above" }, { id: "below", label: "Row below" }] }, { id: "headings", label: "Show headings", checked: true }] };
  bindMenuButton(trigger, menu);
  bindContextMenu(area, () => menu);
  return [trigger, area, chosen];
}

function commandRibbon(host) {
  const root = el("div", { id: "command-ribbon-preview" }), log = el("output", { ariaLive: "polite" }, "Press a command."), state = { bold: false };
  host.append(root, log);
  const ribbon = mountCommandRibbon(root, { label: "Example ribbon", tabs: [
    { key: "home", label: "Home", groups: [
      { label: "Clipboard", columns: [{ id: "paste", label: "Paste", icon: "ClipboardPaste", size: "large", kind: "split", items: [{ id: "paste-values", label: "Paste values" }] },
        [{ id: "cut", label: "Cut", icon: "Scissors", size: "icon" }, { id: "copy", label: "Copy", icon: "Copy", size: "icon" }]] },
      { label: "Font", columns: [[[{ id: "size", label: "Font size", kind: "select", width: "narrow", options: [{ value: "11", label: "11" }, { value: "14", label: "14" }] }],
        [{ id: "bold", label: "Bold", icon: "Bold", size: "icon", kind: "toggle", shortcut: "Ctrl+B" }, { id: "fill", label: "Fill color", icon: "PaintBucket", size: "icon", kind: "color", clearLabel: "No fill" }]]] }] },
    { key: "view", label: "View", groups: [{ label: "Show", columns: [[{ id: "gridlines", label: "Gridlines", kind: "check" }, { id: "headings", label: "Headings", kind: "check" }]] }] }],
    onCommand(id, value) {
      if (id === "bold") state.bold = value;
      log.textContent = `${id}${value === undefined ? "" : `: ${value}`}`;
      ribbon.update({ bold: { pressed: state.bold }, ...(id === "fill" && value ? { fill: { color: value } } : {}) });
    } });
  ribbon.update({ fill: { color: "#f59e0b" }, gridlines: { checked: true }, headings: { checked: true } });
}

const zoomControl = () => createZoomControl({ label: "Preview zoom", onChange() {} }).element;

function worksheetMarks() {
  const cells = [["Item", "Amount"], ["Rent", "1,200"], ["Power", "90"]].map((row, r) => el("tr", {}, el("th", { scope: "row" }, String(r + 1)),
    ...row.map(text => el("td", { className: "agentic-grid-cell", role: "gridcell" }, text))));
  const grid = el("table", { role: "grid", ariaLabel: "Example worksheet" }, el("tbody", {}, ...cells)), last = grid.rows[2].cells[2], out = el("output", { ariaLive: "polite" }, "Drag the square in the last cell.");
  grid.dataset.agenticTableFit = "container";
  grid.rows[2].cells[0].dataset.agenticHeadingSelected = "";
  last.setAttribute("aria-selected", "true"); last.tabIndex = 0;
  grid.rows[0].cells[2].append(createFilterButton(document, { label: "Filter Amount" }));
  last.append(createFillHandle(document, { label: "Drag to fill", onMove() { out.textContent = "Filling…"; }, onCommit() { out.textContent = "Filled."; }, onCancel() { out.textContent = "Nothing filled."; } }));
  return [el("div", { className: "agentic-table-frame" }, grid), out];
}

function slideDeck() {
  let slides = [{ title: "Board update", notes: "Open with cash." }, { title: "Revenue grew 64%" }, { title: "Next steps", hidden: true }], current = 0;
  const stage = el("figure", { className: "agentic-slide-stage", ariaLabel: "Example slide" });
  const draw = () => {
    const page = el("p", {}, slides[current].title);
    page.dataset.agenticSlideTransition = slides[current].settings?.transition || "none";
    stage.toggleAttribute("data-agentic-slide-hidden", Boolean(slides[current].hidden));
    stage.replaceChildren(page);
    bar.update({ slides, current });
  };
  const change = values => { slides = slides.map((slide, index) => index === current ? { ...slide, ...values } : slide); draw(); };
  const bar = createSlideBar(document, {
    settings: [{ key: "transition", label: "Transition", options: [["", "None"], ["fade", "Fade"], ["slide-left", "Slide left"], ["wipe", "Wipe"]].map(([value, label]) => ({ value, label })) }],
    onSelect(index) { current = index; draw(); }, onNotes: notes => change({ notes }), onSetting: (key, value) => change({ settings: { [key]: value } }),
    onAction(action, index) {
      if (action === "hide") return change({ hidden: !slides[index].hidden });
      const next = [...slides];
      if (action === "remove") next.splice(index, 1);
      else if (action === "add") next.splice(index + 1, 0, { title: "New slide" });
      else if (action === "duplicate") next.splice(index + 1, 0, { ...slides[index] });
      else next.splice(index + (action === "later" ? 1 : -1), 0, ...next.splice(index, 1));
      current = { remove: Math.min(index, next.length - 1), earlier: index - 1 }[action] ?? index + 1;
      slides = next;
      draw();
    },
  });
  draw();
  const present = createActionButton({ label: "Present", onAction() {
    const shown = slides.filter(slide => !slide.hidden), from = Math.max(0, shown.indexOf(slides[current]));
    if (shown.length) createSlideShow(document, { count: shown.length, render: at => ({ element: el("p", { className: "agentic-document-page" }, shown[at].title), transition: shown[at].settings?.transition }) }).open(from);
  } });
  return [bar.element, stage, present];
}

function documentReview() {
  const by = { author: "Ana Lim", date: "2027-01-01T08:00:00Z" }, all = [{ kind: "delete", text: "March", ...by }, { kind: "insert", text: "April", ...by }];
  const mark = change => { const node = el(change.kind === "insert" ? "ins" : "del", { title: describeChange(change) }, change.text); node.dataset.agenticChange = change.kind; return node; };
  const line = el("p"), page = el("article", { className: "agentic-document-page", ariaLabel: "Example document page" }, line);
  let changes = all;
  const draw = () => { line.replaceChildren("The offer closes in ", ...changes.map(mark), "."); bar.update({ changes }); };
  const bar = createReviewBar(document, { onSelect: index => showReviewChange(page, index), onSettle(decision, index) {
    const settled = changes.filter((_, at) => index === undefined || at === index).filter(change => (change.kind === "insert") === (decision === "accept")).map(change => change.text);
    changes = changes.filter((_, at) => index !== undefined && at !== index);
    draw();
    if (!changes.length) line.textContent = `The offer closes in ${settled.join("") || "April"}.`;
  } });
  draw();
  return [bar.element, page];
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
  const trigger = createActionButton({ label: "Hover or focus for help" });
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
  const field = (label, control) => createField({ label, control }).element;
  const toggle = el("div", { className: "agentic-toggle-group", role: "group", ariaLabel: "Density" }, ...["Compact", "Default"].map((label, index) => {
    const button = el("button", { type: "button", onclick: () => { for (const item of toggle.children) item.ariaPressed = String(item === button); } }, label);
    button.ariaPressed = String(index === 1);
    return button;
  }));
  const layers = el("fieldset", { className: "agentic-checkbox-group", ariaLabel: "Layers" }, ...["Nodes", "Edges", "Labels"].map((label, index) =>
    el("label", {}, el("input", { type: "checkbox", checked: index < 2, disabled: index === 2 }), label)));
  const order = el("fieldset", { className: "agentic-checkbox-group", role: "radiogroup", ariaLabel: "Order" }, ...["Newest", "Oldest"].map((label, index) =>
    el("label", {}, el("input", { type: "radio", name: "form-preview-order", checked: index === 0 }), label)));
  return [field("Name", el("input", { type: "text", value: "Project brief" })),
    field("Stop", el("input", { type: "search", placeholder: "Find stop" })),
    field("Locked", el("input", { type: "text", value: "Read only", disabled: true })),
    field("Opacity", el("input", { type: "range", value: 60 })),
    el("div", { className: "agentic-dashboard-actions" }, toggle, layers, order)];
}

function actions() {
  const save = createActionButton({ label: "Save changes", icon: "Save", tone: "primary", onAction() {
    setActionBusy(save, true);
    setTimeout(() => setActionBusy(save, false), 1500);
  } });
  const locked = createActionButton({ label: "Unavailable" });
  locked.disabled = true;
  return el("div", { className: "agentic-dashboard-actions" }, save, createActionButton({ label: "Cancel" }),
    createActionButton({ label: "Delete draft", icon: "Eraser", tone: "destructive" }), locked);
}

function fields() {
  const input = (type, properties = {}) => el("input", { type, ...properties });
  const name = createField({ label: "Project name", control: input("text", { value: "Brief", required: true }), hint: "People see this in the list." });
  const email = createField({ label: "Contact email", note: "Optional", control: input("email", { value: "nobody" }) });
  email.setError("Add an @ and a domain, such as name@example.com.");
  const confidence = createField({ label: "Confidence", control: input("range", { value: 50, max: 100 }), format: value => `${value}%` });
  return [name.element, email.element, confidence.element];
}

function switches() {
  const status = el("p", { role: "status" }, "Autosave is on.");
  const autosave = createField({ label: "Autosave", hint: "Saves this draft every minute.",
    control: createSwitch({ checked: true, onChange(on) { status.textContent = `Autosave is ${on ? "on" : "off"}.`; } }) });
  return [autosave.element, createField({ label: "Cloud sync", control: createSwitch({ disabled: true }) }).element, status];
}

function notices() {
  const dismissible = createNotice({ intent: "success", message: "The export is ready.", onDismiss: () => dismissible.remove() });
  return [createNotice({ message: "This catalog is a draft." }), dismissible,
    createNotice({ intent: "warning", title: "Two tokens are behind", message: "This product pins an older release.", actions: [{ label: "Review" }] }),
    createNotice({ intent: "danger", title: "The upload failed", message: "The file is larger than 20 MB. Choose a smaller one." })];
}

function notifications() {
  const send = (label, onAction) => createActionButton({ label, onAction });
  return el("div", { className: "agentic-dashboard-actions" },
    send("Show success", () => notify({ intent: "success", message: "Copied to the clipboard." })),
    send("Show work, then done", () => {
      const id = notify({ message: "Exporting the view…", busy: true });
      setTimeout(() => notify({ id, intent: "success", message: "Exported the view." }), 2000);
    }),
    send("Show an error", () => notify({ intent: "danger", title: "Sync stopped", message: "Check your connection, then try again." })));
}

function regionMessages() {
  return [{ state: "loading", title: "Finding places…", lines: 2 },
    { state: "empty", icon: "Search", title: "No saved places", detail: "Places you save appear here.", action: { label: "Find a place", tone: "primary" } },
    { state: "error", title: "Places did not load", detail: "The connection was lost.", action: { label: "Try again", icon: "RotateCcw" } }]
    .map(options => el("div", { className: "agentic-panel-card" }, createRegionMessage(options)));
}

function progress() {
  const bar = properties => el("progress", { className: "agentic-progress", max: 100, ...properties });
  const behind = bar({ value: 82, ariaLabel: "Storage used" });
  behind.dataset.accent = "warning";
  return [createField({ label: "Uploading 3 files", control: bar({ value: 40 }) }).element, createField({ label: "Storage used", control: behind }).element,
    bar({ ariaLabel: "Preparing" }), el("p", { className: "agentic-busy", role: "status" }, "Checking 12 links…"), createPlaceholder({ lines: 3 })];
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
  el("span", { className: "agentic-inline-chip" }, el("span", { className: "agentic-inline-chip-label" }, "A reference that is long")), ". Press ",
  el("kbd", { className: "agentic-inline-chip" }, "/"), " to search.");

function widgetCard() {
  const { WidgetCardHeader, WidgetCardChoices, WidgetCardDrawing } = createNativeWidgetCard(document);
  const options = [["scope", "Scope"], ["budget", "Budget"], ["schedule", "Schedule"]].map(([id, label]) => ({ id, label })), chosen = new Set(["scope"]);
  const part = (name, data, ...children) => { const node = el("div", { className: WIDGET_CARD_CLASSES[name] }, ...children); Object.assign(node.dataset, data); return node; };
  const answer = el("p", { role: "status" }), refresh = () => { answer.textContent = options.filter(({ id }) => chosen.has(id)).map(({ label }) => label).join(", ") || "No answer yet."; };
  refresh();
  const choices = WidgetCardChoices({ options, selected: chosen, onToggle(id) { if (!chosen.delete(id)) chosen.add(id); refresh(); } });
  const card = part("root", {}, WidgetCardHeader({ title: "What should we settle first?", level: 4 }),
    part("body", { columns: "split" }, part("slot", { slot: "content" }, choices), part("slot", { slot: "output" }, answer)));
  const layouts = el("ul", { className: "agentic-collection", ariaLabel: "Card layouts" }, ...WIDGET_CARD_LAYOUTS.map(layout => {
    const item = el("li", { className: "agentic-collection-item" }, el("p", { className: "agentic-collection-title" }, layout), el("div", { className: "agentic-collection-preview" }, WidgetCardDrawing({ layout })));
    item.dataset.layout = "grid";
    return item;
  }));
  layouts.dataset.layout = "grid";
  return [card, layouts];
}

/** Keyed by the component's catalog name. A mount returns nodes, or appends to its host. */
export const PREVIEWS = Object.freeze({
  "FloatingPanel": openPanel, "Tabs": tabs, "Panel controls": panelControls, "Editor workspace": editorWorkspace, "Panel sections": panelSections,
  "Dialog": dialog, "Toolbar": toolbar, "Bottom sheet": bottomSheet,
  "Action": actions, "Field": fields, "Switch": switches, "Form controls": formControls,
  "Key, type, value rows": () => createKeyTypeValueRows({ rows: [numberRow("ktv-preview-minimum", "Capacity minimum"), numberRow("ktv-preview-maximum", "Capacity maximum")] }),
  "Dropdown": dropdown, "Hover help": hoverHelp, "Usage notes": usageNotes, "Inline editor": inlineEditor, "Calendar": calendar, "Transit control": transit,
  "Color palette": colorPalette, "Markdown editor": markdown,
  "Notice": notices, "Notifications": notifications, "Region message": regionMessages, "Progress": progress,
  "Card grid": () => dashboard().DashboardCardGrid({ ariaLabel: "Example cards", columns: 3, headingLevel: 4, cards: [
    { id: "one", accent: "primary", eyebrow: "Primary", title: "Coverage", description: "Four pinned profiles." },
    { id: "two", accent: "secondary", eyebrow: "Secondary", title: "Consumers", description: "Read-only projections." },
    { id: "three", accent: "success", eyebrow: "Success", title: "Checks", description: "One owner for each key." }] }),
  "Primitives": dashboardPrimitives, "Evidence": dashboardEvidence, "Range": range,
  "Tree": tree, "Collection": collection, "Media grid": mediaGrid, "Widget card": widgetCard, "Data table": dataTable, "Worksheet marks": worksheetMarks, "Document review": documentReview, "Slide deck": slideDeck, "Command menu": commandMenu, "Command ribbon": commandRibbon, "Zoom control": zoomControl, "Web app actions": webAppToolbar, "Viewer": viewer,
  "Code block": codeBlock, "Map panel": mapPanel, "Skills and commands": skills,
  "Status tag": statusTags, "Selection marks": selectionMarks, "Inline chip": inlineChip,
});

/** The catalog, with a live mount beside each component. */
export const COMPONENT_GROUPS = Object.freeze(CATALOG.map(({ label, components }) =>
  ({ label, components: components.map(component => ({ ...component, mount: PREVIEWS[component.name] })) })));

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
