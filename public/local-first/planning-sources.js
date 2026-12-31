import { moneyDigits } from './launch.js';
import {
  actualAt, readSettlementPeriod, cohortCount, periodValue, summarizePeriodSeries,
  monthAt, effectiveCloseMonth, groupDimensionSlices, parseLedgerImport, mergeLedgerRows, ledgerEntriesForCell,
} from './planning-model.js';
import { node, button, labelled } from './planning-grid.js';
import { METRICS, DIMENSION_AXES, formatValue } from './planning-catalog.js';
import { createKeyTypeValueRows, createFieldTypeIcon } from './key-type-value.js';
import {
  exportPlanningCsvSheet, exportPlanningMonthlyCsv, exportPlanningWorkbook,
  importPlanningCsv, importPlanningWorkbook, planningWorkbookMimeType,
} from './planning-workbook.js';

const XLSX_MIME = planningWorkbookMimeType();
const CSV_MIME = 'text/csv;charset=utf-8';

export function download(name, payload, type) {
  const url = URL.createObjectURL(new Blob([payload], { type }));
  const link = node('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderDownloadPanel(host, { plan, groups, keys, months, recentExports, open = false, onToggle, onExported, onImported, onImportError }) {
  const details = node('details', undefined, 'agentic-download-panel');
  details.open = Boolean(open);
  if (onToggle) details.ontoggle = () => onToggle(details.open);
  details.append(node('summary', 'Download spreadsheet'));
  const body = node('div', undefined, 'agentic-download-menu');
  const triggerXlsx = includeFormulas => {
    const suffix = includeFormulas ? 'formulas' : 'values', file = `planning-${suffix}.xlsx`;
    let bytes;
    try { bytes = exportPlanningWorkbook(plan, { includeFormulas }); }
    catch (error) { onImportError?.(error.message); return; }
    download(file, bytes, XLSX_MIME);
    onExported({ file, mode: includeFormulas ? 'Excel (.xlsx) · With formulas' : 'Excel (.xlsx) · Values only', bytes: bytes.length, at: new Date().toISOString().slice(11, 19) });
  };
  const triggerCsv = (file, text, mode) => {
    const bytes = new TextEncoder().encode(text);
    download(file, text, CSV_MIME);
    onExported({ file, mode, bytes: bytes.length, at: new Date().toISOString().slice(11, 19) });
  };
  const input = node('input'); input.type = 'file'; input.accept = '.xlsx,.csv'; input.hidden = true;
  input.onchange = async () => {
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    try {
      const before = JSON.stringify(plan);
      const updated = /\.xlsx$/i.test(file.name)
        ? await importPlanningWorkbook(new Uint8Array(await file.arrayBuffer()), plan)
        : /\.csv$/i.test(file.name) ? importPlanningCsv(await file.text(), file.name, plan)
          : (() => { throw Error('Choose an .xlsx or supported planning CSV file'); })();
      if (!input.isConnected || JSON.stringify(plan) !== before) throw Error('Plan changed. Review the current plan before importing.');
      onImported?.(updated, file.name);
    } catch (error) { onImportError?.(error.message); }
  };
  body.append(
    button('Download Excel (.xlsx) · With formulas', () => triggerXlsx(true)),
    button('Download Excel (.xlsx) · Values only', () => triggerXlsx(false)),
    button('Download CSV · Monthly values', () => triggerCsv('planning-periods.csv', exportPlanningMonthlyCsv(plan, months, keys, METRICS), 'CSV · Values')),
    button('Download assumptions CSV', () => triggerCsv('assumptions.csv', exportPlanningCsvSheet(plan, 'Assumptions'), 'CSV · Assumptions')),
    button('Download actuals CSV', () => triggerCsv('actuals.csv', exportPlanningCsvSheet(plan, 'Actuals'), 'CSV · Actuals')),
    button('Download ledger CSV', () => triggerCsv('ledger.csv', exportPlanningCsvSheet(plan, 'Ledger'), 'CSV · Ledger')),
    button('Import edited .xlsx or CSV', () => input.click()), input,
  );
  if (recentExports?.length) {
    const list = node('ul', undefined, 'agentic-recent-exports');
    for (const item of recentExports.slice(0, 5)) list.append(node('li', `${item.file} · ${item.mode} · ${item.at}`));
    body.append(node('p', 'Recent exports'), list);
  }
  details.append(body); host.append(details);
}

async function prepareBaseShadow(host) {
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  shadow.replaceChildren();
  const css = node('link'), mount = node('div');
  css.rel = 'stylesheet';
  css.href = new URL('./agentic-base-data-view.css', import.meta.url);
  shadow.append(css, mount);
  const mod = await import('./agentic-base-data-view.js');
  return host.isConnected ? { mount, ...mod } : null;
}

export async function showRecords(host, columns, records, label, layout = 'table') {
  const ready = await prepareBaseShadow(host);
  if (!ready) return;
  return ready.mountDataView(ready.mount, {
    ariaLabel: label,
    layout,
    orientation: 'rows',
    wrapText: true,
    columns: columns.map((name, i) => ({ name, id: 'field-' + i })),
    rows: records.map((cells, i) => ({ id: 'record-' + i, cells: cells.map(String) })),
  });
}

export async function mountPlanningPivot(host, { groups, keys, currency, axis = 'offer' }) {
  if (!groups?.length || !keys?.length) return null;
  const ready = await prepareBaseShadow(host);
  if (!ready) return null;
  const axisName = DIMENSION_AXES.find(([id]) => id === axis)?.[1] ?? 'Offer';
  const columns = [
    { id: 'dimension', name: 'Dimension', kind: 'select' },
    { id: 'metric', name: 'Metric', kind: 'text' },
    ...groups.map((g, i) => ({ id: 'period-' + i, name: g.label, kind: 'number' })),
  ];
  const rows = [];
  for (const k of keys) {
    const spec = METRICS[k];
    if (!spec) continue;
    const slices = groupDimensionSlices(groups, k, axis);
    if (slices.length) {
      for (const s of slices) rows.push({ id: `${k}:${s.id}`, cells: [s.label, spec.label, ...groups.map((_, i) => formatValue(s.values[i] ?? null, spec.unit, currency))] });
    } else {
      rows.push({ id: `${k}:all`, cells: ['All (' + axisName + ')', spec.label, ...groups.map(g => formatValue(periodValue(g, k), spec.unit, currency))] });
    }
  }
  let handle = null;
  const buildState = orientation => ({
    ariaLabel: 'Multi-dimensional planning pivot',
    layout: 'multiDimensional',
    orientation,
    wrapText: true,
    columns,
    rows,
    onOrientationChange: next => handle?.update(buildState(next)),
  });
  handle = ready.mountDataView(ready.mount, buildState('rows'));
  return handle;
}

export async function mountPlanningChart(host, { type = 'area', tone = 'blue', series }) {
  if (!series?.length) return null;
  const ready = await prepareBaseShadow(host);
  return ready ? ready.mountDashboardChart(ready.mount, { type, tone, gridEnabled: true, series }) : null;
}

export function renderKpiSummary(host, items) {
  if (!items.length) return;
  const rows = items.map(item => ({
    id: item.id,
    keyNode: item.label,
    typeNode: createFieldTypeIcon('number', document),
    valueNode: item.value,
  }));
  host.append(createKeyTypeValueRows({ rows, ownerDocument: document }));
}

export async function mountPlanningTimeline(host, plan, months) {
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  shadow.replaceChildren();
  const target = node('div');
  target.setAttribute('data-agentic-typography', '');
  const links = ['graph-ui-tokens.css', 'graph-gantt-timeline.css', 'shared-ui-profile.css'].map(file => {
    const link = node('link');
    link.rel = 'stylesheet';
    link.href = new URL(file, import.meta.url).href;
    return link;
  });
  shadow.append(...links, target);
  await Promise.all(links.map(link => new Promise(resolve => { link.onload = resolve; link.onerror = resolve; })));
  const { mountGanttTimeline } = await import('./graph-gantt-timeline.js');
  if (!host.isConnected) return null;
  const hiringPeriod = monthAt(plan.start, Math.max(0, plan.company.hiring - 1));
  const fundingPeriod = monthAt(plan.start, Math.max(0, plan.company.funding - 1));
  const endPeriod = months.at(-1)?.period ?? plan.start;
  const rows = [
    { id: 'ops:opening', option: 'Plan', order: 1, task: 'Opening team & operating budget', guidance: 'Baseline staffing and monthly operating budget', fields: [{ name: 'staff', label: 'Opening team' }, { name: 'budget', label: 'Operating budget' }], predecessor: '', successor: 'ops:hiring', start: plan.start + '-01', end: hiringPeriod + '-01' },
    { id: 'ops:hiring', option: 'Plan', order: 2, task: 'Scheduled hiring milestone', guidance: 'Planned headcount expansion', fields: [{ name: 'hiring', label: 'Hiring month' }, { name: 'hires', label: 'New hires' }], predecessor: 'ops:opening', successor: 'ops:funding', start: hiringPeriod + '-01', end: fundingPeriod >= hiringPeriod ? fundingPeriod + '-01' : hiringPeriod + '-28' },
    { id: 'ops:funding', option: 'Plan', order: 3, task: 'Capital & equipment deployment', guidance: 'Scheduled equity funding and monthly equipment capex', fields: [{ name: 'funding', label: 'Funding month' }, { name: 'finance', label: 'Equity funding' }], predecessor: 'ops:hiring', successor: '', start: fundingPeriod + '-01', end: (endPeriod >= fundingPeriod ? endPeriod : fundingPeriod) + '-28' },
  ];
  return mountGanttTimeline(target, {
    rows,
    selected: rows[0].id,
    fieldView: {
      columns: [
        { id: 'metadata-3', name: 'Activity' },
        { id: 'metadata-4', name: 'Field' },
        { id: 'value-Plan', name: 'Allocation' },
      ],
      rows: [
        { id: 'input:staff', depth: 0, cells: ['Opening team & operating budget', 'staff', String(plan.company.staff)] },
        { id: 'input:hires', depth: 0, cells: ['Scheduled hiring milestone', 'hires', String(plan.company.hires)] },
        { id: 'input:finance', depth: 0, cells: ['Capital & equipment deployment', 'finance', formatValue(plan.company.finance, 'money', plan.currency)] },
      ],
    },
    columns: [
      { id: 'review-start', label: 'Schedule · Start', value_key: 'start', definition: 'Scheduled milestone start date' },
      { id: 'review-end', label: 'Schedule · End', value_key: 'end', definition: 'Scheduled milestone completion date' },
      { id: 'review-predecessor', label: 'Links · Predecessor', value_key: 'predecessor', empty_label: 'None', definition: 'Preceding operating milestone' },
      { id: 'review-successor', label: 'Links · Successor', value_key: 'successor', empty_label: 'None', definition: 'Subsequent operating milestone' },
    ],
    onActivateRecord: () => {},
    onSelect: () => {},
    onEditDates: () => {},
  });
}

export function brief(plan, months) {
  const m = months.at(-1), fmt = k => formatValue(m.data[k], 'money', plan.currency);
  return [
    plan.name + ' — operating brief',
    'Period ' + months[0].period + ' through ' + m.period,
    'Projected ending subscribers: ' + formatValue(m.data.active, 'count', plan.currency),
    'Closing monthly billings: ' + fmt('recurring'),
    'Closing operating result: ' + fmt('result'),
    'Closing cash: ' + fmt('cash'),
    'Projection basis: ' + plan.segments.map(s => s.name).join(', '),
    'Unvalidated demand. Collections follow the scenario payment assumptions.',
  ].join('\n');
}

export function exportPeriods(plan, months, keys, metrics) {
  const csv = exportPlanningMonthlyCsv(plan, months, keys, metrics);
  download('planning-periods.csv', csv, CSV_MIME);
}

export function recordRows(plan, kind) {
  if (kind === 'segments') {
    return [['Offer', 'Subscribers at opening', 'Current price', 'Source'],
      plan.segments.map(s => [s.name, s.opening, formatValue(s.price, 'money', plan.currency), s.source ? 'Offer revision ' + s.source.revision : 'Scenario assumption'])];
  }
  return [['Source', 'Owner', 'Use'], [
    ['Scenario inputs', 'Merchant', 'Editable local assumptions and dates'],
    ['Calculation workbook', 'Sheets', 'Arithmetic, SUM ranges, dependency references and missing-denominator results'],
    ['Source file hierarchy', 'Design System', 'Model pages and source navigation shared with Graph'],
    ['Records', 'Base', 'Offer mapping, charts, linked views and source tables'],
    ...plan.segments.filter(s => s.source).map(s => [s.source.title, 'Saved offer ' + s.source.id, 'Revision ' + s.source.revision + ' initial terms']),
  ]];
}

export function sourceDetail(host, plan, id) {
  const segment = plan.segments.find(s => 'source-' + s.id === id);
  host.append(node('h2', segment?.name ?? 'Scenario source'));
  const text = segment?.source ? JSON.stringify(segment.source, null, 2) : 'Manually editable scenario input';
  host.append(node('p', text), node('pre', JSON.stringify(segment ?? plan.company, null, 2)),
    button('Download source JSON', () => download('planning-source.json', JSON.stringify(segment ?? plan.company, null, 2), 'application/json')));
}

function plainTable(headers, rows) {
  const wrap = node('div', undefined, 'agentic-model-scroll agentic-table-frame'), table = node('table'), header = table.createTHead().insertRow();
  for (const h of headers) header.append(node('th', h));
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) tr.insertCell().textContent = value;
  }
  wrap.append(table);
  return wrap;
}

