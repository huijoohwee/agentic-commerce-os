import { METRICS, DEFAULT_TABLE_SETTINGS, DIMENSION_LABEL, formatValue, formatStatNumber, linkedPagesForMetric } from './planning-catalog.js';
import { periodValue, summarizePeriodSeries, selectionStats, installedWorkbookFunctions } from './planning-model.js';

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

export function describeCell(selection, groups, currency) {
  if (!selection) return '';
  const { key, id } = selection;
  const g = groups.find(group => group.label === selection.group);
  if (!g || !METRICS[key]) return '';
  const m = g.months[0], book = id ? m.segments.find(s => s.id === id) : m;
  const formula = book?.formulas?.[key], spec = METRICS[key];
  const phase = g.isLastClose ? 'Last close (' + g.label + ')' : g.isActual ? 'Actuals' : 'Forecast';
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
  const stats = selectionStats(values);
  host.replaceChildren();
  if (!stats.count) return;
  const parts = [
    ['Count', String(stats.count)],
    ['Sum', formatStatNumber(stats.sum)],
    ['Avg', formatStatNumber(stats.avg)],
  ];
  if (stats.count > 1) {
    parts.push(['Min', formatStatNumber(stats.min)], ['Max', formatStatNumber(stats.max)]);
  }
  for (const [k, v] of parts) {
    const item = node('span', undefined, 'agentic-selection-stat');
    item.append(node('strong', k + ': '), document.createTextNode(v));
    host.append(item);
  }
}

export function renderFormulaBar(host, { selection, groups, plan, onOpenAllFormulas, allFormulasOpen, onApplyOverride, onResetOverride, onNavigatePage }) {
  host.replaceChildren();
  const bar = node('div', undefined, 'agentic-formula-bar');
  const eq = node('span', '=', 'agentic-formula-equals');
  const g = groups.find(x => x.label === selection?.group) ?? groups[0];
  const m = g?.months[0];
  const book = selection?.id ? m?.segments.find(s => s.id === selection.id) : m;
  const formula = selection ? book?.formulas?.[selection.key] : null;
  const expr = node('code', formula ? `${formula.expression}${formula.source ? '  [' + formula.source + ']' : ''}` : 'No formula for this cell.', 'agentic-mono');
  const addr = node('span', selection && METRICS[selection.key]
    ? [METRICS[selection.key].label, book?.label, selection.group].filter(Boolean).join(' · ')
    : 'Select a cell', 'agentic-formula-address');
  const allBtn = button('All formulas', onOpenAllFormulas);
  allBtn.setAttribute('aria-expanded', String(Boolean(allFormulasOpen)));
  bar.append(eq, expr, addr, allBtn);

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
      const input = node('input');
      input.type = 'text';
      input.maxLength = 180;
      input.placeholder = formula.forecastFormula || formula.expression;
      input.value = custom;
      const hint = node('span', custom ? 'Custom forecast override active' : 'Default model formula active', 'agentic-formula-hint');
      form.append(
        labelled('Forecast formula override', input),
        button('Apply formula', () => onApplyOverride(key, input.value, statusText => { hint.textContent = statusText; })),
      );
      if (custom && onResetOverride) form.append(button('Reset formula', () => onResetOverride(key)));
      form.append(hint);
      panel.append(form);
    }
    host.append(panel);
  }
}

export function renderTableSetup(host, { keys, plan, frequency, settings, onUpdateSettings, onSelectMetric }) {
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

  if (settings.setupTab === 'formula') {
    const list = node('ul', undefined, 'agentic-setup-list');
    for (const key of keys) {
      const li = node('li');
      const b = button(METRICS[key].label + ' (' + METRICS[key].aggregation + ')', () => onSelectMetric(key));
      li.append(b);
      list.append(li);
    }
    aside.append(node('p', 'Select a row metric to inspect Actuals and Forecast formulas.'), list);
  } else {
    const grain = frequency === 'year' ? 'Year' : frequency === 'quarter' ? 'Quarter' : 'Month';
    aside.append(node('p', 'Columns · Date (' + grain + ')'));
    const rowsHeading = node('p', 'Rows · ' + keys.length + ' metrics · ' + plan.segments.length + ' offers');
    const list = node('ul', undefined, 'agentic-setup-list');
    for (const key of keys) {
      const hasDim = ['opening', 'leads', 'added', 'lost', 'active', 'recurring', 'runRate', 'service', 'acquisition', 'margin', 'original'].includes(key);
      const li = node('li');
      const rowBtn = button(METRICS[key].label + (hasDim ? ` · 1 (${DIMENSION_LABEL})` : ''), () => onSelectMetric(key));
      li.append(rowBtn);
      list.append(li);
    }
    aside.append(rowsHeading, list);
  }
  host.append(aside);
}

