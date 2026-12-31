import { mountSourceExplorer, createVarianceBar } from './source-explorer.js';
import { listDrafts } from './drafts.js';
import { PAGES, METRICS, PAGE_METRICS, COMPANY_INPUTS, OFFER_INPUTS, DEFAULT_TABLE_SETTINGS, DIMENSION_AXES, CHANNELS, REGIONS, BLOCK_TYPES, createCanvasBlock, interpolateMetricTokens, PLANNING_TOOLS, formatValue } from './planning-catalog.js';
import { loadPlans, savePlan, newSegment } from './planning-scenarios.js';
import { projectPlan, bucketPeriods, periodValue, sensitivity, previewFormulaOverride, effectiveCloseMonth, compareScenarioGroups, executePlanningCommand, mergeLedgerRows } from './planning-model.js';
import { node, button, select, labelled, renderGrid, describeCell, renderFormulaBar, renderTableSetup, renderSelectionSummary } from './planning-grid.js';
import { download, brief, exportPeriods, recordRows, showRecords, sourceDetail, actualsPage, cohortTable, extraPage, renderDownloadPanel, mountPlanningChart, mountPlanningPivot, renderActualsInspector, renderKpiSummary } from './planning-sources.js';
import { prepareViewStylesheet } from './workspace-view-styles.js';
import { bindPlanHistoryKeys, createPlanHistory } from './planning-history.js';

const styles = prepareViewStylesheet(new URL('./planning-explorer.css', import.meta.url).href);
let pending, workspace;
export async function openPlanning(host, hash) {
  pending ??= Promise.all([styles(), listDrafts().then(loadPlans)]).catch(err => { pending = null; throw err; });
  const [, plans] = await pending;
  if (location.hash.slice(1) !== hash) return;
  workspace ??= createWorkspace(host, plans);
  workspace.syncWebMcp(true);
  workspace.navigate(new URLSearchParams(hash.split('?')[1]).get('page'));
}