function createLedgerImportBar(currency, defaultPeriod, onImported, onError) {
  const sampleMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(defaultPeriod ?? '') ? defaultPeriod : new Date().toISOString().slice(0, 7);
  const area = node('textarea'), feedback = node('span', '', 'agentic-formula-hint'), bar = node('div', undefined, 'agentic-model-controls');
  area.rows = 3; area.maxLength = 20000;
  area.placeholder = `${sampleMonth}-05,4000 Subscriptions,recurring,Cycle billing,1250`;
  area.setAttribute('aria-label', 'Ledger CSV or JSON');
  bar.append(labelled('Ledger CSV or JSON', area), button('Import ledger entries', () => {
    try {
      const entries = parseLedgerImport(area.value, currency);
      if (!entries.length) throw Error('Enter at least one CSV or JSON ledger entry.');
      const msg = `Imported ${entries.length} ledger ${entries.length === 1 ? 'entry' : 'entries'}.`;
      onImported(entries, msg);
      area.value = '';
      feedback.textContent = msg;
    } catch (err) {
      feedback.textContent = err.message;
      onError?.(err.message);
    }
  }), feedback);
  return bar;
}

const JOURNAL = 'journal:';
const journalRow = (plan, period, kind) => plan.ledger?.find(row => row.id === JOURNAL + period + ':' + kind);
const settledTwice = (plan, period) => Boolean(journalRow(plan, period, 'sale')) && actualAt(plan.settlements, period) > 0;

