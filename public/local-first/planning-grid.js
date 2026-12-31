import { METRICS, DEFAULT_TABLE_SETTINGS, DIMENSION_LABEL, DIMENSION_AXES, formatValue, formatStatNumber, linkedPagesForMetric } from './planning-catalog.js';
import {
  periodValue, summarizePeriodSeries, installedWorkbookFunctions,
  groupDimensionSlices, buildDriverDag, computeSeriesFinance, projectPlan, bucketPeriods,
} from './planning-model.js';
import { createVarianceBar } from './source-explorer.js';
import { summarizeSelectionRange } from './formula-engine.mjs';

export function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
export function button(label, click, cls = 'secondary') {
  const b = node('button', label, cls);
  b.type = 'button';
  b.onclick = click;
  return b;
}
export function labelled(text, control) {
  const l = node('label');
  l.append(node('span', text), control);
  return l;
}
export function select(values, current, change) {
  const el = node('select');
  for (const [value, text] of values) {
    const opt = node('option', text);
    opt.value = value;
    el.append(opt);
  }
  el.value = current;
  el.onchange = () => change(el.value);
  return el;
}

export function precedentKeys(selection, groups) {
  if (!selection) return [];
  const g = groups.find(group => group.label === selection.group) ?? groups[0];
  if (!g) return [];
  const m = g.months[0], book = selection.id ? m.segments.find(s => s.id === selection.id) : m;
  const refs = book?.formulas?.[selection.key]?.references ?? [];
  return refs.map(r => r.key).filter(k => METRICS[k]).slice(0, 3);
}

export const UNSELECTED_CELL_PROMPT = 'Select a cell to inspect its formula. Press Escape to clear selection.';

export function describeCell(selection, groups, currency) {
  if (!selection) return UNSELECTED_CELL_PROMPT;
  const { key, id } = selection;
  const g = groups.find(group => group.label === selection.group);
  if (!g || !METRICS[key]) return '';
  const m = g.months[0], segBook = id ? m.segments.find(s => s.id === id) : null;
  const spec = METRICS[key];
  const phase = g.isLastClose ? 'Last close (' + g.label + ')' : g.isActual ? 'Actuals' : 'Forecast';
  if (id && !segBook) {
    const axis = selection.axis || 'channel';
    const slice = groupDimensionSlices(groups, key, axis).find(s => s.id === id);
    const val = slice ? slice.values[groups.indexOf(g)] : selection.value ?? null;
    return [
      spec.label,
      slice?.label || selection.label || id,
      g.label,
      phase,
      formatValue(val, spec.unit, currency),
      `Dimension slice (${slice?.axisLabel || axis.toUpperCase()}) · Aggregated across matching offers`,
      g.months.length > 1 ? 'Period calculation: ' + spec.aggregation : null,
    ].filter(Boolean).join(' · ');
  }
  const book = id ? segBook : m, formula = book?.formulas?.[key];
  return [
    spec.label,
    book?.label || 'All offers',
    g.label,
    phase,
    formatValue(periodValue(g, key, id), spec.unit, currency),
    formula?.expression || (id ? 'Offer assumption or prior month balance' : 'Operating assumption or scheduled input'),
    formula?.source,
    g.months.length === 1 && formula?.references?.map(ref => ref.address + ' ' + ref.key + ' ' + (ref.value == null ? '—' : Number(ref.value.toFixed(3)))).join(', '),
    g.months.length > 1 ? 'Period calculation: ' + spec.aggregation : null,
  ].filter(Boolean).join(' · ');
}

export function renderSelectionSummary(host, values) {
  const stats = summarizeSelectionRange(values);
  host.replaceChildren();
  if (!stats.count) return;
  const parts = [
    ['Count', String(stats.numericCount)],
    ['Sum', formatStatNumber(stats.sum)],
    ['Avg', formatStatNumber(stats.average)],
  ];
  if (stats.numericCount > 1) {
    parts.push(['Min', formatStatNumber(stats.min)], ['Max', formatStatNumber(stats.max)]);
  }
  for (const [k, v] of parts) {
    const item = node('span', undefined, 'agentic-selection-stat');
    item.append(node('strong', k + ': '), document.createTextNode(v));
    host.append(item);
  }
}