function createWorkspace(host, initial) {
  const plans = new Map(initial.map(p => [p.id, p])), dirty = new Set(), expanded = new Set(), saving = new Set(), recentExports = [];
  const histories = new Map(initial.map(p => [p.id, createPlanHistory(p)]));
  let compareId, current = initial[0].id, page = 'volume', scope, first = 0, last = 11, frequency = 'month', band = 10;
  let selection = null, rangeEnd = null, rangeMode = false, selectedValues = [], selectionCleared = false, focusTarget = null, segmentId = null;
  let allFormulasOpen = false, tablesCollapsed = false, chartOpen = false, chartStyle = 'area', chartMetric = null;
  let settingsOpen = false, downloadOpen = false, actualsOpen = false, blockKind = 'prose';
  let commandOpen = false, commandTool = PLANNING_TOOLS[0].name, commandInput = '', commandResult = null;
  let settings = { ...DEFAULT_TABLE_SETTINGS }, mcpCtrl = null, mcpActive = false, save, undoControl, redoControl;
  const handles = [], registerHandle = h => { if (h) handles.push(h); };
  const disposeHandles = () => { while (handles.length) handles.pop()?.destroy?.(); };
  const keepHandle = gen => h => { if (scope === gen) registerHandle(h); else h?.destroy?.(); };
  const defaultCommand = (toolName, p = plan(), ms = projectPlan(p)) => {
    const spec = PLANNING_TOOLS.find(t => t.name === toolName) ?? PLANNING_TOOLS[0];
    return spec.name === 'planning.explain.actuals'
      ? `/planning.explain.actuals @planning #actuals ${JSON.stringify({ metric: 'receipts', period: effectiveCloseMonth(p) || ms[0]?.period || p.start })}`
      : spec.defaultInvocation;
  };
  const restoreCellFocus = coords => {
    if (!focusTarget || !coords?.length) return;
    const target = focusTarget; focusTarget = null;
    for (const row of coords) for (const cell of row) {
      if (cell.key === target.key && cell.id === target.id && cell.group === target.group) {
        cell.button?.focus({ preventScroll: true }); return;
      }
    }
  };

  function syncWebMcp(enable) {
    const api = document.modelContext;
    if (!enable || !api?.registerTool) {
      if (mcpCtrl) { mcpCtrl.abort(); mcpCtrl = null; for (const t of PLANNING_TOOLS) api?.unregisterTool?.(t.name); }
      mcpActive = false; return;
    }
    if (mcpCtrl) return;
    const ctrl = mcpCtrl = new AbortController();
    Promise.all(PLANNING_TOOLS.map(t => api.registerTool({
      name: t.name, description: t.description, inputSchema: t.inputSchema,
      annotations: { readOnlyHint: true, untrustedContentHint: true, consequentialHint: false },
      execute: async args => executePlanningCommand({ name: t.name, arguments: args }, { plans, currentId: current }),
    }, { signal: ctrl.signal }))).then(() => { if (mcpCtrl === ctrl) mcpActive = true; }).catch(() => {
      if (mcpCtrl === ctrl) { ctrl.abort(); mcpCtrl = null; mcpActive = false; }
    });
  }
  window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#vendor-planning')) syncWebMcp(false); });
  window.addEventListener('pagehide', () => syncWebMcp(false));

  const plan = () => plans.get(current);
  const history = () => histories.get(current);
  const syncHistoryControls = () => {
    if (undoControl) undoControl.disabled = !history()?.canUndo();
    if (redoControl) redoControl.disabled = !history()?.canRedo();
  };
  const applyHistory = direction => {
    const live = plan(), restored = history()?.[direction]();
    if (!restored) return;
    restored.revision = live.revision;
    plans.set(current, restored); dirty.add(current); header();
    say(direction === 'undo' ? 'Scenario edit undone' : 'Scenario edit restored');
    syncHistoryControls(); render();
  };
  const status = node('p'); status.setAttribute('role', 'status');
  const controls = node('div', undefined, 'agentic-model-controls'), shell = node('div', undefined, 'agentic-model-workspace');
  const sidebar = node('nav'), tree = node('div'), content = node('article');
  sidebar.setAttribute('aria-label', 'Planning navigation');
  const explorer = node('details'), wide = matchMedia('(min-width: 48rem)');
  explorer.open = wide.matches;
  wide.addEventListener('change', () => { explorer.open = wide.matches; });
  explorer.append(node('summary', 'Explorer'), tree); sidebar.append(explorer); shell.append(sidebar, content);
  host.replaceChildren(controls, status, shell);

  bindPlanHistoryKeys(host.ownerDocument, host, {
    onSearch: () => { explorer.open = true; tree.querySelector('input[type="search"]')?.focus(); },
    onUndo: () => applyHistory('undo'), onRedo: () => applyHistory('redo'),
  });

  const items = () => [...PAGES, ...plan().segments.map(s => ({ id: 'source-' + s.id, name: 'Source files/Offer assumptions/' + s.name.replaceAll('/', ' ∕ ') }))];
  const go = id => { if (!wide.matches) explorer.open = false; location.hash = 'vendor-planning?page=' + encodeURIComponent(id); };
  const showTree = () => mountSourceExplorer(tree, { items: items(), label: 'Planning pages and source files', selectedId: page, onOpen: go });
  const say = text => { status.textContent = text; };
  const mark = () => {
    history()?.record(plan()); dirty.add(current); say('Unsaved scenario changes');
    if (save) save.disabled = false; syncHistoryControls();
  };

  function header() {
    controls.replaceChildren();
    const picker = select([...plans.values()].map(p => [p.id, p.name]), current, id => {
      current = id; selection = null; rangeEnd = null; selectionCleared = false; focusTarget = null; segmentId = null; commandInput = '';
      if (!items().some(i => i.id === page)) page = 'volume';
      showTree(); header(); render();
    });
    save = button('Save scenario', async () => {
      const id = current, draft = plan(), snapshot = structuredClone(draft);
      if (saving.has(id)) return;
      saving.add(id); save.disabled = true;
      try {
        const saved = await savePlan(snapshot), unchanged = JSON.stringify(draft) === JSON.stringify(snapshot);
        draft.revision = saved.revision; histories.get(id)?.refresh(draft); if (unchanged) dirty.delete(id);
        if (id === current) { header(); say(unchanged ? 'Saved scenario revision ' + saved.revision : 'Newer edits are unsaved'); }
      } catch (err) { if (id === current) say(err.message); }
      finally { saving.delete(id); if (id === current) save.disabled = !dirty.has(id); }
    });
    save.disabled = !dirty.has(current) || saving.has(current);
    undoControl = button('Undo', () => applyHistory('undo'));
    redoControl = button('Redo', () => applyHistory('redo'));
    controls.append(
      labelled('Scenario', picker),
      labelled('Switch page', select(items().map(i => [i.id, i.name]), page, id => go(id))),
      button('Duplicate scenario', () => {
        if (plans.size >= 16) { say('This workspace supports 16 scenarios.'); return; }
        const clone = structuredClone(plan());
        clone.id = crypto.randomUUID(); clone.name = clone.name.slice(0, 100) + ' copy'; clone.revision = 0;
        plans.set(clone.id, clone); histories.set(clone.id, createPlanHistory(clone)); current = clone.id; dirty.add(current); header(); showTree(); render();
      }),
      undoControl, redoControl, save,
      button('Reload saved scenarios', async () => {
        if (dirty.size && !window.confirm('Discard unsaved scenario changes on this device?')) return;
        try {
          const loaded = await loadPlans([]);
          plans.clear(); dirty.clear(); histories.clear();
          for (const p of loaded) { plans.set(p.id, p); histories.set(p.id, createPlanHistory(p)); }
          if (!plans.has(current)) current = loaded[0].id;
          selection = null; rangeEnd = null; selectionCleared = false; focusTarget = null; segmentId = null; commandInput = ''; header(); navigate(page);
        } catch (err) { say(err.message); }
      }),
      button(tablesCollapsed ? 'Expand all tables' : 'Collapse all tables', () => { tablesCollapsed = !tablesCollapsed; header(); render(); }),
    );
    const close = effectiveCloseMonth(plan());
    syncHistoryControls();
    say((dirty.has(current) ? 'Unsaved scenario' : 'Saved revision ' + plan().revision) + ' · ' + plan().currency + (close ? ' · Last close ' + close : '') + ' · Estimates, demand unvalidated');
  }

  function numberInput(owner, key, spec) {
    const el = node('input');
    el.type = 'number'; el.min = spec.unit === 'period' ? '1' : '0'; el.max = String(spec.max);
    el.step = ['count', 'period'].includes(spec.unit) ? '1' : 'any'; el.value = owner[key]; el.required = true;
    el.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); el.blur(); } else if (event.key === 'Escape') el.value = owner[key]; };
    el.onchange = () => { if (!el.reportValidity()) { el.value = owner[key]; return; } owner[key] = el.valueAsNumber; mark(); };
    return labelled(spec.label + (spec.unit === 'money' ? ' (' + plan().currency + ')' : spec.unit === '%' ? ' (%)' : ''), el);
  }
  function addForm(title, owner, fields) {
    const fieldset = node('fieldset'), group = node('div', undefined, 'agentic-model-controls');
    fieldset.append(node('legend', title), group); content.append(fieldset);
    for (const [key, spec] of Object.entries(fields)) group.append(numberInput(owner, key, spec));
  }
  function editText(owner, key, label, onChange) {
    const el = node('input'); el.value = owner[key]; el.maxLength = 120; el.required = true;
    el.onchange = () => { if (!el.value.trim()) { el.value = owner[key]; return; } owner[key] = el.value.trim(); mark(); onChange?.(); };
    return labelled(label, el);
  }
  function assumptions() {
    const p = plan(), intro = node('div', undefined, 'agentic-model-controls'), start = node('input');
    start.type = 'month'; start.value = p.start;
    start.onchange = () => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start.value) || +start.value.slice(0, 4) < 1000 || +start.value.slice(0, 4) > 9997) { start.value = p.start; return; }
      p.start = start.value; selection = null; rangeEnd = null; selectionCleared = false; commandInput = ''; mark(); header();
    };
    intro.append(editText(p, 'name', 'Scenario name', header), labelled('First model month', start), button('Add offer', () => {
      if (p.segments.length >= 8) { say('A scenario supports eight offers.'); return; }
      const s = newSegment('Offer ' + (p.segments.length + 1), p.segments.length);
      p.segments.push(s); segmentId = s.id; mark(); showTree(); render();
    }));
    const s = p.segments.find(seg => seg.id === segmentId) ?? p.segments[0], choose = node('div', undefined, 'agentic-model-controls');
    choose.append(
      labelled('Offer segment', select(p.segments.map(seg => [seg.id, seg.name]), s.id, id => { segmentId = id; render(); })),
      editText(s, 'name', 'Offer name', () => { showTree(); render(); }),
      labelled('Channel', select(CHANNELS.map(c => [c, c]), s.channel ?? 'Direct', v => { s.channel = v; mark(); render(); })),
      labelled('Region', select(REGIONS.map(r => [r, r]), s.region ?? 'Domestic', v => { s.region = v; mark(); render(); })),
    );
    content.append(intro, choose);
    addForm('Offer drivers', s, OFFER_INPUTS);
    addForm('Operating assumptions', p.company, COMPANY_INPUTS);
  }

  function periodControls(months, keysForDownload) {
    const p = plan(), bar = node('div', undefined, 'agentic-model-controls');
    const options = months.map((m, i) => [String(i), m.period]), closeOptions = [['', 'None (Forecast only)'], ...months.map(m => [m.period, m.period])];
    const changed = () => { selection = null; rangeEnd = null; selectionCleared = false; render(); };
    bar.append(
      labelled('From month', select(options, String(first), v => { first = +v; last = Math.max(last, first); changed(); })),
      labelled('Through month', select(options, String(last), v => { last = +v; first = Math.min(first, last); changed(); })),
      labelled('Period grouping', select([['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly']], frequency, v => { frequency = v; changed(); })),
      labelled('Last close', select(closeOptions, p.closeMonth ?? '', v => { p.closeMonth = v || null; mark(); header(); render(); })),
    );
    if (keysForDownload) {
      renderDownloadPanel(bar, {
        plan: p, groups: bucketPeriods(months, months[first].period, months[last].period, frequency),
        keys: keysForDownload, months: months.slice(first, last + 1), recentExports, open: downloadOpen,
        onToggle: val => { downloadOpen = val; },
        onExported: rec => { recentExports.unshift(rec); downloadOpen = true; say(`Downloaded ${rec.file}`); render(); },
        onImported: async (pending, file) => {
          const target = current, updated = await Promise.resolve(pending).catch(error => { say(`Import failed: ${error.message}`); }), same = updated && JSON.stringify(updated) === JSON.stringify(plans.get(target));
          if (same) say(`${file} matches this plan. Nothing changed.`); else if (updated) { plans.set(target, updated); mark(); header(); say(`Imported ${file}; scenario changes are unsaved.`); render(); }
        }, onImportError: message => say(`Import failed: ${message}`),
      });
    }
    content.append(bar);
  }

  const updateAxis = (val, keepMenu = false) => {
    if (keepMenu) settingsOpen = true;
    if (selection?.id) selection = { key: selection.key, group: selection.group };
    settings = { ...settings, dimensionAxis: val }; render();
  };

  function renderSettingsMenu(keys, months) {
    const menu = node('details', undefined, 'agentic-table-settings'), panel = node('div', undefined, 'agentic-settings-grid');
    menu.open = settingsOpen; menu.ontoggle = () => { settingsOpen = menu.open; };
    const toggleBox = (label, prop) => {
      const box = node('input'); box.type = 'checkbox'; box.checked = Boolean(settings[prop]);
      box.onchange = () => { settingsOpen = true; settings = { ...settings, [prop]: box.checked }; render(); };
      return labelled(label, box);
    };
    const openTo = select([['default', 'Default'], ['collapsed', 'Collapsed'], ['expanded', 'Expanded']], settings.rowsOpenTo, val => {
      settingsOpen = true; settings = { ...settings, rowsOpenTo: val }; expanded.clear();
      if (val === 'expanded') for (const k of keys) if (Object.hasOwn(months[0].segments[0].data, k)) expanded.add(k);
      render();
    });
    const otherPlans = [...plans.values()].filter(o => o.id !== current && o.currency === plan().currency).map(o => [o.id, o.name]);
    const validCompare = otherPlans.some(([id]) => id === settings.compareScenarioId) ? settings.compareScenarioId : '';
    const filterInput = node('input');
    filterInput.type = 'search'; filterInput.placeholder = 'Filter metrics or offers'; filterInput.value = settings.filterQuery;
    filterInput.oninput = () => {
      const pos = filterInput.selectionStart ?? filterInput.value.length;
      settingsOpen = true; settings = { ...settings, filterQuery: filterInput.value }; render();
      const next = content.querySelector('.agentic-settings-grid input[type="search"]');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    };
    panel.append(
      labelled('Dimension breakdown', select(DIMENSION_AXES, settings.dimensionAxis, v => updateAxis(v, true))),
      labelled('View mode', select([['grid', 'Spreadsheet grid'], ['pivot', 'Multi-dimensional pivot']], settings.viewMode, v => { settingsOpen = true; settings = { ...settings, viewMode: v }; render(); })),
      labelled('Compare scenario', select([['', 'None'], ...otherPlans], validCompare, v => { settingsOpen = true; settings = { ...settings, compareScenarioId: v }; render(); })),
      toggleBox('Show formula bar', 'showFormulaBar'), toggleBox('Show dimension headers', 'showDimensionHeaders'),
      toggleBox('Subtotals below details', 'subtotalsBelow'), labelled('Rows open to', openTo),
      toggleBox('Show total columns', 'showTotals'), toggleBox('Total columns after details', 'totalsAfter'),
      toggleBox('Pin total columns', 'pinTotals'), toggleBox('Wrap column headings', 'wrapHeaders'),
      toggleBox('Color by sign', 'colorBySign'), labelled('Filter items', filterInput),
    );
    menu.append(node('summary', 'Table settings'), panel);
    return menu;
  }

  function renderCanvasBlocks(months, keys, generation) {
    const p = plan(), groups = bucketPeriods(months, months[first].period, months[last].period, frequency);
    const wrap = node('section', undefined, 'agentic-canvas-blocks'), bar = node('div', undefined, 'agentic-model-controls');
    wrap.setAttribute('aria-label', 'Workbook canvas blocks');
    bar.append(labelled('Add block', select(BLOCK_TYPES, blockKind, v => { blockKind = v; })), button('Insert block', () => {
      const list = (p.blocks ??= {})[page] ??= [];
      if (list.length >= 12) { say('A page supports up to 12 canvas blocks.'); return; }
      list.push(createCanvasBlock(blockKind, keys.includes('recurring') ? 'recurring' : keys[0])); mark(); render();
    }));
    wrap.append(bar);
    const list = p.blocks?.[page] ?? [];
    list.forEach((blk, idx) => {
      const card = node('article', undefined, 'agentic-canvas-card'), head = node('div', undefined, 'agentic-model-controls');
      const up = button('Move up', () => { if (idx > 0) { [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]]; mark(); render(); } });
      const down = button('Move down', () => { if (idx < list.length - 1) { [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]]; mark(); render(); } });
      up.disabled = idx === 0; down.disabled = idx === list.length - 1;
      head.append(node('strong', blk.title || BLOCK_TYPES.find(([k]) => k === blk.kind)?.[1] || 'Canvas block'));
      if (blk.kind === 'chart') head.append(labelled('Block metric', select(keys.map(k => [k, METRICS[k].label]), keys.includes(blk.metricKey) ? blk.metricKey : keys[0], v => { blk.metricKey = v; mark(); render(); })));
      head.append(up, down, button('Remove block', () => { list.splice(idx, 1); mark(); render(); }));
      card.append(head);
      if (blk.kind === 'prose') {
        const area = node('textarea'), preview = node('p', '', 'agentic-narrative-preview'), chips = node('div', undefined, 'agentic-model-controls');
        area.rows = 2; area.maxLength = 4000; area.value = blk.text; area.setAttribute('aria-label', 'Narrative template');
        const syncProse = () => {
          const out = interpolateMetricTokens(area.value, groups, p.currency);
          preview.textContent = out.text;
          chips.replaceChildren(...out.tokens.map(t => node('span', `${t.token} · ${t.label}: ${t.formatted}`, 'agentic-period-badge agentic-mono')));
        };
        area.oninput = () => { blk.text = area.value; mark(); syncProse(); };
        syncProse(); card.append(labelled('Narrative template', area), preview, chips);
      } else if (blk.kind === 'kpi') {
        const kpiHost = node('div');
        renderKpiSummary(kpiHost, keys.slice(0, 4).map(k => ({ id: `${blk.id}-${k}`, label: METRICS[k].label, value: formatValue(periodValue(groups.at(-1), k), METRICS[k].unit, p.currency) })));
        card.append(kpiHost);
      } else if (blk.kind === 'chart') {
        const mKey = keys.includes(blk.metricKey) ? blk.metricKey : keys[0], chartBox = node('div', undefined, 'agentic-planning-chart');
        card.append(chartBox);
        void mountPlanningChart(chartBox, {
          type: 'area', tone: 'blue',
          series: groups.map(g => { const v = periodValue(g, mKey) ?? 0; return { label: g.label, tickLabel: g.label.slice(-5), value: v, detail: formatValue(v, METRICS[mKey].unit, p.currency) }; }),
        }).then(keepHandle(generation)).catch(() => {});
      } else if (blk.kind === 'pivot') {
        const pivotBox = node('div', undefined, 'agentic-pivot-host');
        card.append(pivotBox);
        void mountPlanningPivot(pivotBox, { groups, keys, currency: p.currency, axis: settings.dimensionAxis }).then(keepHandle(generation)).catch(() => {});
      }
      wrap.append(card);
    });
    content.append(wrap);
  }

  function renderCommandPanel(months) {
    const p = plan(), activeCmd = commandInput || defaultCommand(commandTool, p, months);
    const details = node('details', undefined, 'agentic-command-panel'), row = node('div', undefined, 'agentic-model-controls');
    details.open = commandOpen; details.ontoggle = () => { commandOpen = details.open; };
    const picker = select(PLANNING_TOOLS.map(t => [t.name, t.title]), commandTool, val => {
      commandTool = val; commandInput = defaultCommand(val, p, months); commandOpen = true; render();
    });
    const inv = node('input');
    inv.type = 'text'; inv.maxLength = 320; inv.value = activeCmd; inv.setAttribute('aria-label', 'Planning invocation');
    inv.oninput = () => { commandInput = inv.value; };
    row.append(
      labelled('Planning capability', picker), labelled('Planning invocation', inv),
      button('Run command', () => { commandOpen = true; commandResult = executePlanningCommand(inv.value, { plans, currentId: current }); render(); }),
      node('span', mcpActive ? `WebMCP · ${PLANNING_TOOLS.length} tools active` : 'WebMCP · browser-local runner', 'agentic-period-badge'),
    );
    details.append(node('summary', 'Commands & WebMCP'), row);
    if (commandResult) details.append(node('p', `${commandResult.summary} (${commandResult.provenance})`), node('pre', JSON.stringify(commandResult, null, 2)));
    content.append(details);
  }

  function grid(months, keys, blockTitle, generation) {
    const p = plan(), groups = bucketPeriods(months, months[first].period, months[last].period, frequency);
    if (page === 'volume' && wide.matches && matchMedia('(min-width: 64rem)').matches && settings.rowsOpenTo === 'default' && !expanded.size)
      for (const key of keys.slice(0, 4)) if (Object.hasOwn(months[0].segments[0].data, key)) expanded.add(key);
    if (!selectionCleared && (!selection || !keys.includes(selection.key) || !groups.some(g => g.label === selection.group))) {
      selection = { key: keys[0], group: groups[0].label }; rangeEnd = null;
      const v0 = periodValue(groups[0], keys[0]); selectedValues = v0 == null ? [] : [v0];
    } else if (selection && (!keys.includes(selection.key) || !groups.some(g => g.label === selection.group))) {
      selection = { key: keys[0], group: groups[0].label }; rangeEnd = null; selectionCleared = false;
      const v0 = periodValue(groups[0], keys[0]); selectedValues = v0 == null ? [] : [v0];
    }
    const blockBar = node('div', undefined, 'agentic-table-toolbar agentic-block-header');
    const setupBtn = button('Show table setup', () => { settings = { ...settings, showSetup: !settings.showSetup }; render(); });
    setupBtn.setAttribute('aria-expanded', String(settings.showSetup));
    const formulasBtn = button(settings.showFormulas ? 'Hide formulas' : 'Show formulas', () => { settings = { ...settings, showFormulas: !settings.showFormulas }; render(); });
    formulasBtn.setAttribute('aria-expanded', String(settings.showFormulas));
    const rangeBtn = button(rangeMode ? 'Range select: On' : 'Range select', () => { rangeMode = !rangeMode; render(); });
    rangeBtn.setAttribute('aria-pressed', String(rangeMode));
    const chartBtn = button(chartOpen ? 'Hide chart' : 'Show chart', () => { chartOpen = !chartOpen; render(); });
    chartBtn.setAttribute('aria-expanded', String(chartOpen));
    blockBar.append(node('strong', blockTitle), node('span', `${months[first].period} → ${months[last].period}`, 'agentic-period-badge agentic-mono'),
      setupBtn, formulasBtn, rangeBtn, chartBtn, renderSettingsMenu(keys, months));
    content.append(blockBar);
    if (tablesCollapsed) { content.append(node('p', 'Table collapsed. Select Expand all tables to view rows and formulas.')); return; }

    if (chartOpen) {
      const activeKey = keys.includes(chartMetric) ? chartMetric : keys[0], chartControls = node('div', undefined, 'agentic-model-controls');
      chartControls.append(
        labelled('Chart metric', select(keys.map(k => [k, METRICS[k].label]), activeKey, k => { chartMetric = k; render(); })),
        labelled('Chart style', select([['area', 'Area'], ['line', 'Line'], ['column', 'Column']], chartStyle, s => { chartStyle = s; render(); })),
      );
      const chartHost = node('div', undefined, 'agentic-planning-chart');
      content.append(chartControls, chartHost);
      void mountPlanningChart(chartHost, {
        type: chartStyle, tone: 'blue',
        series: groups.map(g => { const val = periodValue(g, activeKey) ?? 0; return { label: g.label, tickLabel: g.label.slice(-5), value: val, detail: formatValue(val, METRICS[activeKey].unit, p.currency) }; }),
      }).then(keepHandle(generation)).catch(() => {});
    }

    const openActuals = sel => { if (sel) selection = sel; actualsOpen = true; render(); };
    const inspector = node('p', undefined, 'agentic-cell-inspector');
    inspector.setAttribute('aria-label', 'Cell formula'); inspector.setAttribute('aria-live', 'polite');
    inspector.textContent = describeCell(selection, groups, p.currency);
    content.append(inspector);

    if (settings.showFormulaBar) {
      const formulaHost = node('div'); content.append(formulaHost);
      renderFormulaBar(formulaHost, {
        selection, groups, plan: p, allFormulasOpen,
        onOpenAllFormulas: () => { allFormulasOpen = !allFormulasOpen; render(); },
        onNavigatePage: go, onInspectActuals: openActuals,
        onApplyOverride: (metricKey, expr, report) => {
          const check = previewFormulaOverride(metricKey, expr, p);
          if (!check.ok) { report(check.reason); say(check.reason); return; }
          p.overrides = { ...(p.overrides ?? {}), [metricKey]: check.expression }; mark(); render();
        },
        onResetOverride: metricKey => { if (p.overrides) delete p.overrides[metricKey]; mark(); render(); },
      });
    }
    if (actualsOpen) {
      renderActualsInspector(content, {
        plan: p, selection, groups,
        onImportLedger: entries => {
          p.ledger = mergeLedgerRows(p.ledger, entries);
          mark(); say(`Imported ${entries.length} ledger ${entries.length === 1 ? 'entry' : 'entries'}.`); render();
        },
        onClose: () => { actualsOpen = false; render(); },
      });
    }

    const summaryBar = node('div', undefined, 'agentic-selection-summary');
    summaryBar.setAttribute('role', 'region'); summaryBar.setAttribute('aria-label', 'Selection summary');
    renderSelectionSummary(summaryBar, selectedValues);

    const bodyLayout = node('div', undefined, settings.showSetup ? 'agentic-table-split' : 'agentic-table-single');
    if (settings.showSetup) {
      renderTableSetup(bodyLayout, {
        keys, plan: p, groups, selection, currency: p.currency, frequency, settings,
        onUpdateSettings: patch => { settings = { ...settings, ...patch }; render(); },
        onChangeAxis: val => updateAxis(val), onNavigatePage: go,
        onSelectMetric: metricKey => {
          selection = { key: metricKey, group: groups[0].label }; rangeEnd = null; selectionCleared = false;
          const v = periodValue(groups[0], metricKey); selectedValues = v == null ? [] : [v]; render();
        },
      });
    }
    const comparePlan = settings.compareScenarioId && settings.compareScenarioId !== p.id ? plans.get(settings.compareScenarioId) : null;
    const compareMap = comparePlan?.currency === p.currency
      ? compareScenarioGroups(groups, bucketPeriods(projectPlan(comparePlan), months[first].period, months[last].period, frequency), keys)
      : null;

    const gridHost = node('div', undefined, 'agentic-grid-pane');
    let gridCoords = null;
    if (settings.viewMode === 'pivot') {
      gridHost.classList.add('agentic-pivot-host');
      void mountPlanningPivot(gridHost, { groups, keys, currency: p.currency, axis: settings.dimensionAxis }).then(keepHandle(generation)).catch(() => {});
    } else {
      gridCoords = renderGrid(gridHost, {
        keys, groups, currency: p.currency, expanded, selection, rangeEnd, rangeMode, settings, compareMap,
        onInspectActuals: openActuals,
        onEditCell: (cell, expr, report) => {
          const check = previewFormulaOverride(cell.key, expr, p);
          if (!check.ok) { report(check.reason); say(check.reason); return; }
          p.overrides = { ...(p.overrides ?? {}), [cell.key]: check.expression }; selection = cell; focusTarget = cell; mark(); render();
        },
        isCurrent: () => scope === generation,
        onOpenLinkedPage: (metricKey, linked) => { const next = linked.find(item => item.id !== page) ?? linked[0]; if (next) go(next.id); },
        onSelect: (next, extend, coords) => {
          if (!next) {
            selection = null; rangeEnd = null; selectedValues = []; selectionCleared = true; focusTarget = null;
            render(); return;
          }
          selectionCleared = false; focusTarget = next;
          if (extend && selection) {
            rangeEnd = next;
            const find = t => {
              for (let r = 0; r < coords.length; r++) for (let c = 0; c < coords[r].length; c++) {
                const x = coords[r][c]; if (x.key === t.key && x.id === t.id && x.group === t.group) return [r, c];
              }
              return null;
            };
            const a = find(selection), b = find(next);
            if (a && b) {
              const vals = [];
              for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r++) {
                for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c++) if (coords[r][c].value != null) vals.push(coords[r][c].value);
              }
              selectedValues = vals;
            }
          } else {
            selection = next; rangeEnd = null;
            const v = next.value !== undefined ? next.value : periodValue(groups.find(g => g.label === next.group) ?? groups[0], next.key, next.id);
            selectedValues = v == null ? [] : [v];
          }
          render();
        },
        onExpand: key => {
          if (!expanded.delete(key)) expanded.add(key);
          if (selection?.id && !expanded.has(selection.key)) { selection = null; selectionCleared = false; }
          render();
        },
      });
    }
    bodyLayout.append(gridHost);
    content.append(bodyLayout, summaryBar);
    restoreCellFocus(gridCoords);
    const details = node('details'), list = node('ul');
    details.append(node('summary', 'Formula directory'), list);
    for (const key of keys) list.append(node('li', METRICS[key].label + ' · ' + (months[0].formulas[key]?.expression ?? 'Scenario input')));
    content.append(details, button('Export monthly values', () => exportPeriods(p, months.slice(first, last + 1), keys, METRICS)));
  }

  function unitTools(months) {
    const p = plan(), segment = p.segments.find(s => s.id === segmentId) ?? p.segments[0], bar = node('div', undefined, 'agentic-model-controls');
    bar.append(labelled('Adjust offer', select(p.segments.map(s => [s.id, s.name]), segment.id, v => { segmentId = v; render(); })));
    for (const key of ['price', 'cost', 'churn', 'cac']) {
      const spec = OFFER_INPUTS[key], range = node('input'), out = node('output');
      range.type = 'range'; range.min = '0'; range.max = String(Math.min(spec.max, Math.max(segment[key] * 2, key === 'churn' ? 20 : 100)));
      range.step = '0.01'; range.value = segment[key]; out.textContent = formatValue(segment[key], spec.unit, p.currency);
      range.oninput = () => { segment[key] = range.valueAsNumber; out.textContent = formatValue(segment[key], spec.unit, p.currency); mark(); refreshResults(projectPlan(p)); };
      const wrap = labelled(spec.label, range); wrap.append(out); bar.append(wrap);
    }
    const result = node('section'), detail = node('p'), meter = node('meter');
    const refreshResults = series => {
      const val = series[last].data.multiple;
      detail.textContent = series[last].period + ' · Estimated lifetime value / acquisition cost ' + formatValue(val, 'ratio', p.currency) + ' · Scenario target ' + p.company.target + '×';
      meter.min = 0; meter.max = Math.max(1, p.company.target * 2, val ?? 0); meter.value = val ?? 0; meter.hidden = val === null;
      meter.setAttribute('aria-label', 'Value compared to scenario target');
      result.replaceChildren();
      const groups = bucketPeriods(series, series[first].period, series[last].period, frequency);
      const info = node('p'); info.setAttribute('aria-label', 'Cell formula'); result.append(info);
      const keys = PAGE_METRICS.unit;
      const s = selectionCleared ? null : (selection && keys.includes(selection.key) && groups.some(g => g.label === selection.group) ? selection : { key: 'arpu', group: groups[0].label });
      info.textContent = describeCell(s, groups, p.currency);
      const unitCoords = renderGrid(result, {
        keys, groups, currency: p.currency, expanded, selection: s, rangeEnd, rangeMode, settings,
        onSelect: (v, extend) => {
          if (!v) { selection = null; rangeEnd = null; selectionCleared = true; focusTarget = null; refreshResults(projectPlan(p)); return; }
          selectionCleared = false; focusTarget = v;
          if (extend && s) { selection = s; rangeEnd = v; } else { selection = v; rangeEnd = null; }
          refreshResults(projectPlan(p));
        },
        onExpand: k => { if (!expanded.delete(k)) expanded.add(k); render(); },
      });
      restoreCellFocus(unitCoords);
    };
    content.append(bar, detail, meter, result);
    refreshResults(months);
  }

  function risks(months) {
    const control = node('input'), rows = node('div'), out = node('output');
    control.type = 'range'; control.min = '1'; control.max = '50'; control.value = band;
    const display = () => {
      out.textContent = '±' + band + '%';
      const list = node('ol'), ranks = sensitivity(plan(), last, band), scale = Math.max(1, ...ranks.flatMap(r => [Math.abs(r.lower), Math.abs(r.upper)]));
      for (const item of ranks) {
        const label = OFFER_INPUTS[item.key].label + ' · Lower ' + formatValue(item.lower, 'money', plan().currency) + ' · Higher ' + formatValue(item.upper, 'money', plan().currency);
        const row = node('li', label); row.append(createVarianceBar(document, item.lower, item.upper, scale, label)); list.append(row);
      }
      rows.replaceChildren(list);
    };
    control.oninput = () => { band = control.valueAsNumber; display(); };
    content.append(node('p', 'Change in operating result at ' + months[last].period + ' when one driver moves across all offers.'), labelled('Driver change (%)', control), out, rows);
    display();
  }

  function render() {
    disposeHandles();
    const generation = scope = Symbol(), p = plan(), months = projectPlan(p), item = items().find(i => i.id === page) ?? PAGES[0];
    content.replaceChildren(node('h2', item.title ?? 'Offer source'));
    if (page.startsWith('source-')) return sourceDetail(content, p, page);
    if (page === 'inputs') return assumptions();
    if (page === 'segments' || page === 'sources') {
      const target = node('div'); content.append(target);
      const [cols, rows] = recordRows(p, page);
      void showRecords(target, cols, rows, item.title).then(keepHandle(generation)).catch(err => { if (scope === generation) say(err.message); });
      return;
    }
    const gridKeys = PAGE_METRICS[page];
    periodControls(months, gridKeys);
    const slice = months.slice(first, last + 1);
    if (page === 'compare') {
      const alternatives = [...plans.values()].filter(other => other.id !== p.id && other.currency === p.currency);
      if (!alternatives.length) { content.append(node('p', 'Duplicate this scenario to compare a second set of assumptions.')); return; }
      const other = alternatives.find(x => x.id === compareId) ?? alternatives[0], comparison = new Map(projectPlan(other).map(m => [m.period, m]));
      content.append(labelled('Compare against', select(alternatives.map(x => [x.id, x.name]), other.id, id => { compareId = id; render(); })));
      const target = node('div'); content.append(target);
      const fmt = n => formatValue(n, 'money', p.currency);
      const rows = slice.map(m => {
        const prior = comparison.get(m.period), diff = prior ? m.data.result - prior.data.result : null;
        const pct = prior && Math.abs(prior.data.result) > 1e-9 ? formatValue((diff / Math.abs(prior.data.result)) * 100, '%', p.currency) : '—';
        return [m.period, fmt(m.data.result), fmt(prior?.data.result), fmt(diff), pct];
      });
      void showRecords(target, ['Period', p.name + ' result', other.name + ' result', 'Difference', 'Variance %'], rows, 'Scenario comparison')
        .then(keepHandle(generation)).catch(err => { if (scope === generation) say(err.message); });
      return;
    }
    if (page === 'profit') {
      const crossing = slice.find(m => m.data.cash < 0), positive = slice.find(m => m.data.result > 0);
      content.append(node('p', 'First profitable month · ' + (positive?.period ?? 'None in range') + ' · First cash shortfall · ' + (crossing?.period ?? 'None in range')));
    }
    if (page === 'actuals') return actualsPage(content, p, slice, mark, render, say);
    if (['timeline', 'dashboard', 'expenses', 'board', 'identity', 'mail'].includes(page)) return extraPage(content, page, p, slice, mark, render, say, keepHandle(generation));
    if (page === 'unit') return unitTools(months);
    if (page === 'sensitivity') return risks(months);
    if (page === 'report') {
      const text = brief(p, slice);
      content.append(node('pre', text), button('Download brief', () => download('operating-brief.txt', text, 'text/plain')));
      return;
    }
    const keys = gridKeys ?? PAGE_METRICS.volume;
    grid(months, keys, item.title, generation);
    renderCanvasBlocks(months, keys, generation);
    if (page === 'retention') cohortTable(content, p, months, first, last);
    renderCommandPanel(months);
  }

  function navigate(requested) {
    page = items().some(i => i.id === requested) ? requested : 'volume';
    selection = null; rangeEnd = null; selectionCleared = false; focusTarget = null;
    showTree(); header(); render();
  }
  return { navigate, syncWebMcp };
}