function createJournalImportBar(plan, onAdded) {
  const bar = node('div', undefined, 'agentic-model-controls'), feedback = node('span', '', 'agentic-formula-hint'), picker = node('input');
  feedback.setAttribute('role', 'status');
  picker.type = 'file'; picker.accept = '.json,application/json';
  const add = async read => {
    try {
      const before = JSON.stringify(plan);
      const journal = await import('./merchant-journal-core.mjs').catch(() => { throw Error('Open the merchant journal once while online, then try again.'); });
      const data = await read(journal);
      if (!data?.entries?.length) throw Error('This journal has no confirmed entries yet.');
      if (!data.settings?.[0]?.merchantId || !Array.isArray(data.receipts)) throw Error('Choose a complete merchant journal backup with receipts.');
      if (JSON.stringify(plan) !== before) throw Error('Plan changed. Review the plan before importing.');
      const last = monthAt(plan.start, 23), { rows, pendingCount } = journal.journalLedgerRows(data, { currency: plan.currency, from: plan.start + '-01', through: last + '-31' });
      if (!bar.isConnected) return;
      if (!rows.length && !plan.ledger?.some(row => row.id.startsWith(JOURNAL))) throw Error(`No confirmed journal entries fall between ${plan.start} and ${last}.`);
      plan.ledger = mergeLedgerRows(plan.ledger, rows, JOURNAL, data.settings[0]);
      onAdded(`Journal totals updated: ${rows.length} monthly ${rows.length === 1 ? 'row' : 'rows'}. The forecast is unchanged.`
        + (pendingCount ? ` ${pendingCount} ${pendingCount === 1 ? 'line awaits' : 'lines await'} review and ${pendingCount === 1 ? 'is' : 'are'} not included.` : ''));
    } catch (error) { feedback.textContent = error.message; }
  };
  picker.onchange = () => {
    const file = picker.files?.[0];
    if (file) void add(async () => {
      if (file.size > 5_000_000) throw Error('Choose a journal backup under 5 MB.');
      try { return JSON.parse(await file.text()); } catch { throw Error('Choose a merchant journal backup from this workspace.'); }
    });
  };
  bar.append(button('Add journal totals', () => void add(journal => journal.exportJournal())), labelled('Or a journal backup file', picker), feedback);
  return bar;
}

