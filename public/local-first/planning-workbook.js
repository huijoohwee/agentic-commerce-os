import { addressOf } from './schema.mjs';
import { createOfficeWorkbook } from './workbook-model.mjs';
import { OFFICE_CONTRACT, evaluateOfficeWorkbook } from './formula-engine.mjs';
import { exportSheetCsv, exportWorkbookXlsx, importSheetCsv, importWorkbookXlsx } from './exchange.mjs';
import { COMPANY_INPUTS, METRICS, OFFER_INPUTS } from './planning-catalog.js';
import { actualAt, cohortCount, monthAt, projectPlan } from './planning-model.js';
import { createWorkbookFacade } from './facade.mjs';

const SHEETS = Object.freeze(['Volume & Revenue', 'Assumptions', 'Financial Statements', 'Cohort Retention', 'Ledger', 'Actuals']);
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const cell = value => value == null ? null : typeof value === 'number'
  ? (Number.isFinite(value) ? { type: 'number', value } : null)
  : typeof value === 'boolean' ? { type: 'boolean', value } : { type: 'text', value: String(value) };
const put = (cells, row, column, value) => { const c = cell(value); if (c) cells[addressOf(row, column)] = c; };
const metricFormat = unit => unit === 'money' ? 'currency' : unit === '%' ? 'percent' : unit === 'count' ? 'integer' : 'decimal2';
const dateStart = period => Date.parse(`${period}-01T00:00:00Z`);
const monthEnd = period => dateStart(monthAt(period, 1));

