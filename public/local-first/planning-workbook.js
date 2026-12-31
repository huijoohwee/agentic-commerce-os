import { CURRENCIES, addressOf } from './schema.mjs';
import { createOfficeWorkbook } from './workbook-model.mjs';
import { OFFICE_CONTRACT, evaluateOfficeWorkbook } from './formula-engine.mjs';
import { exportSheetCsv, exportWorkbookXlsx, importSheetCsv, importWorkbookXlsx, openArchive } from './exchange.mjs';
import { COMPANY_INPUTS, METRICS, OFFER_INPUTS } from './planning-catalog.js';
import { COMPANY_RULES, RATIOS, SEGMENT_RULES, SUM_KEYS, actualAt, cohortCount, monthAt, projectPlan } from './planning-model.js';
import { createWorkbookFacade } from './facade.mjs';

const SHEETS = Object.freeze(['Volume & Revenue', 'Assumptions', 'Financial Statements', 'Cohort Retention', 'Ledger', 'Actuals', 'Key figures', 'Checks']);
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
// The usual colours for a financial model: blue for a figure someone types, green for a figure read from another sheet.
const INPUT = '0000FF', LINK = '008000';
const INPUT_NOTE = 'Blue figures are inputs. Edit those on the Assumptions, Actuals and Ledger sheets. Everything else is calculated.';
const dateStart = period => Date.parse(`${period}-01T00:00:00Z`);
const monthEnd = period => dateStart(monthAt(period, 1));

const headerStyle = columns => Object.fromEntries(Array.from({ length: columns }, (_, c) => [addressOf(0, c), { bold: true }]));
/** An amount column that people fill in. */
const columnStyle = (rows, column, currency) => Object.fromEntries(rows.slice(1).map((_, r) => [addressOf(r + 1, column), { numfmt: moneyFormat(currency), color: INPUT }]));

export function sheetRows(name, matrix, { columns = 26, styles = {} } = {}) {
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
    styles[addressOf(row, 3)] = { numfmt: metricFormat(spec.unit, plan.currency), color: INPUT };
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
    cells[month] = { type: 'formula', value: '=COLUMN()-1' };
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
    rowKeys.forEach((key, r) => {
      const at = addressOf(r, c), linked = /^=Assumptions![$A-Z0-9]+$/.test(cells[at]?.value);
      if (key) styles[at] = { numfmt: metricFormat(METRICS[key].unit, plan.currency), ...(linked ? { color: LINK } : {}) };
    });
  }
  const rowsOf = map => new Map([...map].map(([key, entry]) => [key, entry.row])), custom = new Set([...parentRows, ...segmentRows].filter(([, entry]) => entry.typed).map(([key]) => key));
  return {
    sheet: { sheetId: 'volume_revenue', name: 'Volume & Revenue', rows: rows.length, columns: 26, cells, styles },
    parentRows: rowsOf(parentRows), segmentRows: rowsOf(segmentRows), custom, spending, churn: id => driver('offer', id, 'churn'),
  };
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
      styles[addressOf(row, c)] = { numfmt: metricFormat(METRICS[key].unit, plan.currency), ...(key === 'check' ? {} : { color: LINK }) };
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
    sheet.cells[addressOf(cohort + 1, period + 1)] = { type: 'formula', value: '=' + plan.segments.map(({ id }) => `'Volume & Revenue'!${addressOf(volume.segmentRows.get('added:' + id), cohort + 1)}*(1-${volume.churn(id)})^(COLUMN()-ROW())`).join('+') };
  }
  return sheet;
}

function ledgerSheet(plan) {
  const rows = [['Date', 'Period', 'Account', 'Metric', 'Description', 'Amount', 'Offer ID', 'Entry ID', 'Currency']];
  for (const entry of plan.ledger ?? []) rows.push([entry.date, entry.period, entry.account, entry.metric, entry.description, entry.amount, entry.segmentId ?? '', entry.id, plan.currency]);
  return sheetRows('Ledger', rows, { columns: 9, styles: columnStyle(rows, 5, plan.currency) });
}