function journalComparison(plan, months) {
  const fmt = value => formatValue(value, 'money', plan.currency), recorded = months.filter(m => journalRow(plan, m.period, 'sale') || journalRow(plan, m.period, 'expense'));
  if (!recorded.length) return [];
  const compare = (period, name, planned, row) => [period, name, fmt(planned), row ? fmt(row.amount) : 'Not recorded', row ? fmt(row.amount - planned) : '—'];
  const doubled = recorded.filter(m => settledTwice(plan, m.period)).map(m => m.period);
  const through = plan.ledger.filter(row => row.id.startsWith(JOURNAL)).map(row => row.date).sort().at(-1);
  return [node('h3', 'Journal compared with the plan'),
    plainTable(['Month', 'Item', 'Plan', 'Journal', 'Difference'], recorded.flatMap(m => [
      compare(m.period, 'Sales', m.data.receipts, journalRow(plan, m.period, 'sale')),
      compare(m.period, 'Costs', m.data.service + m.data.opex, journalRow(plan, m.period, 'expense'))])),
    node('p', 'Last journal entry: ' + through + '. A month in progress is compared with the plan for the whole month. Planned costs add service and operating costs, because the journal does not separate them.'),
    ...(doubled.length ? [node('p', 'Reported settlements also cover ' + doubled.join(', ') + '. The same sale can be in both, so they are never added together.')] : [])];
}