function sheetRows(name, matrix, { columns = 26, styles = {} } = {}) {
  const cells = {};
  matrix.forEach((row, r) => row.forEach((value, c) => put(cells, r, c, value)));
  return { sheetId: name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_'), name, rows: Math.max(1, matrix.length), columns, cells, styles };
}

function assumptionsSheet(plan) {
  const cells = {}, styles = {}, driverRows = new Map();
  const rows = [['Scope', 'Offer ID', 'Driver', 'Value', 'Unit']];
  const add = (scope, id, driver, value, spec) => {
    const row = rows.length;
    rows.push([scope, id, driver, value, spec.unit]);
    driverRows.set(`${scope}:${id}:${driver}`, row);
    styles[addressOf(row, 3)] = { numfmt: metricFormat(spec.unit) };
  };
  for (const [driver, spec] of Object.entries(COMPANY_INPUTS)) add('company', '', driver, plan.company[driver], spec);
  for (const offer of plan.segments) for (const [driver, spec] of Object.entries(OFFER_INPUTS)) add('offer', offer.id, driver, offer[driver], spec);
  rows.forEach((row, r) => row.forEach((value, c) => put(cells, r, c, value)));
  return { sheet: { sheetId: 'assumptions', name: 'Assumptions', rows: rows.length, columns: 5, cells, styles }, driverRows };
}

function buildVolumeSheet(plan, months, assumptions) {
  const keys = Object.keys(METRICS), rows = [['Metric', ...months.map(month => month.period)]], definitions = [];
  const parentRows = new Map(), segmentRows = new Map();
  for (const key of keys) {
    parentRows.set(key, rows.length);
    definitions.push({ kind: 'parent', key, row: rows.length });
    rows.push([METRICS[key].label, ...months.map(month => month.data[key] ?? null)]);
    const visible = months[0].segments.filter(offer => Object.hasOwn(offer.data, key));
    if (!visible.length) continue;
    for (const offer of visible) {
      const row = rows.length;
      segmentRows.set(`${key}:${offer.id}`, row);
      definitions.push({ kind: 'offer', key, row, offer });
      rows.push([`  ${offer.label} · ${METRICS[key].label}`, ...months.map(month => month.segments.find(s => s.id === offer.id)?.data[key] ?? null)]);
    }
  }
  const cells = {}, styles = {};
  rows.forEach((row, r) => row.forEach((value, c) => put(cells, r, c, value)));
  const formula = (row, column, expression) => { cells[addressOf(row, column)] = { type: 'formula', value: expression }; };
  for (const def of definitions) {
    const spec = METRICS[def.key];
    if (def.kind === 'offer') {
      const activeRow = segmentRows.get(`active:${def.offer.id}`);
      const priceRow = assumptions.driverRows.get(`offer:${def.offer.id}:price`);
      const costRow = assumptions.driverRows.get(`offer:${def.offer.id}:cost`);
      for (let c = 1; c <= months.length; c++) {
        const ref = addressOf(def.row, c), active = activeRow === undefined ? null : addressOf(activeRow, c);
        if (def.key === 'recurring' && active && priceRow !== undefined) formula(def.row, c, `=${active}*Assumptions!D${priceRow + 1}`);
        else if (def.key === 'service' && active && costRow !== undefined) formula(def.row, c, `=${active}*Assumptions!D${costRow + 1}`);
        else if (def.key === 'runRate' && segmentRows.has(`recurring:${def.offer.id}`)) formula(def.row, c, `=${addressOf(segmentRows.get(`recurring:${def.offer.id}`), c)}*12`);
        else if (def.key === 'margin' && segmentRows.has(`recurring:${def.offer.id}`) && segmentRows.has(`service:${def.offer.id}`)) {
          formula(def.row, c, `=${addressOf(segmentRows.get(`recurring:${def.offer.id}`), c)}-${addressOf(segmentRows.get(`service:${def.offer.id}`), c)}`);
        } else if (def.key === 'arpu' && segmentRows.has(`recurring:${def.offer.id}`) && active) {
          formula(def.row, c, `=IF(${active}=0,0,${addressOf(segmentRows.get(`recurring:${def.offer.id}`), c)}/${active})`);
        }
        if (spec.unit === 'money' || spec.unit === '%' || spec.unit === 'count') styles[ref] = { numfmt: metricFormat(spec.unit) };
      }
      continue;
    }
    const childRows = months[0].segments.map(s => segmentRows.get(`${def.key}:${s.id}`)).filter(Number.isInteger);
    for (let c = 1; c <= months.length; c++) {
      const ref = addressOf(def.row, c);
      if (childRows.length && ['sum', 'last', 'first'].includes(spec.aggregation)) {
        formula(def.row, c, `=SUM(${addressOf(childRows[0], c)}:${addressOf(childRows.at(-1), c)})`);
      } else if (def.key === 'runRate' && parentRows.has('recurring')) {
        formula(def.row, c, `=${addressOf(parentRows.get('recurring'), c)}*12`);
      } else if (def.key === 'margin' && parentRows.has('recurring') && parentRows.has('service')) {
        formula(def.row, c, `=${addressOf(parentRows.get('recurring'), c)}-${addressOf(parentRows.get('service'), c)}`);
      } else if (def.key === 'arpu' && parentRows.has('active') && parentRows.has('recurring')) {
        const active = addressOf(parentRows.get('active'), c), recurring = addressOf(parentRows.get('recurring'), c);
        formula(def.row, c, `=IF(${active}=0,0,${recurring}/${active})`);
      } else if (def.key === 'marginRate' && parentRows.has('recurring') && parentRows.has('margin')) {
        const recurring = addressOf(parentRows.get('recurring'), c), margin = addressOf(parentRows.get('margin'), c);
        formula(def.row, c, `=IF(${recurring}=0,0,${margin}/${recurring}*100)`);
      }
      if (spec.unit === 'money' || spec.unit === '%' || spec.unit === 'count') styles[ref] = { numfmt: metricFormat(spec.unit) };
    }
  }
  for (let r = 0; r < rows.length; r++) styles[addressOf(r, 0)] = { bold: definitions.some(d => d.kind === 'parent' && d.row === r) };
  return { sheet: { sheetId: 'volume_revenue', name: 'Volume & Revenue', rows: rows.length, columns: 26, cells, styles }, parentRows, segmentRows };
}

function statementsSheet(months, volume) {
  const keys = ['recurring', 'service', 'margin', 'opex', 'result', 'receipts', 'paid', 'burn', 'cashFlow', 'cash', 'assets', 'liabilitiesEquity', 'check'];
  const rows = [['Financial metric', ...months.map(month => month.period)]], rowByKey = new Map(), cells = {}, styles = {};
  for (const key of keys) {
    rowByKey.set(key, rows.length);
    rows.push([METRICS[key].label, ...months.map(month => month.data[key] ?? null)]);
  }
  rows.forEach((row, r) => row.forEach((value, c) => put(cells, r, c, value)));
  for (const key of keys) {
    const row = rowByKey.get(key), sourceRow = volume.parentRows.get(key);
    for (let c = 1; c <= months.length; c++) {
      if (key === 'check') {
        const assets = addressOf(rowByKey.get('assets'), c), le = addressOf(rowByKey.get('liabilitiesEquity'), c);
        cells[addressOf(row, c)] = { type: 'formula', value: `=${assets}-${le}` };
      } else if (sourceRow !== undefined) {
        cells[addressOf(row, c)] = { type: 'formula', value: `='Volume & Revenue'!${addressOf(sourceRow, c)}` };
      }
      const unit = METRICS[key].unit;
      if (unit === 'money' || unit === '%' || unit === 'count') styles[addressOf(row, c)] = { numfmt: metricFormat(unit) };
    }
  }
  return { sheet: { sheetId: 'financial_statements', name: 'Financial Statements', rows: rows.length, columns: 26, cells, styles }, rowByKey };
}

function cohortSheet(plan, months) {
  const periods = months.map(month => month.period), rows = [['Entry month', ...periods]];
  for (let cohort = 0; cohort < months.length; cohort++) rows.push([periods[cohort], ...months.map((_, period) => cohortCount(months, cohort, period))]);
  return sheetRows('Cohort Retention', rows);
}

function ledgerSheet(plan) {
  const rows = [['Date', 'Period', 'Account', 'Metric', 'Description', 'Amount', 'Offer ID']];
  for (const entry of plan.ledger ?? []) rows.push([entry.date, entry.period, entry.account, entry.metric, entry.description, entry.amount, entry.segmentId ?? '']);
  return sheetRows('Ledger', rows, { columns: 7 });
}

function actualsSheet(plan, months) {
  const rows = [['Period', 'Metric', 'Value']];
  for (const month of months) rows.push([month.period, 'receipts', actualAt(plan.settlements, month.period)]);
  return sheetRows('Actuals', rows, { columns: 3 });
}

export function buildPlanningWorkbook(plan) {
  const months = projectPlan(plan), assumptions = assumptionsSheet(plan), volume = buildVolumeSheet(plan, months, assumptions), statements = statementsSheet(months, volume);
  const workbook = createOfficeWorkbook({
    contract: OFFICE_CONTRACT, workbookId: `planning_${plan.id}`, name: plan.name,
    sheets: [volume.sheet, assumptions.sheet, statements.sheet, cohortSheet(plan, months), ledgerSheet(plan), actualsSheet(plan, months)],
  });
  const facade = createWorkbookFacade(workbook), book = facade.getActiveWorkbook();
  const assumptionTab = book.getSheetByName('Assumptions');
  for (const [id, offer] of plan.segments.map(s => [s.id, s])) {
    const row = assumptions.driverRows.get(`offer:${id}:price`);
    if (row !== undefined) assumptionTab.getRange(addressOf(row, 3)).createOrUpdateNote(`Scenario assumption for ${offer.name}. Edit this value and import the workbook to update the offer driver.`);
  }
  const volumeTab = book.getSheetByName('Volume & Revenue');
  for (const key of ['recurring', 'active', 'cash']) {
    const row = volume.parentRows.get(key);
    if (row !== undefined) volumeTab.addSparkline(addressOf(row, 25), `${addressOf(row, 1)}:${addressOf(row, months.length)}`, 'line');
  }
  const checkRow = statements.rowByKey.get('check'), checkRange = `${addressOf(checkRow, 1)}:${addressOf(checkRow, months.length)}`;
  const statementsTab = book.getSheetByName('Financial Statements');
  statementsTab.addConditionalFormattingRule({ id: 'unbalanced_positive', range: checkRange, kind: 'greaterThan', value: 0, tone: 'critical' });
  statementsTab.addConditionalFormattingRule({ id: 'unbalanced_negative', range: checkRange, kind: 'lessThan', value: 0, tone: 'critical' });
  return { workbook: book.save(), months, sheets: SHEETS };
}

export function exportPlanningWorkbook(plan, { includeFormulas = true } = {}) {
  return exportWorkbookXlsx(buildPlanningWorkbook(plan).workbook, { includeFormulas });
}

function tableRows(sheet, evaluated) {
  if (!sheet) return [];
  const values = evaluated.sheets[sheet.sheetId] ?? {};
  const at = (row, col) => {
    const address = addressOf(row, col), state = values[address];
    if (state?.error) throw Error(`Import formula error at ${sheet.name}!${address}: ${state.error}`);
    return state?.value ?? sheet.cells[address]?.value ?? null;
  };
  const rows = [];
  for (let row = 1; row < sheet.rows; row++) rows.push(Array.from({ length: sheet.columns }, (_, col) => at(row, col)));
  return rows;
}

function importAssumptions(plan, sheet, evaluated) {
  if (!sheet) return;
  const rows = tableRows(sheet, evaluated);
  for (const [index, row] of rows.entries()) {
    const [scope, id, driver, raw] = row;
    if (!driver || raw === null || raw === '') continue;
    const spec = scope === 'company' ? COMPANY_INPUTS[driver] : scope === 'offer' ? OFFER_INPUTS[driver] : null;
    if (!spec) throw Error(`Unsupported assumption driver on row ${index + 2}: ${driver}`);
    const value = typeof raw === 'number' ? raw : Number(raw);
    const min = spec.unit === 'period' ? 1 : 0;
    if (!Number.isFinite(value) || value < min || value > spec.max || (['period', 'count'].includes(spec.unit) && !Number.isInteger(value))) {
      throw Error(`Invalid ${driver} assumption on row ${index + 2}`);
    }
    if (scope === 'company') plan.company[driver] = value;
    else {
      const offer = plan.segments.find(segment => segment.id === id);
      if (!offer) throw Error(`Unknown offer id on assumption row ${index + 2}: ${id}`);
      offer[driver] = value;
    }
  }
}

function importActuals(plan, sheet, evaluated) {
  if (!sheet) return;
  const rows = tableRows(sheet, evaluated), byMonth = { ...(plan.settlements?.byMonth ?? {}) };
  let changed = false;
  for (const [index, [period, metric, raw]] of rows.entries()) {
    if (!period || !metric || raw === null || raw === '') continue;
    if (metric !== 'receipts' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period))) throw Error(`Invalid actuals row ${index + 2}`);
    if (String(raw).toUpperCase() === 'CLEAR') delete byMonth[period];
    else {
      const value = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(value) || value < 0) throw Error(`Invalid receipts actual on row ${index + 2}`);
      byMonth[period] = value;
    }
    changed = true;
  }
  if (!changed) return;
  const periods = Object.keys(byMonth).filter(period => /^\d{4}-(0[1-9]|1[0-2])$/.test(period)).sort();
  if (!periods.length) { plan.settlements = null; plan.closeMonth = null; return; }
  plan.settlements = {
    ...(plan.settlements ?? {}), start: dateStart(periods[0]), end: monthEnd(periods.at(-1)), byMonth,
    currency: plan.currency,
  };
  plan.closeMonth = periods.at(-1);
}