export function renderFormulaBar(host, {
  selection, groups, plan, onOpenAllFormulas, allFormulasOpen,
  onApplyOverride, onResetOverride, onNavigatePage, onInspectActuals,
}) {
  host.replaceChildren();
  const bar = node('div', undefined, 'agentic-formula-bar');
  const eq = node('span', '=', 'agentic-formula-equals');
  const g = groups.find(x => x.label === selection?.group) ?? groups[0];
  const m = g?.months[0];
  const segBook = selection?.id ? m?.segments.find(s => s.id === selection.id) : null;
  const book = selection?.id ? segBook : m;
  const sliceLabel = segBook?.label || selection?.label || selection?.id;
  const formula = selection
    ? (book?.formulas?.[selection.key] ?? (selection.id && !segBook ? {
        expression: `Dimension slice (${sliceLabel})`,
        actualsFormula: 'Closed slice rollup',
        forecastFormula: 'Forecast slice rollup',
      } : null))
    : null;
  const exprText = !selection
    ? UNSELECTED_CELL_PROMPT
    : formula ? `${formula.expression}${formula.source ? '  [' + formula.source + ']' : ''}` : 'No formula for this cell.';
  const expr = node('code', exprText, 'agentic-mono');
  const addr = node('span', selection && METRICS[selection.key]
    ? [METRICS[selection.key].label, sliceLabel, selection.group].filter(Boolean).join(' · ')
    : 'Select a cell', 'agentic-formula-address');
  const allBtn = button('All formulas', onOpenAllFormulas);
  allBtn.setAttribute('aria-expanded', String(Boolean(allFormulasOpen)));
  bar.append(eq, expr, addr, allBtn);
  if (onInspectActuals) {
    const inspectBtn = button('Inspect actuals', () => onInspectActuals(selection));
    inspectBtn.disabled = !selection;
    bar.append(inspectBtn);
  }

  const refs = (formula?.references ?? []).filter(r => METRICS[r.key]).slice(0, 3);
  if (refs.length) {
    const refList = node('div', undefined, 'agentic-reference-list');
    refList.setAttribute('aria-label', 'Referenced cells');
    refs.forEach((ref, idx) => {
      const chip = node('span', `${ref.address} ${METRICS[ref.key].label}`, 'agentic-reference-label');
      chip.dataset.agenticReference = String(idx + 1);
      refList.append(chip);
    });
    bar.append(refList);
  }
  host.append(bar);

  if (allFormulasOpen && selection && METRICS[selection.key]) {
    const key = selection.key, spec = METRICS[key];
    const panel = node('section', undefined, 'agentic-all-formulas-panel');
    panel.setAttribute('aria-label', 'All formulas for ' + spec.label);
    const linked = linkedPagesForMetric(key);
    const fns = installedWorkbookFunctions().map(fn => `${fn.signature} — ${fn.summary}`).join(' · ');
    const dl = node('div', undefined, 'agentic-formula-specs');
    dl.append(
      node('p', 'Actuals formula: ' + (formula?.actualsFormula ?? 'Scenario input')),
      node('p', 'Forecast formula: ' + (formula?.forecastFormula ?? 'Scenario input')),
      node('p', 'Period aggregation: ' + spec.aggregation + (formula?.source ? ' · Compiled workbook cell: ' + formula.source : '')),
      node('p', 'Installed workbook functions: ' + fns),
    );
    panel.append(dl);
    if (linked.length && onNavigatePage) {
      const linksRow = node('div', undefined, 'agentic-model-controls');
      linksRow.append(node('span', `Synced across ${linked.length} model views:`));
      for (const item of linked) {
        linksRow.append(button(item.title, () => onNavigatePage(item.id)));
      }
      panel.append(linksRow);
    }
    if (onApplyOverride && formula && key !== 'runway') {
      const custom = plan.overrides?.[key] ?? '';
      const form = node('div', undefined, 'agentic-model-controls');
      const input = node('input'), suggestions = node('datalist'), listId = `planning-functions-${key}`;
      input.type = 'text'; input.maxLength = 180; input.autocomplete = 'off'; input.spellcheck = false;
      input.placeholder = formula.forecastFormula || formula.expression; input.value = custom; input.setAttribute('list', listId);
      suggestions.id = listId;
      for (const fn of installedWorkbookFunctions()) {
        const option = node('option'); option.value = `=${fn.name}(`; option.label = fn.signature; suggestions.append(option);
      }
      const hint = node('span', custom ? 'Custom forecast override active' : 'Default model formula active', 'agentic-formula-hint');
      const apply = () => onApplyOverride(key, input.value, statusText => { hint.textContent = statusText; });
      input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); apply(); } };
      form.append(
        labelled('Forecast formula override', input), suggestions,
        button('Apply formula', apply),
      );
      if (custom && onResetOverride) form.append(button('Reset formula', () => onResetOverride(key)));
      form.append(hint);
      panel.append(form);
    }
    host.append(panel);
  }
}