export function renderGrid(host, {
  keys, groups, currency, expanded, selection, rangeEnd = null, rangeMode = false,
  settings = DEFAULT_TABLE_SETTINGS, onSelect, onExpand, onOpenLinkedPage,
}) {
  const cfg = { ...DEFAULT_TABLE_SETTINGS, ...settings };
  const query = cfg.filterQuery.trim().toLowerCase();
  const first = groups[0].months[0];
  const visibleKeys = query
    ? keys.filter(k => METRICS[k].label.toLowerCase().includes(query) || k.toLowerCase().includes(query)
      || (Object.hasOwn(first.segments[0].data, k) && first.segments.some(s => s.label.toLowerCase().includes(query))))
    : keys;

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

  const body = table.createTBody();
  const refs = precedentKeys(selection, groups);
  const gridCoords = [];

  const appendSummaryCells = (tr, key, segment) => {
    const summary = summarizePeriodSeries(groups, key, segment?.id);
    const spec = METRICS[key];
    for (const [val, unit] of [[summary.total, spec.unit], [summary.average, spec.unit], [summary.changePct, '%']]) {
      const td = tr.insertCell();
      td.className = 'agentic-summary-cell agentic-mono';
      if (cfg.pinTotals) td.dataset.pinnedTotal = 'true';
      if (cfg.colorBySign && typeof val === 'number' && val !== 0) td.dataset.sign = val > 0 ? 'positive' : 'negative';
      td.textContent = formatValue(val, unit, currency);
    }
  };

  const renderDimensionHeader = () => {
    const tr = body.insertRow();
    tr.className = 'agentic-dimension-row';
    const th = node('th', DIMENSION_LABEL);
    th.scope = 'row';
    th.dataset.agenticTableFrozen = 'start';
    tr.append(th);
    const extraCols = (cfg.showFormulas ? 2 : 0) + (cfg.showTotals ? 3 : 0) + groups.length;
    for (let i = 0; i < extraCols; i++) tr.insertCell();
  };

  const renderMetricOrSegmentRow = (key, segment) => {
    const tr = body.insertRow();
    if (segment) tr.className = 'agentic-segment-row';
    const th = node('th');
    th.scope = 'row';
    th.dataset.agenticTableFrozen = 'start';
    const spec = METRICS[key];
    const detailed = !segment && Object.hasOwn(first.segments[0].data, key);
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
    } else if (segment) {
      const chip = node('span', '↳ ' + segment.label, 'agentic-dimension-pill');
      th.append(chip);
    } else {
      th.textContent = spec.label;
      if (linked.length > 1) th.title = `${linked.length} synced model views: ${linked.map(l => l.title).join(', ')}`;
    }
    tr.append(th);

    if (cfg.showFormulas) {
      const book = segment ? first.segments.find(s => s.id === segment.id) : first;
      const f = book?.formulas?.[key];
      const cActual = tr.insertCell(), cForecast = tr.insertCell();
      cActual.className = 'agentic-formula-cell agentic-mono';
      cForecast.className = 'agentic-formula-cell agentic-mono';
      cActual.textContent = f?.actualsFormula ?? 'Scenario input';
      cForecast.textContent = f?.forecastFormula ?? 'Scenario input';
    }

    if (cfg.showTotals && !cfg.totalsAfter) appendSummaryCells(tr, key, segment);

    const rowIdx = gridCoords.length;
    const rowEntries = [];
    groups.forEach((group, colIdx) => {
      const value = periodValue(group, key, segment?.id);
      const td = tr.insertCell();
      const b = button(formatValue(value, spec.unit, currency), event => {
        const next = { key, group: group.label, id: segment?.id, rowIdx, colIdx };
        onSelect(next, Boolean(event?.shiftKey || rangeMode), gridCoords);
      });
      b.className = 'secondary agentic-grid-cell agentic-mono';
      if (cfg.colorBySign && spec.signed && typeof value === 'number' && value !== 0) {
        b.dataset.sign = value > 0 ? 'positive' : 'negative';
      }
      if (selection && group.label === selection.group && (selection.id ?? undefined) === (segment?.id ?? undefined)) {
        const refIdx = refs.indexOf(key);
        if (refIdx !== -1) b.dataset.agenticReference = String(refIdx + 1);
      }
      const isPrimary = selection?.key === key && selection?.id === segment?.id && selection?.group === group.label;
      b.setAttribute('aria-label', [spec.label, segment?.label, group.label, b.textContent].filter(Boolean).join(' · '));
      b.setAttribute('aria-pressed', String(isPrimary));
      td.append(b);
      rowEntries.push({ key, id: segment?.id, group: group.label, value, button: b });
    });
    gridCoords.push(rowEntries);

    if (cfg.showTotals && cfg.totalsAfter) appendSummaryCells(tr, key, segment);
  };

  for (const key of visibleKeys) {
    const hasSegments = expanded.has(key) && Object.hasOwn(first.segments[0].data, key);
    const matchingSegments = hasSegments
      ? first.segments.filter(s => !query || s.label.toLowerCase().includes(query) || METRICS[key].label.toLowerCase().includes(query) || key.toLowerCase().includes(query))
      : [];
    if (hasSegments && cfg.subtotalsBelow) {
      if (cfg.showDimensionHeaders && matchingSegments.length) renderDimensionHeader();
      for (const s of matchingSegments) renderMetricOrSegmentRow(key, s);
      renderMetricOrSegmentRow(key);
    } else {
      renderMetricOrSegmentRow(key);
      if (hasSegments) {
        if (cfg.showDimensionHeaders && matchingSegments.length) renderDimensionHeader();
        for (const s of matchingSegments) renderMetricOrSegmentRow(key, s);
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