export function renderActualsInspector(host, { plan, selection, groups, onImportLedger, onClose }) {
  host.querySelector(':scope > .agentic-actuals-drawer')?.remove();
  const drawer = node('section', undefined, 'agentic-actuals-drawer');
  drawer.setAttribute('role', 'region');
  drawer.setAttribute('aria-label', 'Actuals drill-through');
  const key = selection?.key && METRICS[selection.key] ? selection.key : 'receipts', spec = METRICS[key];
  const groupObj = groups?.find(g => g.label === selection?.group) ?? groups?.[0];
  const periodLabel = selection?.group ?? groupObj?.label ?? plan.start;
  const modeled = groupObj ? periodValue(groupObj, key) : null;
  const drill = ledgerEntriesForCell(plan, key, periodLabel);
  const fmtMoney = v => formatValue(v, 'money', plan.currency);
  const fmtMetric = v => formatValue(v, spec.unit === 'money' ? 'money' : spec.unit, plan.currency);
  const diff = modeled == null ? null : drill.total - modeled;
  const head = node('div', undefined, 'agentic-model-controls');
  head.append(node('h3', `Actuals drill-through · ${spec.label} · ${periodLabel}`));
  if (onClose) head.append(button('Close actuals', onClose));
  drawer.append(
    head,
    node('p', `Ledger total ${fmtMetric(drill.total)} · Modeled: ${formatValue(modeled, spec.unit, plan.currency)} · Variance: ${fmtMetric(diff)} (${drill.reconciled ? 'Matches plan' : 'Needs review'})`),
    ...drill.overlaps.map(row => node('p', row.period + ' uses settlements of ' + fmtMoney(row.settlementAmount) +
      '. Journal sales of ' + fmtMoney(row.journalAmount) + ' are excluded. Which sales were paid remains unverified.')),
    plainTable(['Date', 'Account', 'Description', 'Amount'],
      drill.entries.length ? drill.entries.map(e => [e.date, e.account, e.description, fmtMoney(e.amount)]) : [['—', '—', 'No ledger lines recorded for this cell.', '—']]),
    ...(key === 'receipts' && groupObj?.months?.some(m => settledTwice(plan, m.period)) ? [node('p', 'Journal sales are left out where reported settlements cover the same month.')] : []),
    createLedgerImportBar(plan.currency, groupObj?.months?.[0]?.period ?? plan.start, entries => {
      if (selection && !entries.some(e => e.metric === selection.key)) selection.key = entries[0].metric;
      if (selection && entries[0].period && groups?.some(g => g.label === entries[0].period) && !entries.some(e => e.period.startsWith(selection.group))) {
        selection.group = entries[0].period;
      }
      onImportLedger?.(entries);
    }),
  );
  host.append(drawer);
  return drawer;
}