function importLedger(plan, sheet, evaluated) {
  if (!sheet) return;
  const rows = tableRows(sheet, evaluated), entries = [];
  for (const [index, [date, period, account, metric, description, rawAmount, segmentId]] of rows.entries()) {
    if (!date) continue;
    const amount = typeof rawAmount === 'number' ? rawAmount : Number(rawAmount);
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(date)) || !Number.isFinite(amount) || !Object.hasOwn(METRICS, metric)) {
      throw Error(`Invalid ledger row ${index + 2}`);
    }
    entries.push({ id: `imported-${index + 1}`, date, period: String(period || date.slice(0, 7)), account: String(account || 'General'), metric, description: String(description || ''), amount, segmentId: segmentId || null });
  }
  if (entries.length > 250) throw Error('An imported ledger supports up to 250 rows');
  plan.ledger = entries;
}

export function applyPlanningWorkbook(plan, workbook) {
  if (workbook?.contract !== OFFICE_CONTRACT) throw Error('Import is not a supported planning workbook');
  const next = structuredClone(plan), evaluated = evaluateOfficeWorkbook(workbook);
  importAssumptions(next, workbook.sheetOrder.map(id => workbook.sheets[id]).find(sheet => sheet.name === 'Assumptions'), evaluated);
  importActuals(next, workbook.sheetOrder.map(id => workbook.sheets[id]).find(sheet => sheet.name === 'Actuals'), evaluated);
  importLedger(next, workbook.sheetOrder.map(id => workbook.sheets[id]).find(sheet => sheet.name === 'Ledger'), evaluated);
  projectPlan(next);
  return next;
}

