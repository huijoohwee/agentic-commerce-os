/*!
MIT License

Copyright (c) 2026 huijoohwee

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import { moneyDigits } from './launch.js';
import {
  actualAt, readSettlementPeriod, cohortCount, periodValue, summarizePeriodSeries,
  monthAt, effectiveCloseMonth, groupDimensionSlices, parseLedgerImport, ledgerEntriesForCell,
} from './planning-model.js';
import { node, button, labelled } from './planning-grid.js';
import { METRICS, DIMENSION_AXES, formatValue } from './planning-catalog.js';
import { createKeyTypeValueRows, createFieldTypeIcon } from './key-type-value.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function storeZip(entries) {
  const enc = new TextEncoder(), locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameBytes = enc.encode(name), data = typeof content === 'string' ? enc.encode(content) : content;
    const sum = crc32(data), size = data.length, local = new Uint8Array(30 + nameBytes.length + size), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, sum, true); lv.setUint32(18, size, true); lv.setUint32(22, size, true); lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30); local.set(data, 30 + nameBytes.length); locals.push(local);
    const central = new Uint8Array(46 + nameBytes.length), cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, sum, true); cv.setUint32(20, size, true); cv.setUint32(24, size, true); cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true); central.set(nameBytes, 46); centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0), eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + 22);
  let pos = 0;
  for (const part of [...locals, ...centrals, eocd]) { out.set(part, pos); pos += part.length; }
  return out;
}

const xmlEscape = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function excelCol(idx) {
  let n = idx + 1, out = '';
  while (n > 0) { out = String.fromCharCode(65 + (n - 1) % 26) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

export function buildWorkbookXlsx(plan, groups, keys, { includeFormulas = true } = {}) {
  const sheetTitle = String(plan.name || 'Model').replace(/[\\/*?:[\]]/g, ' ').trim().slice(0, 31) || 'Model';
  const firstMonth = groups[0].months[0];
  const rowDefs = [];
  const parentRowByKey = {};

  for (const key of keys) {
    const hasSegments = Object.hasOwn(firstMonth.segments[0].data, key);
    const segRows = [];
    if (hasSegments) {
      for (const seg of firstMonth.segments) {
        const rNum = rowDefs.length + 2;
        segRows.push(rNum);
        rowDefs.push({ kind: 'segment', key, segId: seg.id, label: `  ${seg.label} (${METRICS[key].label})`, rowNum: rNum });
      }
    }
    const rNum = rowDefs.length + 2;
    parentRowByKey[key] = rNum;
    rowDefs.push({ kind: 'metric', key, label: METRICS[key].label, rowNum: rNum, segRows });
  }

  const periodCols = groups.length;
  const totalColIdx = 1 + periodCols, avgColIdx = 2 + periodCols;
  const firstPeriodCol = excelCol(1), lastPeriodCol = excelCol(periodCols);
  const headerCells = ['Metric', ...groups.map(g => g.label + (g.isLastClose ? ' (LC)' : '')), 'Total', 'Average']
    .map((h, c) => `<c r="${excelCol(c)}1" s="1" t="inlineStr"><is><t>${xmlEscape(h)}</t></is></c>`).join('');
  const xmlRows = [`<row r="1">${headerCells}</row>`];

  const styleForUnit = unit => unit === 'money' ? 2 : unit === '%' ? 3 : 4;
  for (const def of rowDefs) {
    const spec = METRICS[def.key], s = styleForUnit(spec.unit);
    const cells = [`<c r="A${def.rowNum}" t="inlineStr"><is><t>${xmlEscape(def.label)}</t></is></c>`];
    groups.forEach((group, idx) => {
      const col = excelCol(idx + 1), ref = `${col}${def.rowNum}`;
      const val = periodValue(group, def.key, def.segId);
      let f = null;
      if (includeFormulas && def.kind === 'metric') {
        if (def.segRows.length) f = `SUM(${col}${def.segRows[0]}:${col}${def.segRows.at(-1)})`;
        else if (def.key === 'runRate' && parentRowByKey.recurring) f = `${col}${parentRowByKey.recurring}*12`;
        else if (def.key === 'arpu' && parentRowByKey.recurring && parentRowByKey.active) f = `IF(${col}${parentRowByKey.active}=0,0,${col}${parentRowByKey.recurring}/${col}${parentRowByKey.active})`;
        else if (def.key === 'margin' && parentRowByKey.recurring && parentRowByKey.service) f = `${col}${parentRowByKey.recurring}-${col}${parentRowByKey.service}`;
        else if (def.key === 'result' && parentRowByKey.margin && parentRowByKey.opex) f = `${col}${parentRowByKey.margin}-${col}${parentRowByKey.opex}`;
        else if (def.key === 'assets' && parentRowByKey.cash && parentRowByKey.ar && parentRowByKey.equipment) f = `${col}${parentRowByKey.cash}+${col}${parentRowByKey.ar}+${col}${parentRowByKey.equipment}`;
        else if (def.key === 'liabilitiesEquity' && parentRowByKey.ap && parentRowByKey.equity) f = `${col}${parentRowByKey.ap}+${col}${parentRowByKey.equity}`;
        else if (def.key === 'check' && parentRowByKey.assets && parentRowByKey.liabilitiesEquity) f = `${col}${parentRowByKey.assets}-${col}${parentRowByKey.liabilitiesEquity}`;
      }
      if (val == null || !Number.isFinite(val)) {
        cells.push(`<c r="${ref}" s="${s}"/>`);
      } else if (f) {
        cells.push(`<c r="${ref}" s="${s}"><f>${xmlEscape(f)}</f><v>${Number(val.toFixed(6))}</v></c>`);
      } else {
        cells.push(`<c r="${ref}" s="${s}"><v>${Number(val.toFixed(6))}</v></c>`);
      }
    });

    const summary = summarizePeriodSeries(groups, def.key, def.segId);
    const totalRef = `${excelCol(totalColIdx)}${def.rowNum}`, avgRef = `${excelCol(avgColIdx)}${def.rowNum}`;
    const totalFormula = includeFormulas && spec.aggregation === 'sum' && periodCols > 0
      ? `SUM(${firstPeriodCol}${def.rowNum}:${lastPeriodCol}${def.rowNum})`
      : includeFormulas && spec.aggregation === 'last' && periodCols > 0
        ? `${lastPeriodCol}${def.rowNum}`
        : includeFormulas && spec.aggregation === 'first' && periodCols > 0
          ? `${firstPeriodCol}${def.rowNum}`
          : null;
    const avgFormula = includeFormulas && periodCols > 0 ? `AVERAGE(${firstPeriodCol}${def.rowNum}:${lastPeriodCol}${def.rowNum})` : null;
    cells.push(summary.total == null ? `<c r="${totalRef}" s="${s}"/>`
      : totalFormula ? `<c r="${totalRef}" s="${s}"><f>${totalFormula}</f><v>${Number(summary.total.toFixed(6))}</v></c>`
        : `<c r="${totalRef}" s="${s}"><v>${Number(summary.total.toFixed(6))}</v></c>`);
    cells.push(summary.average == null ? `<c r="${avgRef}" s="${s}"/>`
      : avgFormula ? `<c r="${avgRef}" s="${s}"><f>${avgFormula}</f><v>${Number(summary.average.toFixed(6))}</v></c>`
        : `<c r="${avgRef}" s="${s}"><v>${Number(summary.average.toFixed(6))}</v></c>`);
    xmlRows.push(`<row r="${def.rowNum}">${cells.join('')}</row>`);
  }

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEscape(sheetTitle)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="0.00&quot;%&quot;"/><numFmt numFmtId="166" formatCode="#,##0.##"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetData>${xmlRows.join('')}</sheetData></worksheet>`;

  return storeZip([
    ['[Content_Types].xml', contentTypes],
    ['_rels/.rels', rootRels],
    ['xl/workbook.xml', workbookXml],
    ['xl/_rels/workbook.xml.rels', wbRels],
    ['xl/styles.xml', stylesXml],
    ['xl/worksheets/sheet1.xml', sheetXml],
  ]);
}

export function download(name, payload, type) {
  const url = URL.createObjectURL(new Blob([payload], { type }));
  const link = node('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderDownloadPanel(host, { plan, groups, keys, months, recentExports, open = false, onToggle, onExported }) {
  const details = node('details', undefined, 'agentic-download-panel');
  details.open = Boolean(open);
  if (onToggle) details.ontoggle = () => onToggle(details.open);
  const summary = node('summary', 'Download spreadsheet');
  details.append(summary);
  const body = node('div', undefined, 'agentic-download-menu');
  const triggerXlsx = includeFormulas => {
    const suffix = includeFormulas ? 'formulas' : 'values';
    const file = `planning-${suffix}.xlsx`;
    const bytes = buildWorkbookXlsx(plan, groups, keys, { includeFormulas });
    download(file, bytes, XLSX_MIME);
    onExported({ file, mode: includeFormulas ? 'Excel (.xlsx) · With formulas' : 'Excel (.xlsx) · Values only', bytes: bytes.length, at: new Date().toISOString().slice(11, 19) });
  };
  body.append(
    button('Download Excel (.xlsx) · With formulas', () => triggerXlsx(true)),
    button('Download Excel (.xlsx) · Values only', () => triggerXlsx(false)),
    button('Download CSV · Monthly values', () => {
      exportPeriods(plan, months, keys, METRICS);
      onExported({ file: 'planning-periods.csv', mode: 'CSV · Values', bytes: 0, at: new Date().toISOString().slice(11, 19) });
    }),
  );
  if (recentExports?.length) {
    const list = node('ul', undefined, 'agentic-recent-exports');
    for (const item of recentExports.slice(0, 5)) {
      list.append(node('li', `${item.file} · ${item.mode} · ${item.at}`));
    }
    body.append(node('p', 'Recent exports'), list);
  }
  details.append(body);
  host.append(details);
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
  const quote = v => '"' + String(v).replaceAll('"', '""') + '"';
  const rows = [['Period', ...keys.map(k => metrics[k].label)], ...months.map(m => [m.period, ...keys.map(k => m.data[k] ?? '')])];
  download('planning-periods.csv', rows.map(r => r.map(quote).join(',')).join('\r\n'), 'text/csv');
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

function createLedgerImportBar(currency, onImported, onError) {
  const area = node('textarea'), feedback = node('span', '', 'agentic-formula-hint'), bar = node('div', undefined, 'agentic-model-controls');
  area.rows = 3; area.maxLength = 20000;
  area.placeholder = '2026-12-05,4000 Subscriptions,recurring,Annual invoice,1250';
  area.setAttribute('aria-label', 'Ledger CSV or JSON');
  bar.append(labelled('Ledger CSV or JSON', area), button('Import ledger entries', () => {
    try {
      const entries = parseLedgerImport(area.value, currency);
      if (!entries.length) throw Error('Enter at least one CSV or JSON ledger entry.');
      area.value = '';
      const msg = `Imported ${entries.length} ledger ${entries.length === 1 ? 'entry' : 'entries'}.`;
      feedback.textContent = msg;
      onImported(entries, msg);
    } catch (err) {
      feedback.textContent = err.message;
      onError?.(err.message);
    }
  }), feedback);
  return bar;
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
    node('p', `Reconciled ledger: ${fmtMetric(drill.total)} · Modeled: ${formatValue(modeled, spec.unit, plan.currency)} · Variance: ${fmtMetric(diff)} (${drill.reconciled ? 'Reconciled' : 'Unreconciled'})`),
    plainTable(['Date', 'Account', 'Description', 'Amount'],
      drill.entries.length ? drill.entries.map(e => [e.date, e.account, e.description, fmtMoney(e.amount)]) : [['—', '—', 'No ledger lines recorded for this cell.', '—']]),
    createLedgerImportBar(plan.currency, entries => {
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
      const result = readSettlementPeriod(JSON.parse(await file.text()), plan.currency, moneyDigits(plan.currency));
      if (!picker.isConnected) return;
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
  host.append(createLedgerImportBar(plan.currency, (entries, msg) => {
    plan.ledger = [...(plan.ledger ?? []), ...entries].slice(0, 250);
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