export function renderTableSetup(host, {
  keys, plan, groups = [], selection = null, currency = plan?.currency ?? 'USD',
  frequency, settings, onUpdateSettings, onChangeAxis, onSelectMetric, onNavigatePage,
}) {
  const aside = node('aside', undefined, 'agentic-table-setup');
  aside.setAttribute('aria-label', 'Table setup');
  const tabs = node('div', undefined, 'agentic-model-controls');
  for (const [id, label] of [['layout', 'Layout'], ['formula', 'Formula']]) {
    const b = button(label, () => onUpdateSettings({ setupTab: id }));
    b.setAttribute('aria-pressed', String(settings.setupTab === id));
    tabs.append(b);
  }
  const pinFormulas = button(settings.showFormulas ? 'Hide formula columns' : 'Pin formula columns',
    () => onUpdateSettings({ showFormulas: !settings.showFormulas }));
  pinFormulas.setAttribute('aria-pressed', String(settings.showFormulas));
  tabs.append(pinFormulas);
  aside.append(tabs);

  const axis = settings?.dimensionAxis || 'offer';
  const axisTitle = (DIMENSION_AXES.find(([id]) => id === axis)?.[1] ?? DIMENSION_LABEL).toUpperCase();

  if (settings.setupTab === 'formula') {
    const activeKey = selection?.key && METRICS[selection.key] ? selection.key : keys[0];
    if (activeKey && METRICS[activeKey]) {
      const dag = buildDriverDag(activeKey);
      let effGroups = groups;
      if (!effGroups?.length && plan) {
        const ms = projectPlan(plan);
        effGroups = bucketPeriods(ms, ms[0].period, ms[Math.min(11, ms.length - 1)].period, frequency || 'month');
      }
      const fin = effGroups?.length ? computeSeriesFinance(effGroups, activeKey) : { npv: null, irr: null };
      const npvText = fin?.npv == null ? '—'
        : METRICS[activeKey].unit === 'money' ? formatValue(fin.npv, 'money', currency) : formatStatNumber(fin.npv);
      const irrVal = fin?.irr == null ? null : (Math.abs(fin.irr) <= 10 ? fin.irr * 100 : fin.irr);
      const irrText = irrVal == null ? '—' : formatValue(irrVal, '%', currency);
      const lineage = node('section', undefined, 'agentic-driver-lineage');
      lineage.setAttribute('aria-label', 'Driver lineage');
      const badges = node('div', undefined, 'agentic-model-controls');
      badges.append(
        node('span', 'NPV (1%/mo): ' + npvText, 'agentic-period-badge agentic-mono'),
        node('span', `IRR (per ${{ 3: 'quarter', 12: 'year' }[Math.max(...(effGroups ?? []).map(group => group.months.length), 1)] ?? 'month'}): ` + irrText, 'agentic-period-badge agentic-mono'),
      );
      const renderLinks = (heading, items, emptyText) => {
        const block = node('div', undefined, 'agentic-lineage-section');
        block.append(node('p', heading));
        const row = node('div', undefined, 'agentic-model-controls');
        if (items?.length) {
          for (const item of items) {
            row.append(button(item.label, () => {
              if (METRICS[item.id] && (keys.includes(item.id) || !item.page)) onSelectMetric?.(item.id);
              else if (item.page && onNavigatePage) onNavigatePage(item.page);
              else if (METRICS[item.id] && onSelectMetric) onSelectMetric(item.id);
              else if (item.page) location.hash = 'vendor-planning?page=' + encodeURIComponent(item.page);
            }));
          }
        } else {
          row.append(node('span', emptyText, 'muted'));
        }
        block.append(row);
        return block;
      };
      lineage.append(
        node('h3', 'Driver lineage · ' + (dag?.label ?? METRICS[activeKey].label)),
        badges,
        renderLinks('Upstream inputs', dag?.upstream, 'Direct scenario input'),
        renderLinks('Downstream metrics', dag?.downstream, 'Terminal output metric'),
      );
      aside.append(lineage);
    }
    const list = node('ul', undefined, 'agentic-setup-list');
    for (const key of keys) {
      const li = node('li');
      li.append(button(METRICS[key].label + ' (' + METRICS[key].aggregation + ')', () => onSelectMetric(key)));
      list.append(li);
    }
    aside.append(node('p', 'Select a row metric to inspect Actuals and Forecast formulas.'), list);
  } else {
    const grain = frequency === 'year' ? 'Year' : frequency === 'quarter' ? 'Quarter' : 'Month';
    const axisSelect = select(DIMENSION_AXES, axis, val => onChangeAxis ? onChangeAxis(val) : onUpdateSettings?.({ dimensionAxis: val }));
    aside.append(labelled('Dimension breakdown', axisSelect), node('p', 'Columns · Date (' + grain + ')'),
      node('p', 'Rows · ' + keys.length + ' metrics · ' + plan.segments.length + ' offers'));
    const list = node('ul', undefined, 'agentic-setup-list');
    for (const key of keys) {
      const hasDim = ['opening', 'leads', 'added', 'lost', 'active', 'recurring', 'runRate', 'service', 'acquisition', 'margin', 'original'].includes(key);
      const li = node('li');
      li.append(button(METRICS[key].label + (hasDim ? ` · 1 (${axisTitle})` : ''), () => onSelectMetric(key)));
      list.append(li);
    }
    aside.append(list);
  }
  host.append(aside);
}