export function importPlanningWorkbook(bytes, plan) {
  return applyPlanningWorkbook(plan, importWorkbookXlsx(bytes, { name: plan.name }));
}

export function importPlanningCsv(text, sheetName, plan) {
  const normalized = String(sheetName ?? '').toLowerCase().replace(/\.csv$/i, '').replaceAll(/[^a-z]+/g, ' ').trim();
  const tab = normalized.includes('assumption') ? 'Assumptions' : normalized.includes('actual') ? 'Actuals'
    : normalized.includes('ledger') ? 'Ledger' : null;
  if (!tab) throw Error('Name the CSV file assumptions.csv, actuals.csv or ledger.csv before import');
  const workbook = importSheetCsv(text, { name: plan.name, sheetId: tab.toLowerCase().replaceAll(' ', '_'), sheetName: tab });
  return applyPlanningWorkbook(plan, workbook);
}

export function exportPlanningCsvSheet(plan, sheetName) {
  const { workbook } = buildPlanningWorkbook(plan), sheet = workbook.sheetOrder.map(id => workbook.sheets[id]).find(item => item.name === sheetName);
  if (!sheet) throw Error('Unknown planning workbook sheet: ' + sheetName);
  return exportSheetCsv(workbook, sheet.sheetId);
}

export function exportPlanningMonthlyCsv(plan, months, keys, metrics = METRICS) {
  const rows = [['Period', ...keys.map(key => metrics[key]?.label ?? key)], ...months.map(month => [month.period, ...keys.map(key => month.data[key] ?? '')])];
  const workbook = createOfficeWorkbook({ name: plan.name, sheetId: 'monthly_values', sheetName: 'Monthly values', rows: rows.length, columns: rows[0].length,
    cells: Object.fromEntries(rows.flatMap((row, r) => row.map((value, c) => [addressOf(r, c), cell(value)]).filter(([, item]) => item))) });
  return exportSheetCsv(workbook, workbook.activeSheetId);
}

export function planningWorkbookMimeType() { return XLSX_MIME; }