function actualsSheet(plan, months) {
  const rows = [['Period', 'Metric', 'Value']];
  for (const month of months) rows.push([month.period, 'receipts', actualAt(plan.settlements, month.period)]);
  return sheetRows('Actuals', rows, { columns: 3, styles: columnStyle(rows, 2, plan.currency) });
}

/** The figures a deck or a memo quotes. Each has a name, so a quote can point to HL_1_runway and not to a cell address. */
function keyFiguresSheet(plan, months, volume) {
  const last = months.length, year = Math.min(12, last), money = moneyFormat(plan.currency);
  const row = (key, to) => `'Volume & Revenue'!${addressOf(volume.parentRows.get(key), 1)}:${addressOf(volume.parentRows.get(key), to)}`;
  const at = (key, month) => `'Volume & Revenue'!${addressOf(volume.parentRows.get(key), month)}`;
  const span = (from, to) => `${months[from - 1].period} to ${months[to - 1].period}`, runway = months[0].formulas.runway.expression;
  const figures = [
    ['HL_1_runway', 'Runway', `=${at('runway', 1)}`, 'months', months[0].period, runway + '. Blank when spending is covered.', 'decimal2'],
    ['HL_2_lowest_cash', 'Lowest closing cash', `=MIN(${row('cash', last)})`, plan.currency, span(1, last), 'The smallest month-end cash balance.', money],
    ['HL_3_closing_cash', 'Closing cash', `=${at('cash', year)}`, plan.currency, months[year - 1].period, 'Cash at the end of the month.', money],
    ['HL_4_billings', 'Billings', `=SUM(${row('recurring', year)})`, plan.currency, span(1, year), 'Billed to subscribers. Not the same as cash collected.', money],
    ['HL_5_operating_result', 'Operating result', `=SUM(${row('result', year)})`, plan.currency, span(1, year), 'Gross profit less operating expenses.', money],
    ['HL_6_gross_margin', 'Gross margin', `=IFERROR(SUM(${row('margin', year)})/SUM(${row('recurring', year)}),"")`, '%', span(1, year), 'Gross profit divided by billings.', 'percent'],
    ['HL_7_ltv_to_cac', 'Lifetime value / acquisition cost', `=${at('multiple', year)}`, 'ratio', months[year - 1].period, 'Lifetime value of a subscriber divided by the cost of gaining one. Blank when no one cancels or joins.', 'decimal2'],
  ];
  const rows = [['Name', 'Figure', 'Value', 'Unit', 'Period', 'How it is worked out']], cells = {}, styles = {}, names = {};
  for (const [name, label, formula, unit, period, method, numfmt] of figures) {
    const value = addressOf(rows.length, 2);
    rows.push([name, label, null, unit, period, method]);
    cells[value] = { type: 'formula', value: formula };
    styles[value] = { numfmt, ...(/^='[^']+'![A-Z]+\d+$/.test(formula) ? { color: LINK } : {}) };
    names[name] = { sheetId: 'key_figures', range: value };
  }
  rows.push([], [`Forecast from ${plan.name}, in ${plan.currency}.`], [INPUT_NOTE]);
  const sheet = sheetRows('Key figures', rows, { columns: 6, styles: { ...headerStyle(6), ...styles } });
  return { sheet: { ...sheet, cells: { ...sheet.cells, ...cells } }, names };
}

/** Each check reaches the same figure by a second route, so typing over a figure that others use makes one of them FALSE. */
function checksSheet(plan, months, volume, statements, assumptions) {
  const last = months.length, input = (scope, id, name) => `Assumptions!$D$${assumptions.driverRows.get(`${scope}:${id}:${name}`) + 1}`, company = name => input('company', '', name);
  const range = (from, to = from) => `'Volume & Revenue'!${addressOf(from, 1)}:${addressOf(to, last)}`, total = key => `SUM(${range(volume.parentRows.get(key))})`, end = key => `'Volume & Revenue'!${addressOf(volume.parentRows.get(key), last)}`;
  const year = Math.min(12, last), cellAt = (key, month) => `'Volume & Revenue'!${addressOf(volume.parentRows.get(key), month)}`;
  // A row that uses the owner's own formula has no second route, so it is left out.
  const apart = terms => '=ROUND(' + (terms.filter(([key]) => !volume.custom.has(key)).map(([, left, right]) => `ABS(${left}-${right})`).join('+') || '0') + ',2)';
  const balance = `'Financial Statements'!${addressOf(statements.rowByKey.get('check'), 1)}:${addressOf(statements.rowByKey.get('check'), last)}`, count = `COLUMNS(${range(1)})`;
  const percents = [...assumptions.driverRows.keys()].filter(key => PERCENT_KEYS.has(key.split(':').at(-1))).map(key => input(...key.split(':')));
  const offerCheck = offer => {
    const row = key => volume.segmentRows.get(`${key}:${offer.id}`), sum = key => `SUM(${range(row(key))})`, rate = name => input('offer', offer.id, name), at = (key, month) => `'Volume & Revenue'!${addressOf(row(key), month)}`;
    return [`${offer.name} matches its assumptions`, apart([
      ['recurring', sum('recurring'), `${sum('active')}*${rate('price')}`], ['service', sum('service'), `${sum('active')}*${rate('cost')}`], ['acquisition', sum('acquisition'), `${sum('added')}*${rate('cac')}`],
      ['added', sum('added'), `${sum('leads')}*${rate('convert')}`], ['lost', sum('lost'), `${sum('opening')}*${rate('churn')}`],
      ['leads', at('leads', last), `${rate('leads')}*(1+${rate('growth')})^(${count}-1)`], ['active', at('active', last), `(${rate('opening')}+${sum('added')}-${sum('lost')})`],
    ].map(([key, ...sides]) => [`${key}:${offer.id}`, ...sides])), 'Price, cost, conversion, cancellations and growth give these figures.'];
  };
  const checks = [
    ['Balance sheet balances in every month', `=ROUND(MAX(MAX(${balance}),-MIN(${balance})),2)`, 'Assets equal liabilities plus equity.'],
    ['Closing cash equals opening cash plus every movement', apart([['cash', end('cash'), `(${company('openingCash')}+${total('cashFlow')})`]]), 'Nothing was added to or left out of cash.'],
    ['Receivables and payables follow collections and payments', apart([['receipts', total('recurring'), `(${total('receipts')}+${end('ar')})`], ['paid', total('service'), `(${total('paid')}+${end('ap')})`],
      ['ar', total('ar'), `${total('recurring')}*${company('receivable')}`], ['ap', total('ap'), `${total('service')}*${company('payable')}`]]), 'Billings are collected or still owed, and costs are paid or still due.'],
    ['Equity equals opening cash plus funding and results', apart([['equity', end('equity'), `(${company('openingCash')}+${total('funding')}+${total('result')})`]]), 'Profit and funding reach the balance sheet once.'],
    ['Costs and funding match their assumptions', apart([['tools', total('tools'), `${company('tools')}*${count}`], ['overhead', total('overhead'), `${company('overhead')}*${count}`], ['capex', total('capex'), `${company('capex')}*${count}`],
      ['staff', total('staff'), `(${company('staff')}*${count}+${company('hires')}*MAX(0,${count}-${company('hiring')}+1))`], ['payroll', total('payroll'), `${total('staff')}*${company('wages')}`],
      ['funding', total('funding'), `IF(${company('funding')}<=${count},${company('finance')},0)`], ['opex', total('opex'), `(${['payroll', 'tools', 'overhead', 'acquisition'].map(total).join('+')})`]]), 'Staff, tools, budget, equipment and funding give these figures.'],
    ['Totals equal the sum of the offers', apart(SUM_KEYS.map(key => [key, total(key), `SUM(${range(...[plan.segments[0], plan.segments.at(-1)].map(({ id }) => volume.segmentRows.get(`${key}:${id}`)))})`])), 'No offer is missing or counted twice.'],
    ...plan.segments.map(offerCheck),
    ['Quoted runway and lifetime value recompute', `=ROUND(IF(ISNUMBER(${cellAt('runway', 1)}),ABS(${cellAt('runway', 1)}*${volume.spending.replace(/[a-z]\w*/gi, name => cellAt(name, 1))}-MAX(0,${cellAt('cash', 1)})),0)`
      + (volume.custom.has('multiple') ? ',2)' : `+IF(ISNUMBER(${cellAt('multiple', year)}),ABS(${cellAt('multiple', year)}*${cellAt('cac', year)}*${cellAt('churnRate', year)}*${cellAt('active', year)}-${cellAt('margin', year)}),0),2)`), 'The two ratios on the Key figures sheet agree with the rows behind them.'],
    ['No percentage is above 100%', `=MAX(0,MAX(${percents.join(',')})-1)`, 'A larger value was probably typed as 25 and not 25%.'],
  ];
  const rows = [['Check', 'Passes', 'Difference', 'What it means']], cells = {}, styles = { ...headerStyle(4) };
  for (const [label, difference, meaning] of checks) {
    const r = rows.length;
    rows.push([label, null, null, meaning]);
    cells[addressOf(r, 2)] = { type: 'formula', value: difference };
    cells[addressOf(r, 1)] = { type: 'formula', value: `=${addressOf(r, 2)}=0` };
    styles[addressOf(r, 2)] = { numfmt: 'decimal2' };
  }
  const all = addressOf(rows.length, 1), first = addressOf(1, 1), final = addressOf(rows.length - 1, 1);
  rows.push(['All checks pass', null, null, 'Do not use the figures while this is FALSE.'], ['Other ratios, annualized billings and retained cohorts are not checked. No other figure uses them.'], [], ['Cash stays at or above zero', null, null, 'A warning about the plan itself, not an error in the file.'], [], [INPUT_NOTE]);
  cells[all] = { type: 'formula', value: `=AND(${first}:${final})` };
  cells[addressOf(rows.length - 3, 1)] = { type: 'formula', value: `=MIN(${range(volume.parentRows.get('cash'))})>=0` };
  for (const at of [addressOf(checks.length + 1, 0), all]) styles[at] = { bold: true };
  const sheet = sheetRows('Checks', rows, { columns: 4, styles });
  return { sheet: { ...sheet, cells: { ...sheet.cells, ...cells } }, names: { CHECK_all_pass: { sheetId: 'checks', range: all } } };
}

export function buildPlanningWorkbook(plan) {
  const months = projectPlan(plan), assumptions = assumptionsSheet(plan), volume = buildVolumeSheet(plan, months, assumptions), statements = statementsSheet(plan, months, volume);
  const figures = keyFiguresSheet(plan, months, volume), checks = checksSheet(plan, months, volume, statements, assumptions);
  const workbook = createOfficeWorkbook({
    contract: OFFICE_CONTRACT, workbookId: `planning_${plan.id}`, name: plan.name, namedRanges: { ...figures.names, ...checks.names },
    sheets: [volume.sheet, assumptions.sheet, statements.sheet, cohortSheet(plan, months, volume), ledgerSheet(plan), actualsSheet(plan, months), figures.sheet, checks.sheet],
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

const refuseDrops = list => { throw Error('Workbook exchange would lose ' + list.join(', ') + '. Keep the original file.'); };
const refuseSkipped = count => { throw Error(count + ' cells exceed the import limits. Keep the original file.'); };

export function verifiedWorkbookXlsx(workbook, { includeFormulas = true, verify } = {}) {
  const bytes = exportWorkbookXlsx(workbook, { includeFormulas, onDropped: refuseDrops });
  if (includeFormulas) {
    const copy = importWorkbookXlsx(bytes, { onDropped: refuseDrops, onSkipped: refuseSkipped });
    for (const [i, sheetId] of workbook.sheetOrder.entries()) {
      const source = workbook.sheets[sheetId], saved = copy.sheets[copy.sheetOrder[i]];
      if (saved?.name !== source.name) throw Error('Worksheet changed during export. Keep the original.');
      for (const [address, cell] of Object.entries(source.cells)) {
        const other = saved.cells[address];
        if ((cell.type === 'formula' || other?.type === 'formula') && (cell.type !== other?.type || cell.value !== other.value))
          throw Error('Formula changed at ' + source.name + '!' + address + '. Keep the original.');
      }
    }
    verify?.(copy);
  }
  return bytes;
}

export function exportPlanningWorkbook(plan, { includeFormulas = true } = {}) {
  return verifiedWorkbookXlsx(buildPlanningWorkbook(plan).workbook, { includeFormulas });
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
  const seen = new Set();
  for (const [index, [period, metric, raw]] of rows.entries()) {
    if (!period || !metric || raw === null || raw === '') continue;
    if (metric !== 'receipts' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period))) throw Error(`Invalid actuals row ${index + 2}`);
    if (seen.has(period)) throw Error('Duplicate actuals period.');
    seen.add(period);
    if (String(raw).toUpperCase() === 'CLEAR') delete byMonth[period];
    else {
      const value = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(value) || value < 0) throw Error(`Invalid receipts actual on row ${index + 2}`);
      if (actualAt(plan.settlements, period) === value) continue;
      byMonth[period] = value;
    }
    changed = true;
  }
  if (!changed) return;
  const periods = Object.keys(byMonth).filter(period => /^\d{4}-(0[1-9]|1[0-2])$/.test(period)).sort();
  if (!periods.length) { plan.settlements = null; plan.closeMonth = null; return; }
  plan.settlements = {
    start: dateStart(periods[0]), end: monthEnd(periods.at(-1)), byMonth,
    source: 'manual', covered: false, lineCount: periods.length,
    currency: plan.currency,
  };
  plan.closeMonth = periods.at(-1);
}

function importLedger(plan, sheet, evaluated) {
  if (!sheet) return;
  const rows = tableRows(sheet, evaluated), entries = [], ids = new Set();
  const linked = sheet.cells.H1?.value === 'Entry ID' && sheet.cells.I1?.value === 'Currency';
  if (!linked && (sheet.cells.H1 || sheet.cells.I1)) throw Error('Invalid ledger identity columns.');
  for (const [index, [date, period, account, metric, description, rawAmount, segmentId, entryId, currency]] of rows.entries()) {
    if (!date) continue;
    const amount = typeof rawAmount === 'number' ? rawAmount : rawAmount === null || rawAmount === '' ? NaN : Number(rawAmount);
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(date)) || !Number.isFinite(amount) || !Object.hasOwn(METRICS, metric)) {
      throw Error(`Invalid ledger row ${index + 2}`);
    }
    if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || (period && period !== date.slice(0, 7)))
      throw Error('Invalid ledger date or period.');
    if (linked && currency !== plan.currency) throw Error('Ledger currency differs from the plan.');
    const id = linked && entryId != null && entryId !== '' ? String(entryId) : 'unlinked:' + crypto.randomUUID();
    if (ids.has(id) || id.startsWith('settlement:') || !id.trim()) throw Error('Duplicate or reserved ledger ID.');
    ids.add(id);
    const entry = { id, date, period: date.slice(0, 7), account: String(account || 'General'), metric,
      description: String(description || ''), amount, segmentId: segmentId || null };
    const original = plan.ledger?.find(e => e.id === id);
    if (id.startsWith('journal:')) {
      if (!original || Object.keys(entry).some(key => entry[key] !== original[key]))
        throw Error('Journal evidence changed. Refresh the journal totals before importing.');
      entries.push(original);
    } else {
      if (['Journal sales', 'Journal expenses'].includes(entry.account)) throw Error('Unlinked journal row. Add journal totals from the original source.');
      entries.push(entry);
    }
  }
  if (entries.length > 250) throw Error('An imported ledger supports up to 250 rows');
  if (plan.ledger?.some(row => row.id.startsWith('journal:') && !ids.has(row.id)))
    throw Error('Journal evidence is missing. Refresh the journal totals before importing.');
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
  return applyPlanningWorkbook(plan, importWorkbookXlsx(await openArchive(bytes), { name: plan.name, onDropped: refuseDrops, onSkipped: refuseSkipped }));
}

export function importPlanningCsv(text, sheetName, plan) {
  const normalized = String(sheetName ?? '').toLowerCase().replace(/\.csv$/i, '').replaceAll(/[^a-z]+/g, ' ').trim();
  const tab = normalized.includes('assumption') ? 'Assumptions' : normalized.includes('actual') ? 'Actuals'
    : normalized.includes('ledger') ? 'Ledger' : null;
  if (!tab) throw Error('Name the CSV file assumptions.csv, actuals.csv or ledger.csv before import');
  const workbook = importSheetCsv(text, { onSkipped: refuseSkipped, name: plan.name, sheetId: tab.toLowerCase().replaceAll(' ', '_'), sheetName: tab });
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
