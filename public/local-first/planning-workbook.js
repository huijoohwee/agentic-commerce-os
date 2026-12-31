import { CURRENCIES, addressOf } from './schema.mjs';
import { createOfficeWorkbook } from './workbook-model.mjs';
import { OFFICE_CONTRACT, evaluateOfficeWorkbook } from './formula-engine.mjs';
import { exportSheetCsv, exportWorkbookXlsx, importSheetCsv, importWorkbookXlsx, openArchive } from './exchange.mjs';
import { COMPANY_INPUTS, METRICS, OFFER_INPUTS } from './planning-catalog.js';
import { COMPANY_RULES, RATIOS, SEGMENT_RULES, actualAt, cohortCount, monthAt, projectPlan } from './planning-model.js';
import { createWorkbookFacade } from './facade.mjs';

const SHEETS = Object.freeze(['Volume & Revenue', 'Assumptions', 'Financial Statements', 'Cohort Retention', 'Ledger', 'Actuals']);
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const cell = value => value == null ? null : typeof value === 'number'
  ? (Number.isFinite(value) ? { type: 'number', value } : null)
  : typeof value === 'boolean' ? { type: 'boolean', value } : { type: 'text', value: String(value) };
const put = (cells, row, column, value) => { const c = cell(value); if (c) cells[addressOf(row, column)] = c; };
/** Money cells name their currency, such as [$MYR] #,##0.00, so a file can never pass for dollars. */
const moneyFormat = currency => { const decimals = CURRENCIES[currency]?.decimals ?? 2; return `[$${currency}] #,##0${decimals ? '.' + '0'.repeat(decimals) : ''}`; };
const metricFormat = (unit, currency) => unit === 'money' ? moneyFormat(currency) : unit === '%' ? 'percent' : unit === 'count' ? 'integer' : 'decimal2';
// The plan holds 25% as 25. Excel holds it as 0.25. The unit label says which one a file uses.
const EXCEL_PERCENT = '% (0.25 = 25%)', PLAN_PERCENT = '%';
const toExcelPercent = value => Number((value / 100).toPrecision(15)), toPlanPercent = value => Number((value * 100).toPrecision(15));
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
  rows.push(['plan', '', 'currency', plan.currency, 'ISO code']);
  const add = (scope, id, driver, value, spec) => {
    const row = rows.length, percent = spec.unit === '%';
    rows.push([scope, id, driver, percent ? toExcelPercent(value) : value, percent ? EXCEL_PERCENT : spec.unit]);
    driverRows.set(`${scope}:${id}:${driver}`, row);
    styles[addressOf(row, 3)] = { numfmt: metricFormat(spec.unit, plan.currency) };
  };
  for (const [driver, spec] of Object.entries(COMPANY_INPUTS)) add('company', '', driver, plan.company[driver], spec);
  for (const offer of plan.segments) for (const [driver, spec] of Object.entries(OFFER_INPUTS)) add('offer', offer.id, driver, offer[driver], spec);
  rows.forEach((row, r) => row.forEach((value, c) => put(cells, r, c, value)));
  return { sheet: { sheetId: 'assumptions', name: 'Assumptions', rows: rows.length, columns: 5, cells, styles }, driverRows };
}

const PERCENT_KEYS = new Set(Object.entries({ ...OFFER_INPUTS, ...COMPANY_INPUTS }).filter(([, spec]) => spec.unit === '%').map(([key]) => key));
/** Write one of the plan's own rules as an Excel formula. Percentages are already fractions there, so the rule's 100 falls away. */
function excelFormula(key, rule, resolve) {
  const percent = METRICS[key]?.unit === '%', text = percent ? rule.replace(/ \* 100$/, '') : rule;
  const body = text.replace(/\b([a-z]\w*)\b( \/ 100)?/gi, (_, name, scale) => PERCENT_KEYS.has(name) ? (scale ? resolve(name) : `(${resolve(name)}*100)`) : resolve(name) + (scale ?? ''));
  return Object.hasOwn(RATIOS, key) ? `=IFERROR(${body},"")` : `=${body}`;
}