export function actualsPage(host, plan, months, mark, refresh, say) {
  const picker = node('input');
  picker.type = 'file';
  picker.accept = '.json,application/json';
  picker.onchange = async () => {
    try {
      const file = picker.files?.[0];
      if (!file || file.size > 512000) throw Error('Choose a revenue period JSON file under 500 kB');
      const before = JSON.stringify(plan);
      const result = readSettlementPeriod(JSON.parse(await file.text()), plan.currency, moneyDigits(plan.currency));
      if (!picker.isConnected) return;
      if (JSON.stringify(plan) !== before) throw Error('Plan changed. Review the current plan before importing.');
      if (!result.covered) throw Error('No settlement coverage for ' + plan.currency + '. Previous evidence was kept.');
      plan.settlements = { ...result, name: file.name.slice(0, 160) };
      mark(); refresh();
    } catch (e) { say(e.message); }
  };
  const fmt = v => formatValue(v, 'money', plan.currency), close = effectiveCloseMonth(plan);
  host.append(node('p', 'Import a Commerce revenue period export. Only complete months in the supplied period contribute settled amounts.'),
    labelled('Revenue period JSON', picker));
  if (plan.settlements) {
    const bar = node('div', undefined, 'agentic-model-controls');
    bar.append(node('p', plan.settlements.name + ' · ' + plan.settlements.lineCount + ' settlement lines · ' + plan.currency));
    if (close) bar.append(node('span', 'Covered close: ' + close));
    if (close && plan.closeMonth !== close) bar.append(button('Pin Last Close (' + close + ')', () => { plan.closeMonth = close; mark(); refresh(); }));
    host.append(bar);
  }
  host.append(node('p', 'Compare the plan with confirmed sales and expenses from the merchant journal. Adding them again replaces the earlier totals. The forecast does not change. Browser agents that can read this plan can then read these monthly totals.'),
    createJournalImportBar(plan, msg => { mark(); refresh(); say(msg); }), ...journalComparison(plan, months));
  host.append(createLedgerImportBar(plan.currency, months[0]?.period ?? plan.start, (entries, msg) => {
    plan.ledger = mergeLedgerRows(plan.ledger, entries);
    mark(); say(msg); refresh();
  }, say));
  if (plan.ledger?.length) {
    host.append(plainTable(['Date', 'Period', 'Account', 'Metric', 'Description', 'Amount'],
      plan.ledger.map(e => [e.date, e.period, e.account, METRICS[e.metric]?.label ?? e.metric, e.description, fmt(e.amount)])));
  }
  host.append(plainTable(['Month', 'Phase', 'Planned collections', 'Reported settlements', 'Difference', 'Variance %'], months.map(m => {
    const actual = actualAt(plan.settlements, m.period);
    const diff = actual === null ? null : actual - m.data.receipts;
    const pct = diff !== null && m.data.receipts > 0 ? formatValue((diff / m.data.receipts) * 100, '%', plan.currency) : '—';
    return [m.period, m.isLastClose ? 'Last close (LC)' : m.isActual ? 'Actuals' : 'Forecast', fmt(m.data.receipts), fmt(actual), fmt(diff), pct];
  })));
}

export function cohortTable(host, plan, months, first, last) {
  const start = months.slice(first, last + 1);
  host.append(node('h3', 'Acquisition cohorts'), plainTable(['Entry month', ...start.map(m => m.period)], start.map((m, i) => [
    m.period, ...start.map((_, j) => formatValue(cohortCount(months, i + first, j + first), 'count', plan.currency))])));
}