function summarizeSliceValues(values, aggregation) {
  const finite = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!finite.length) return { total: null, average: null, changePct: null };
  const sum = finite.reduce((a, b) => a + b, 0);
  const total = aggregation === 'last' ? (values.at(-1) ?? null)
    : aggregation === 'first' ? (values[0] ?? null)
    : aggregation === 'sum' ? sum
    : sum / finite.length;
  const first = values.find(v => typeof v === 'number' && Number.isFinite(v));
  const last = [...values].reverse().find(v => typeof v === 'number' && Number.isFinite(v));
  const changePct = first != null && last != null && Math.abs(first) > 1e-9 ? ((last - first) / Math.abs(first)) * 100 : null;
  return { total, average: sum / finite.length, changePct };
}

function editForecastCell(td, cell, payload, onEdit) {
  const input = node('input'); input.type = 'text'; input.maxLength = 180; input.value = String(payload.formula ?? '');
  input.setAttribute('aria-label', `Forecast formula for ${METRICS[payload.key].label}, ${payload.group}`);
  const cancel = () => { td.replaceChildren(cell); cell.focus(); };
  input.oninput = () => input.setCustomValidity('');
  input.onkeydown = event => {
    if (event.key === 'Escape') { event.preventDefault(); cancel(); }
    if (event.key === 'Enter') { event.preventDefault(); onEdit(payload, input.value, reason => { input.setCustomValidity(reason); input.reportValidity(); }); }
  };
  input.onblur = () => { if (!input.value.trim()) cancel(); };
  td.replaceChildren(input); input.focus(); input.select();
}