function buildVolumeSheet(plan, months, assumptions) {
  const keys = Object.keys(METRICS), rows = [['Metric', ...months.map(month => month.period)]], cells = {}, styles = {};
  const rowKeys = [null], parentRows = new Map(), segmentRows = new Map(), offers = months[0].segments;
  const driver = (scope, id, name) => `Assumptions!$D$${assumptions.driverRows.get(`${scope}:${id}:${name}`) + 1}`;
  const company = name => driver('company', '', name);
  for (const key of keys) {
    // A row the owner replaced with a formula of their own keeps its calculated values, and its label says so.
    const used = months[0].formulas[key]?.expression, custom = used !== undefined && used !== COMPANY_RULES[key] && !used.startsWith('Sum across offers') && key !== 'runway';
    parentRows.set(key, { row: rows.length, typed: custom });
    rowKeys.push(key);
    rows.push([METRICS[key].label + (custom ? ' (custom formula, fixed values)' : ''), ...months.map(month => month.data[key] ?? null)]);
    styles[addressOf(rows.length - 1, 0)] = { bold: true };
    offers.forEach((offer, index) => {
      if (!Object.hasOwn(offer.data, key)) return;
      const typed = Object.hasOwn(SEGMENT_RULES, key) && offer.formulas[key]?.expression !== SEGMENT_RULES[key];
      segmentRows.set(`${key}:${offer.id}`, { row: rows.length, typed });
      rowKeys.push(key);
      rows.push([`  ${offer.label} · ${METRICS[key].label}${typed ? ' (custom formula, fixed values)' : ''}`, ...months.map(month => month.segments[index].data[key] ?? null)]);
    });
  }
  const monthRow = rows.length;
  rows.push(['Month number', ...months.map((_, index) => index + 1)]);
  rows.forEach((row, r) => row.forEach((value, c) => put(cells, r, c, METRICS[rowKeys[r]]?.unit === '%' && typeof value === 'number' ? toExcelPercent(value) : value)));

  const write = (entry, c, formula) => { if (!entry.typed) cells[addressOf(entry.row, c)] = { type: 'formula', value: formula }; };
  // "cash / burn" or "cash / (burn + capex)": the model states its own divisor, so both always agree.
  const spending = /^cash \/ (\(.+?\)|\w+)/.exec(months[0].formulas.runway.forecastFormula)[1];
  for (let c = 1; c <= months.length; c++) {
    const first = c === 1, month = addressOf(monthRow, c);
    if (!first) cells[month] = { type: 'formula', value: `=${addressOf(monthRow, c - 1)}+1` };
    const parent = (key, column = c) => addressOf(parentRows.get(key).row, column);
    for (const offer of offers) {
      const at = (key, column = c) => addressOf(segmentRows.get(`${key}:${offer.id}`).row, column), input = name => driver('offer', offer.id, name);
      const inputs = { priorCohort: () => first ? at('opening') : at('original', c - 1), unitAcquisition: () => input('cac'), price: () => input('price'), cost: () => input('cost'), convert: () => input('convert'), churn: () => input('churn') };
      write(segmentRows.get(`opening:${offer.id}`), c, first ? `=${input('opening')}` : `=${at('active', c - 1)}`);
      write(segmentRows.get(`leads:${offer.id}`), c, first ? `=${input('leads')}` : `=${at('leads', c - 1)}*(1+${input('growth')})`);
      for (const [key, rule] of Object.entries(SEGMENT_RULES)) write(segmentRows.get(`${key}:${offer.id}`), c, excelFormula(key, rule, name => inputs[name]?.() ?? at(name)));
    }
    const prior = (key, opening) => () => first ? opening : parent(key, c - 1);
    const inputs = { wages: () => company('wages'), receivable: () => company('receivable'), payable: () => company('payable'), priorAr: prior('ar', '0'), priorAp: prior('ap', '0'),
      priorCash: prior('cash', company('openingCash')), priorEquity: prior('equity', company('openingCash')), priorEquipment: prior('equipment', '0') };
    const resolve = name => inputs[name]?.() ?? parent(name), divisor = spending.replace(/[a-z]\w*/gi, resolve);
    const direct = {
      staff: `=${company('staff')}+IF(${month}>=${company('hiring')},${company('hires')},0)`, tools: `=${company('tools')}`, overhead: `=${company('overhead')}`, capex: `=${company('capex')}`,
      funding: `=IF(${month}=${company('funding')},${company('finance')},0)`, check: `=ROUND(${parent('assets')}-${parent('liabilitiesEquity')},6)`, runway: `=IF(${divisor}>0,MAX(0,${parent('cash')})/${divisor},"")`,
    };
    for (const key of keys) {
      const offerRows = offers.map(offer => segmentRows.get(`${key}:${offer.id}`)?.row).filter(Number.isInteger);
      if (direct[key]) write(parentRows.get(key), c, direct[key]);
      else if (Object.hasOwn(COMPANY_RULES, key)) write(parentRows.get(key), c, excelFormula(key, COMPANY_RULES[key], resolve));
      else if (offerRows.length) write(parentRows.get(key), c, `=SUM(${addressOf(offerRows[0], c)}:${addressOf(offerRows.at(-1), c)})`);
    }
    rowKeys.forEach((key, r) => { if (key) styles[addressOf(r, c)] = { numfmt: metricFormat(METRICS[key].unit, plan.currency) }; });
  }
  return { sheet: { sheetId: 'volume_revenue', name: 'Volume & Revenue', rows: rows.length, columns: 26, cells, styles }, parentRows: new Map([...parentRows].map(([key, entry]) => [key, entry.row])), addedRows: new Map(offers.map(offer => [offer.id, segmentRows.get(`added:${offer.id}`).row])), churn: id => driver('offer', id, 'churn') };
}