export function extraPage(host, id, plan, months, mark, refresh, say, registerHandle) {
  const fmt = n => formatValue(n, 'money', plan.currency), end = months.at(-1), notes = plan.notes ??= {};
  const exportText = (file, text) => button('Download ' + file, () => download(file, text, 'text/plain'));
  if (id === 'dashboard') {
    renderKpiSummary(host, [
      { id: 'kpi-active', label: 'Ending subscribers', value: formatValue(end.data.active, 'count', plan.currency) },
      { id: 'kpi-arr', label: 'Annualized billings', value: fmt(end.data.runRate) },
      { id: 'kpi-arpu', label: 'Revenue per subscriber', value: fmt(end.data.arpu) },
    ]);
    const chartBox = node('div', undefined, 'agentic-planning-chart');
    host.append(chartBox, plainTable(['Offer', 'Ending subscribers', 'Revenue', 'Gross profit'],
      end.segments.map(s => [s.label, formatValue(s.data.active, 'count', plan.currency), fmt(s.data.recurring), fmt(s.data.margin)])));
    void mountPlanningChart(chartBox, {
      type: 'area',
      tone: 'green',
      series: months.map(m => ({ label: m.period, tickLabel: m.period.slice(5), value: m.data.active, detail: formatValue(m.data.active, 'count', plan.currency) })),
    }).then(h => registerHandle?.(h)).catch(() => {});
  } else if (id === 'timeline') {
    const ganttHost = node('div', undefined, 'agentic-planning-timeline');
    host.append(ganttHost, plainTable(['Month', 'Staff', 'Payroll and operating costs', 'Capital purchases', 'Funding', 'Ending cash'],
      months.map(m => [m.period, m.data.staff, fmt(m.data.opex), fmt(m.data.capex), fmt(m.data.funding), fmt(m.data.cash)])));
    void mountPlanningTimeline(ganttHost, plan, months).then(h => registerHandle?.(h)).catch(() => {});
  } else if (id === 'expenses') {
    const expenses = plan.expenses ??= [], form = node('form', undefined, 'agentic-model-controls'), title = node('input'), amount = node('input'), date = node('input');
    title.required = true; title.maxLength = 100; amount.type = 'number'; amount.required = true; amount.step = '0.01'; amount.min = '0.01'; amount.max = '10000000'; date.type = 'date'; date.required = true;
    const submit = node('button', 'Record request'); submit.type = 'submit';
    form.append(labelled('Expense description', title), labelled('Requested amount', amount), labelled('Expense date', date), submit);
    form.onsubmit = e => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      if (expenses.length >= 100) { say('This scenario supports 100 requests.'); return; }
      expenses.push({ title: title.value.trim(), amount: amount.valueAsNumber, date: date.value, state: 'Requested' });
      mark();
      refresh();
    };
    host.append(node('p', 'Track reimbursement requests separately from forecast expenses.'), form,
      plainTable(['Description', 'Date', 'Amount', 'Review'], expenses.map(e => [e.title, e.date, fmt(e.amount), e.state])));
    for (const e of expenses.filter(e => e.state === 'Requested')) {
      host.append(button('Mark reviewed · ' + e.title, () => { e.state = 'Reviewed'; mark(); refresh(); }));
    }
  } else if (id === 'board') {
    const text = [brief(plan, months), 'Operating review', ...months.map(m => m.period + ' | Billings ' + fmt(m.data.recurring) + ' | Result ' + fmt(m.data.result) + ' | Cash ' + fmt(m.data.cash))].join('\n');
    host.append(node('pre', text), exportText('board-packet.txt', text));
  } else {
    const brand = id === 'identity', label = brand ? 'Brand and voice guidance' : 'Message to stakeholders', el = node('textarea');
    el.rows = 7; el.maxLength = 4000; el.value = notes[id] ?? (brand ? '' : brief(plan, months));
    el.oninput = () => { notes[id] = el.value; mark(); };
    host.append(labelled(label, el), button('Download text', () => download(brand ? 'brand-notes.txt' : 'stakeholder-message.txt', el.value, 'text/plain')));
  }
}