export function renderGrid(host, {
  keys, groups, currency, expanded, selection, rangeEnd = null, rangeMode = false,
  settings = DEFAULT_TABLE_SETTINGS, compareMap = null, onSelect, onExpand, onOpenLinkedPage, onInspectActuals, onEditCell, isCurrent = () => true,
}) {
  const cfg = { ...DEFAULT_TABLE_SETTINGS, ...settings }; let pendingForecastClick = null;
  const axis = cfg.dimensionAxis || 'offer';
  const axisTitle = (DIMENSION_AXES.find(([id]) => id === axis)?.[1] ?? DIMENSION_LABEL).toUpperCase();
  const query = cfg.filterQuery.trim().toLowerCase();
  const first = groups[0].months[0];
  const slicesForKey = k => axis === 'offer' ? first.segments : groupDimensionSlices(groups, k, axis);
  const visibleKeys = query
    ? keys.filter(k => METRICS[k].label.toLowerCase().includes(query) || k.toLowerCase().includes(query)
      || (Object.hasOwn(first.segments[0].data, k) && slicesForKey(k).some(s => s.label.toLowerCase().includes(query))))
    : keys;

  const readCompare = key => {
    const raw = compareMap instanceof Map ? compareMap.get(key) : compareMap?.[key];
    if (!raw) return null;
    const periods = Array.isArray(raw) ? raw : (raw.periods ?? raw.series ?? []);
    const activeTotal = raw.activeTotal ?? raw.summary?.activeTotal ?? null;
    const baselineTotal = raw.baselineTotal ?? raw.summary?.baselineTotal ?? null;
    const deltaTotal = raw.deltaTotal ?? raw.summary?.deltaTotal ?? (activeTotal != null && baselineTotal != null ? activeTotal - baselineTotal : null);
    const deltaPctTotal = raw.deltaPctTotal ?? raw.summary?.deltaPctTotal ?? null;
    return { periods, activeTotal, baselineTotal, deltaTotal, deltaPctTotal };
  };
  const compareScale = compareMap
    ? Math.max(1, ...visibleKeys.map(k => {
        const d = readCompare(k)?.deltaTotal;
        return typeof d === 'number' && Number.isFinite(d) ? Math.abs(d) : 0;
      }))
    : 1;

  const table = node('table');
  table.dataset.agenticTableFit = 'container';
  if (cfg.wrapHeaders) table.dataset.wrapHeaders = 'true';
  const thead = table.createTHead();
  thead.className = 'agentic-table-head';
  const head = thead.insertRow();
  const metricTh = node('th', 'Metric', 'agentic-table-column-header');
  metricTh.scope = 'col';
  metricTh.dataset.agenticTableFrozen = 'start';
  head.append(metricTh);

  if (cfg.showFormulas) {
    for (const label of ['Actuals formula', 'Forecast formula']) {
      const fth = node('th', label, 'agentic-table-column-header');
      fth.scope = 'col';
      head.append(fth);
    }
  }
  const addSummaryHeaders = () => {
    for (const label of ['Total', 'Average', 'Change %']) {
      const sth = node('th', label, 'agentic-table-column-header');
      sth.scope = 'col';
      if (cfg.pinTotals) sth.dataset.pinnedTotal = 'true';
      head.append(sth);
    }
  };
  if (cfg.showTotals && !cfg.totalsAfter) addSummaryHeaders();

  for (const group of groups) {
    const th = node('th', group.label, 'agentic-table-column-header');
    th.scope = 'col';
    th.dataset.periodPhase = group.isActual ? 'actual' : 'forecast';
    if (group.isLastClose) {
      th.dataset.closeBadge = 'LC';
      th.title = 'Last close actuals cutoff (' + group.label + ')';
    }
    head.append(th);
  }
  if (cfg.showTotals && cfg.totalsAfter) addSummaryHeaders();
  if (compareMap) {
    for (const label of ['Baseline', 'Variance', 'Variance %', 'Delta bar']) {
      const cth = node('th', label, 'agentic-table-column-header');
      cth.scope = 'col';
      if (cfg.pinTotals) cth.dataset.pinnedTotal = 'true';
      head.append(cth);
    }
  }

  const body = table.createTBody();
  const refs = precedentKeys(selection, groups);
  const gridCoords = [];

  const appendSummaryCells = (tr, key, slice) => {
    const spec = METRICS[key];
    const summary = slice && axis !== 'offer'
      ? summarizeSliceValues(slice.values ?? [], spec.aggregation)
      : summarizePeriodSeries(groups, key, slice?.id);
    for (const [val, unit] of [[summary.total, spec.unit], [summary.average, spec.unit], [summary.changePct, '%']]) {
      const td = tr.insertCell();
      td.className = 'agentic-summary-cell agentic-mono';
      if (cfg.pinTotals) td.dataset.pinnedTotal = 'true';
      if (cfg.colorBySign && typeof val === 'number' && val !== 0) td.dataset.sign = val > 0 ? 'positive' : 'negative';
      td.textContent = formatValue(val, unit, currency);
    }
  };

  const appendCompareCells = (tr, key, slice) => {
    if (!compareMap) return;
    const spec = METRICS[key];
    const entry = slice ? null : readCompare(key);
    for (const [val, unit, signed] of [
      [entry?.baselineTotal ?? null, spec.unit, false],
      [entry?.deltaTotal ?? null, spec.unit, true],
      [entry?.deltaPctTotal ?? null, '%', true],
    ]) {
      const td = tr.insertCell();
      td.className = 'agentic-summary-cell agentic-mono';
      if (cfg.pinTotals) td.dataset.pinnedTotal = 'true';
      if (signed && typeof val === 'number' && Number.isFinite(val) && val !== 0) {
        td.dataset.sign = val > 0 ? 'positive' : 'negative';
      }
      td.textContent = formatValue(val, unit, currency);
    }
      const barTd = tr.insertCell();
      barTd.className = 'agentic-summary-cell';
      if (cfg.pinTotals) barTd.dataset.pinnedTotal = 'true';
      const delta = entry?.deltaTotal;
      if (typeof delta === 'number' && Number.isFinite(delta)) {
        const scale = Math.max(compareScale, Math.abs(delta), 1);
        const label = `${spec.label} variance ${formatValue(delta, spec.unit, currency)}`;
        barTd.append(createVarianceBar(host.ownerDocument, Math.min(0, delta), Math.max(0, delta), scale, label));
      } else barTd.textContent = '—';
    };

  const renderDimensionHeader = (headerText = axisTitle) => {
    const tr = body.insertRow();
    tr.className = 'agentic-dimension-row';
    const th = node('th', headerText);
    th.scope = 'row';
    th.dataset.agenticTableFrozen = 'start';
    tr.append(th);
    const extraCols = (cfg.showFormulas ? 2 : 0) + (cfg.showTotals ? 3 : 0) + groups.length + (compareMap ? 4 : 0);
    for (let i = 0; i < extraCols; i++) tr.insertCell();
  };

  const renderMetricOrSegmentRow = (key, slice) => {
    const tr = body.insertRow();
    if (slice) tr.className = 'agentic-segment-row';
    const th = node('th');
    th.scope = 'row';
    th.dataset.agenticTableFrozen = 'start';
    const spec = METRICS[key];
    const detailed = !slice && Object.hasOwn(first.segments[0].data, key);
    const linked = linkedPagesForMetric(key);
    if (detailed) {
      const b = button((expanded.has(key) ? '▾ ' : '▸ ') + spec.label, () => onExpand(key));
      b.setAttribute('aria-expanded', String(expanded.has(key)));
      th.append(b);
      if (onOpenLinkedPage && linked.length > 1) {
        const sync = button(String(linked.length), () => onOpenLinkedPage(key, linked), 'agentic-sync-badge');
        sync.setAttribute('aria-label', `${linked.length} synced model views for ${spec.label}`);
        sync.title = `Shown on: ${linked.map(l => l.title).join(', ')}`;
        th.append(sync);
      }
    } else if (slice) {
      th.append(node('span', '↳ ' + slice.label, 'agentic-dimension-pill'));
    } else {
      th.textContent = spec.label;
      if (linked.length > 1) th.title = `${linked.length} synced model views: ${linked.map(l => l.title).join(', ')}`;
    }
    tr.append(th);

    if (cfg.showFormulas) {
      const cActual = tr.insertCell(), cForecast = tr.insertCell();
      cActual.className = 'agentic-formula-cell agentic-mono';
      cForecast.className = 'agentic-formula-cell agentic-mono';
      if (slice && axis !== 'offer') {
        cActual.textContent = `Closed ${axisTitle.toLowerCase()} slice`;
        cForecast.textContent = `Sum across ${axisTitle.toLowerCase()} offers`;
      } else {
        const book = slice ? first.segments.find(s => s.id === slice.id) : first;
        const f = book?.formulas?.[key];
        cActual.textContent = f?.actualsFormula ?? 'Scenario input';
        cForecast.textContent = f?.forecastFormula ?? 'Scenario input';
      }
    }

    if (cfg.showTotals && !cfg.totalsAfter) appendSummaryCells(tr, key, slice);

    const rowIdx = gridCoords.length, rowEntries = [];
    const cmpEntry = !slice && compareMap ? readCompare(key) : null;
    const keyMoves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    groups.forEach((group, colIdx) => {
      const value = slice && axis !== 'offer' ? (slice.values?.[colIdx] ?? null) : periodValue(group, key, slice?.id);
      const td = tr.insertCell();
      const formula = group.months[0]?.formulas?.[key];
      const nextPayload = { key, group: group.label, id: slice?.id, label: slice?.label, axis: slice ? axis : undefined, formula: formula?.forecastFormula ?? formula?.expression ?? '', value, rowIdx, colIdx };
      const editable = !slice && !group.isActual && key !== 'runway' && onEditCell;
      const b = button(formatValue(value, spec.unit, currency), event => {
        if (pendingForecastClick) clearTimeout(pendingForecastClick);
        if (!editable) { onSelect(nextPayload, Boolean(event?.shiftKey || rangeMode), gridCoords); return; }
        pendingForecastClick = setTimeout(() => { pendingForecastClick = null; if (isCurrent()) onSelect(nextPayload, Boolean(event?.shiftKey || rangeMode), gridCoords); }, 280);
      });
      b.onkeydown = event => {
        if (event.key === 'Escape') { event.preventDefault(); onSelect(null, false, gridCoords); return; }
        if (event.key === 'Enter' && editable) { event.preventDefault(); editForecastCell(td, b, nextPayload, onEditCell); return; }
        const move = keyMoves[event.key];
        if (!move) return;
        event.preventDefault();
        const target = gridCoords[rowIdx + move[0]]?.[colIdx + move[1]];
        if (!target) return;
        const { button: _btn, ...targetPayload } = target;
        onSelect(targetPayload, Boolean(event.shiftKey || rangeMode), gridCoords);
      };
      if (editable) { b.title = 'Press Enter or double-click to edit this forecast formula.'; b.ondblclick = () => { clearTimeout(pendingForecastClick); pendingForecastClick = null; editForecastCell(td, b, nextPayload, onEditCell); }; }
      else if (group.isActual && onInspectActuals) b.ondblclick = () => onInspectActuals(nextPayload);
      b.className = 'secondary agentic-grid-cell agentic-mono';
      if (cfg.colorBySign && spec.signed && typeof value === 'number' && value !== 0) {
        b.dataset.sign = value > 0 ? 'positive' : 'negative';
      }
      if (cmpEntry?.periods?.[colIdx]) {
        const cp = cmpEntry.periods[colIdx];
        b.title = `Baseline: ${formatValue(cp.baseline, spec.unit, currency)} · Variance: ${formatValue(cp.delta, spec.unit, currency)}`;
      }
      if (selection && group.label === selection.group && (selection.id ?? undefined) === (slice?.id ?? undefined)) {
        const refIdx = refs.indexOf(key);
        if (refIdx !== -1) b.dataset.agenticReference = String(refIdx + 1);
      }
      const isPrimary = selection?.key === key && selection?.id === slice?.id && selection?.group === group.label;
      b.setAttribute('aria-label', [spec.label, slice?.label, group.label, b.textContent].filter(Boolean).join(' · '));
      b.setAttribute('aria-pressed', String(isPrimary));
      td.append(b);
      rowEntries.push({ ...nextPayload, button: b });
    });
    gridCoords.push(rowEntries);

    if (cfg.showTotals && cfg.totalsAfter) appendSummaryCells(tr, key, slice);
    appendCompareCells(tr, key, slice);
  };

  for (const key of visibleKeys) {
    const hasSegments = expanded.has(key) && Object.hasOwn(first.segments[0].data, key);
    const allSlices = hasSegments ? slicesForKey(key) : [];
    const matchingSlices = hasSegments
      ? allSlices.filter(s => !query || s.label.toLowerCase().includes(query) || METRICS[key].label.toLowerCase().includes(query) || key.toLowerCase().includes(query))
      : [];
    const dimHeader = axis === 'offer' ? DIMENSION_LABEL : (allSlices[0]?.axisLabel || axisTitle);
    if (hasSegments && cfg.subtotalsBelow) {
      if (cfg.showDimensionHeaders && matchingSlices.length) renderDimensionHeader(dimHeader);
      for (const s of matchingSlices) renderMetricOrSegmentRow(key, s);
      renderMetricOrSegmentRow(key);
    } else {
      renderMetricOrSegmentRow(key);
      if (hasSegments) {
        if (cfg.showDimensionHeaders && matchingSlices.length) renderDimensionHeader(dimHeader);
        for (const s of matchingSlices) renderMetricOrSegmentRow(key, s);
      }
    }
  }

  // Highlight rectangular range if rangeEnd is active
  if (selection && rangeEnd) {
    const findCoord = target => {
      for (let r = 0; r < gridCoords.length; r++) {
        for (let c = 0; c < gridCoords[r].length; c++) {
          const cell = gridCoords[r][c];
          if (cell.key === target.key && cell.id === target.id && cell.group === target.group) return [r, c];
        }
      }
      return null;
    };
    const a = findCoord(selection), b = findCoord(rangeEnd);
    if (a && b) {
      const r0 = Math.min(a[0], b[0]), r1 = Math.max(a[0], b[0]);
      const c0 = Math.min(a[1], b[1]), c1 = Math.max(a[1], b[1]);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          gridCoords[r][c].button.dataset.rangeSelected = 'true';
        }
      }
    }
  }

  const scroll = node('div', undefined, 'agentic-model-scroll agentic-table-frame');
  scroll.append(table);
  host.append(scroll);
  return gridCoords;
}