function statementsSheet(plan, months, volume) {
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
        cells[addressOf(row, c)] = { type: 'formula', value: `=ROUND(${assets}-${le},6)` };
      } else if (sourceRow !== undefined) {
        cells[addressOf(row, c)] = { type: 'formula', value: `='Volume & Revenue'!${addressOf(sourceRow, c)}` };
      }
      styles[addressOf(row, c)] = { numfmt: metricFormat(METRICS[key].unit, plan.currency) };
    }
  }
  return { sheet: { sheetId: 'financial_statements', name: 'Financial Statements', rows: rows.length, columns: 26, cells, styles }, rowByKey };
}

function cohortSheet(plan, months, volume) {
  const periods = months.map(month => month.period), rows = [['Entry month', ...periods]];
  for (let cohort = 0; cohort < months.length; cohort++) rows.push([periods[cohort], ...months.map((_, period) => cohortCount(months, cohort, period))]);
  const sheet = sheetRows('Cohort Retention', rows);
  // One row and one column in from the corner, so the column less the row is the number of months since joining.
  for (let cohort = 0; cohort < months.length; cohort++) for (let period = cohort; period < months.length; period++) {
    sheet.cells[addressOf(cohort + 1, period + 1)] = { type: 'formula', value: '=' + [...volume.addedRows].map(([id, row]) => `'Volume & Revenue'!${addressOf(row, cohort + 1)}*(1-${volume.churn(id)})^(COLUMN()-ROW())`).join('+') };
  }
  return sheet;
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
  const months = projectPlan(plan), assumptions = assumptionsSheet(plan), volume = buildVolumeSheet(plan, months, assumptions), statements = statementsSheet(plan, months, volume);
  const workbook = createOfficeWorkbook({
    contract: OFFICE_CONTRACT, workbookId: `planning_${plan.id}`, name: plan.name,
    sheets: [volume.sheet, assumptions.sheet, statements.sheet, cohortSheet(plan, months, volume), ledgerSheet(plan), actualsSheet(plan, months)],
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

const LAYOUTS = Object.freeze({
  Assumptions: ['Scope', 'Offer ID', 'Driver', 'Value', 'Unit'], Actuals: ['Period', 'Metric', 'Value'],
  Ledger: ['Date', 'Period', 'Account', 'Metric', 'Description', 'Amount', 'Offer ID'],
});
/** The sheets this plan can read. A file with none of them is refused, because importing it would change nothing. */
function planningSheets(workbook) {
  const found = {};
  for (const [name, header] of Object.entries(LAYOUTS)) {
    const sheet = workbook.sheetOrder.map(id => workbook.sheets[id]).find(item => item.name === name);
    if (!sheet) continue;
    if (header.some((label, column) => sheet.cells[addressOf(0, column)]?.value !== label)) {
      throw Error(`The ${name} sheet is empty or laid out differently from this plan's download. Nothing was imported.`);
    }
    found[name] = sheet;
  }
  if (!Object.keys(found).length) throw Error('This file has no Assumptions, Actuals or Ledger sheet from this plan. Nothing was imported. Download the Excel file here, edit that copy and import it.');
  return found;
}

/** A percentage in the plan's own scale, whichever scale the file uses. */
function percentInput(raw, unit, style, row) {
  if (unit === EXCEL_PERCENT) return toPlanPercent(raw);
  if (unit !== PLAN_PERCENT) throw Error(`Keep the Unit column on assumption row ${row}. It says how the percentage is written. Nothing was imported.`);
  if (style?.numfmt === 'percent') throw Error('This Excel file was downloaded before percentages were corrected, so 25% could be read as 0.25%. Download it again and repeat your edits. Nothing was imported.');
  return raw;
}

function importAssumptions(plan, sheet, evaluated) {
  if (!sheet) return;
  const rows = tableRows(sheet, evaluated);
  for (const [index, row] of rows.entries()) {
    const [scope, id, driver, raw, unit] = row;
    if (!driver) continue;
    if (raw === null || raw === '') throw Error(`The ${driver} value on assumption row ${index + 2} is blank. Nothing was imported.`);
    if (scope === 'plan' && driver === 'currency') {
      if (raw !== plan.currency) throw Error(`This file is in ${raw} and this plan uses ${plan.currency}. Nothing was imported, because amounts are never converted.`);
      continue;
    }
    const spec = scope === 'company' ? COMPANY_INPUTS[driver] : scope === 'offer' ? OFFER_INPUTS[driver] : null;
    if (!spec) throw Error(`Unsupported assumption driver on row ${index + 2}: ${driver}`);
    const number = typeof raw === 'number' ? raw : Number(raw), percent = spec.unit === '%';
    const value = percent ? percentInput(number, unit, sheet.styles?.[addressOf(index + 1, 3)], index + 2) : number;
    const min = spec.unit === 'period' ? 1 : 0;
    if (!Number.isFinite(value) || value < min || value > spec.max || (['period', 'count'].includes(spec.unit) && !Number.isInteger(value))) {
      throw Error(`Invalid ${driver} assumption on row ${index + 2}${percent ? `. Write a percentage up to ${spec.max}%, such as 25% or 0.25` : ''}`);
    }
    const owner = scope === 'company' ? plan.company : plan.segments.find(segment => segment.id === id);
    if (!owner) throw Error(`Unknown offer id on assumption row ${index + 2}: ${id}`);
    // An unedited percentage keeps the plan's exact figure.
    if (!percent || unit !== EXCEL_PERCENT || number !== toExcelPercent(owner[driver])) owner[driver] = value;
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
    const amount = typeof rawAmount === 'number' ? rawAmount : rawAmount === null || rawAmount === '' ? NaN : Number(rawAmount);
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
  const sheets = planningSheets(workbook), next = structuredClone(plan), evaluated = evaluateOfficeWorkbook(workbook);
  importAssumptions(next, sheets.Assumptions, evaluated);
  importActuals(next, sheets.Actuals, evaluated);
  importLedger(next, sheets.Ledger, evaluated);
  projectPlan(next);
  return next;
}

/** Excel and most other apps compress their files, so the archive is unpacked first. */
export async function importPlanningWorkbook(bytes, plan) {
  return applyPlanningWorkbook(plan, importWorkbookXlsx(await openArchive(bytes), { name: plan.name }));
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
