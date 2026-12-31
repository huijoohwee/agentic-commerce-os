import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPANY_INPUTS, METRICS, OFFER_INPUTS } from '../../public/local-first/planning-catalog.js';
import { evaluateOfficeWorkbook } from '../../public/local-first/formula-engine.mjs';
import { exportWorkbookXlsx, importWorkbookXlsx, readStoreZipEntries } from '../../public/local-first/exchange.mjs';
import { projectPlan } from '../../public/local-first/planning-model.js';
import { createPlan, newSegment } from '../../public/local-first/planning-scenarios.js';
import { createOfficeWorkbook } from '../../public/local-first/workbook-model.mjs';
import { buildPlanningWorkbook, exportPlanningCsvSheet, exportPlanningWorkbook, importPlanningCsv, importPlanningWorkbook } from '../../public/local-first/planning-workbook.js';
import { savedByExcel } from './planning-browser.mjs';

const fresh = (offers = 2, currency = 'USD') => {
  const plan = createPlan([], new Date('2027-01-10T00:00:00Z'));
  while (plan.segments.length < offers) plan.segments.push(newSegment('Offer ' + plan.segments.length, plan.segments.length));
  plan.segments.length = offers;
  Object.assign(plan, { currency });
  Object.assign(plan.company, { finance: 1000, funding: 3, hires: 1, hiring: 4 });
  return plan;
};
const column = index => String.fromCharCode(66 + index);
const driverRow = (workbook, driver, scope) => Object.entries(workbook.sheets.assumptions.cells)
  .find(([address, cell]) => address.startsWith('C') && cell.value === driver && workbook.sheets.assumptions.cells['A' + address.slice(1)].value === scope)[0].slice(1);
const rowOf = (workbook, label) => Object.entries(workbook.sheets.volume_revenue.cells).find(([address, cell]) => /^A\d+$/u.test(address) && cell.value === label)[0].slice(1);
/** Recalculate the workbook as a spreadsheet would and compare every plan-level figure with the app. */
function compare(workbook, plan, note, labelOf = key => METRICS[key].label) {
  const values = evaluateOfficeWorkbook(workbook).sheets, months = projectPlan(plan);
  for (const [key, spec] of Object.entries(METRICS)) for (let i = 0; i < months.length; i++) {
    const got = values.volume_revenue[column(i) + rowOf(workbook, labelOf(key))]?.value ?? '', raw = months[i].data[key], want = raw === null ? '' : spec.unit === '%' ? raw / 100 : raw;
    assert.ok(want === '' ? got === '' : Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)), `${note}: ${key} month ${i + 1} is ${got}, the app has ${want}`);
  }
  for (const [address, cell] of Object.entries(values.financial_statements)) assert.equal(cell.error ?? null, null, `${note}: ${address}`);
}

test('every calculated figure is a formula and matches the app', () => {
  for (const offers of [1, 3, 8]) {
    const plan = fresh(offers), { workbook, months } = buildPlanningWorkbook(plan);
    compare(workbook, plan, offers + ' offers');
    const numbers = Object.entries(workbook.sheets.volume_revenue.cells).filter(([address, cell]) => !address.startsWith('A') && cell.type === 'number').map(([address]) => address);
    assert.deepEqual(numbers, [], 'no calculated cell is typed in');
    const cohorts = evaluateOfficeWorkbook(workbook).sheets.cohort_retention;
    const joined = months[2].segments.reduce((sum, offer, i) => sum + offer.data.added * (1 - plan.segments[i].churn / 100) ** 5, 0);
    assert.ok(Math.abs(cohorts.I4.value - joined) < 1e-9);
  }
});

test('changing any assumption in the workbook gives the same plan as changing it in the app', () => {
  const plan = fresh(), figures = subject => JSON.stringify(projectPlan(subject).map(month => month.data)), before = figures(plan);
  for (const [scope, fields] of [['company', COMPANY_INPUTS], ['offer', OFFER_INPUTS]]) for (const [driver, spec] of Object.entries(fields)) {
    if (driver === 'target') continue; // A goal shown beside the plan. No figure is calculated from it.
    const { workbook } = buildPlanningWorkbook(plan), changed = structuredClone(plan), owner = scope === 'company' ? changed.company : changed.segments[0];
    owner[driver] = Math.min(spec.max, ['count', 'period'].includes(spec.unit) ? owner[driver] + 2 : owner[driver] * 2 + 1);
    workbook.sheets.assumptions.cells['D' + driverRow(workbook, driver, scope)] = { type: 'number', value: spec.unit === '%' ? owner[driver] / 100 : owner[driver] };
    assert.notEqual(figures(changed), before, driver + ' matters');
    compare(workbook, changed, `${scope} ${driver}`);
  }
});

test('the balance check can fail', () => {
  const { workbook } = buildPlanningWorkbook(fresh()), check = () => { const sheets = evaluateOfficeWorkbook(workbook).sheets; return [sheets.volume_revenue['C' + rowOf(workbook, 'Balance difference')].value, sheets.financial_statements.C14.value]; };
  assert.deepEqual(check(), [0, 0]);
  workbook.sheets.volume_revenue.cells['C' + rowOf(workbook, 'Closing cash')] = { type: 'number', value: 99999 };
  assert.ok(check().every(value => Math.abs(value) > 1));
});

test("a row using the owner's own formula keeps its values and says so", () => {
  const plan = fresh();
  plan.overrides = { runRate: 'recurring * 6', cashFlow: 'PERIOD_INDEX * 250 - 600' };
  const { workbook } = buildPlanningWorkbook(plan), own = ' (custom formula, fixed values)';
  compare(workbook, plan, 'custom', key => METRICS[key].label + (key === 'cashFlow' ? own : key === 'runRate' ? (Object.values(workbook.sheets.volume_revenue.cells).some(cell => cell.value === METRICS.runRate.label + own) ? own : '') : ''));
  assert.ok(Object.values(workbook.sheets.volume_revenue.cells).some(cell => /Annualized billings \(custom formula, fixed values\)$/u.test(cell.value)));
});

test('percentages are written and read the way Excel holds them', async () => {
  const plan = fresh();
  plan.segments[0].churn = 100 / 3;
  const { workbook } = buildPlanningWorkbook(plan), sheet = workbook.sheets.assumptions, at = 'D' + driverRow(workbook, 'convert', 'offer');
  assert.deepEqual([sheet.cells[at].value, sheet.styles[at].numfmt], [plan.segments[0].convert / 100, 'percent']);
  assert.deepEqual(await importPlanningWorkbook(exportWorkbookXlsx(workbook), plan), plan, 'an unedited file changes nothing, to the last digit');
  sheet.cells[at].value = 0.3;
  assert.equal((await importPlanningWorkbook(exportWorkbookXlsx(workbook), plan)).segments[0].convert, 30);
  sheet.cells[at].value = 30;
  await assert.rejects(importPlanningWorkbook(exportWorkbookXlsx(workbook), plan), /Invalid convert assumption.*such as 25% or 0\.25/u);
  sheet.cells[at].value = 0.25;
  sheet.cells['E' + at.slice(1)].value = '%';
  await assert.rejects(importPlanningWorkbook(exportWorkbookXlsx(workbook), plan), /downloaded before percentages were corrected/u);
  delete sheet.cells['E' + at.slice(1)];
  await assert.rejects(importPlanningWorkbook(exportWorkbookXlsx(workbook), plan), /Keep the Unit column/u);
});

test('assumption CSV files work in the new scale and the earlier one', () => {
  const plan = fresh(), csv = exportPlanningCsvSheet(plan, 'Assumptions'), line = csv.split('\n').find(row => row.includes(',convert,'));
  assert.match(line, /,0\.25,% \(0\.25 = 25%\)$/u);
  assert.deepEqual(importPlanningCsv(csv, 'assumptions.csv', plan), plan);
  assert.equal(importPlanningCsv(csv.replace(line, line.replace('0.25,', '0.4,')), 'assumptions.csv', plan).segments[0].convert, 40);
  const earlier = ['Scope,Offer ID,Driver,Value,Unit', `offer,${plan.segments[0].id},convert,40,%`].join('\n');
  assert.equal(importPlanningCsv(earlier, 'assumptions.csv', plan).segments[0].convert, 40);
});

test('money names its currency, and another currency is refused', async () => {
  for (const [currency, code] of [['MYR', '[$MYR] #,##0.00'], ['GBP', '[$GBP] #,##0.00'], ['JPY', '[$JPY] #,##0'], ['USD', '[$USD] #,##0.00']]) {
    const styles = new TextDecoder().decode(readStoreZipEntries(exportPlanningWorkbook(fresh(1, currency))).get('xl/styles.xml'));
    assert.ok(styles.includes(`formatCode="${code}"`), currency);
    assert.doesNotMatch(styles, /formatCode="\$/u);
  }
  const plan = fresh(1, 'MYR');
  await assert.rejects(importPlanningWorkbook(exportPlanningWorkbook(plan), { ...plan, currency: 'SGD' }), /in MYR and this plan uses SGD.*never converted/u);
});

test('a file saved by Excel opens, with its edits and any sheet the owner added', async () => {
  const plan = fresh(), { workbook } = buildPlanningWorkbook(plan), price = driverRow(workbook, 'price', 'offer');
  const saved = savedByExcel(exportWorkbookXlsx(workbook), files => {
    const sheet = 'xl/worksheets/sheet2.xml';
    files[sheet] = files[sheet].replace(new RegExp(`(<c r="D${price}"[^>]*><v>)[^<]*`, 'u'), '$148');
  });
  assert.throws(() => readStoreZipEntries(saved), { code: 'UNSUPPORTED' }, 'the fixture is compressed');
  assert.equal((await importPlanningWorkbook(saved, plan)).segments[0].price, 48);

  const extra = createOfficeWorkbook({ name: 'x', sheets: [...workbook.sheetOrder.map(id => workbook.sheets[id]), { sheetId: 'notes', name: 'My notes', rows: 2, columns: 2, cells: { A1: { type: 'text', value: 'Ask Sam' }, B1: { type: 'formula', value: '=1/0' } }, styles: {} }] });
  assert.deepEqual(await importPlanningWorkbook(savedByExcel(exportWorkbookXlsx(extra)), plan), plan);
  await assert.rejects(importPlanningWorkbook(saved.slice(0, 400), plan));
});

test('a file that would change nothing is refused with a reason', async () => {
  const plan = fresh(), file = sheets => exportWorkbookXlsx(createOfficeWorkbook({ name: 'x', sheets: Object.entries(sheets).map(([name, cells], i) => ({ sheetId: 's' + i, name, rows: 4, columns: 5, cells, styles: {} })) }));
  const text = value => ({ type: 'text', value });
  for (const names of [['Summary', 'Detail', 'Risks'], ['Inputs', 'DCF', 'Checks']]) {
    await assert.rejects(importPlanningWorkbook(file(Object.fromEntries(names.map(name => [name, { A1: text('Revenue') }]))), plan), /no Assumptions, Actuals or Ledger sheet from this plan/u);
  }
  for (const cells of [{}, { A1: text('Assumption'), B1: text('Value') }]) await assert.rejects(importPlanningWorkbook(file({ Assumptions: cells }), plan), /Assumptions sheet is empty or laid out differently/u);
  const { workbook } = buildPlanningWorkbook(plan);
  delete workbook.sheets.assumptions.cells['D' + driverRow(workbook, 'price', 'offer')];
  await assert.rejects(importPlanningWorkbook(exportWorkbookXlsx(workbook), plan), /price value on assumption row \d+ is blank/u);
  plan.ledger = [{ id: 'a', date: '2027-01-20', period: '2027-01', account: '4000 Sales', metric: 'receipts', description: '', amount: 120, segmentId: null }];
  const ledger = exportPlanningCsvSheet(plan, 'Ledger');
  assert.equal(importPlanningCsv(ledger, 'ledger.csv', plan).ledger[0].amount, 120);
  assert.throws(() => importPlanningCsv(ledger.replace(',120,', ',,'), 'ledger.csv', plan), /Invalid ledger row 2/u);
});

const named = (workbook, name) => { const { sheetId, range } = workbook.namedRanges[name]; return evaluateOfficeWorkbook(workbook).sheets[sheetId][range]; };

test('key figures have fixed names and match the app', () => {
  const plan = fresh(3, 'MYR'), { workbook, months } = buildPlanningWorkbook(plan), year = months.slice(0, 12).map(month => month.data), sum = key => year.reduce((total, data) => total + data[key], 0);
  const expected = {
    HL_1_runway: months[0].data.runway, HL_2_lowest_cash: Math.min(...months.map(month => month.data.cash)), HL_3_closing_cash: year.at(-1).cash,
    HL_4_billings: sum('recurring'), HL_5_operating_result: sum('result'), HL_6_gross_margin: sum('margin') / sum('recurring'), HL_7_ltv_to_cac: year.at(-1).multiple, CHECK_all_pass: true,
  };
  assert.deepEqual(Object.keys(workbook.namedRanges), Object.keys(expected));
  for (const [name, value] of Object.entries(expected)) {
    const got = named(workbook, name).value;
    assert.ok(typeof value === 'boolean' ? got === value : Math.abs(got - value) <= 1e-9 * Math.max(1, Math.abs(value)), `${name} is ${got}, the app has ${value}`);
  }
  const file = new TextDecoder().decode(readStoreZipEntries(exportPlanningWorkbook(plan)).get('xl/workbook.xml'));
  assert.match(file, /<definedName name="HL_1_runway">&apos;Key figures&apos;!\$C\$2<\/definedName>/u);
  assert.match(file, /<definedName name="CHECK_all_pass">Checks!\$B\$\d+<\/definedName>/u);
});

test('typed inputs are blue, links are green and calculations are neither', () => {
  const plan = fresh();
  plan.ledger = [{ id: 'a', date: '2027-01-20', period: '2027-01', account: '4000 Sales', metric: 'receipts', description: '', amount: 120, segmentId: null }];
  const file = importWorkbookXlsx(exportPlanningWorkbook(plan)), sheet = name => Object.values(file.sheets).find(item => item.name === name);
  const { cells, styles } = sheet('Assumptions');
  for (const [address, cell] of Object.entries(cells)) if (cell.type === 'number') assert.equal(styles[address]?.color, '0000FF', address);
  assert.equal(sheet('Ledger').styles.F2.color, '0000FF');
  for (const name of ['Volume & Revenue', 'Financial Statements', 'Key figures', 'Checks']) for (const [address, cell] of Object.entries(sheet(name).cells)) {
    if (cell.type === 'formula') assert.equal(sheet(name).styles[address]?.color, /^=(?:'[^']+'|Assumptions)!\$?[A-Z]+\$?\d+$/u.test(cell.value) ? '008000' : undefined, `${name} ${address} ${cell.value}`);
  }
  for (const name of ['Key figures', 'Checks']) assert.ok(Object.values(sheet(name).cells).some(cell => /^Blue figures are inputs/u.test(cell.value)), name);
});

test('typing over any figure that others use makes a check fail', () => {
  const plan = fresh(), { workbook } = buildPlanningWorkbook(plan), sheet = workbook.sheets.volume_revenue, values = evaluateOfficeWorkbook(workbook).sheets.volume_revenue, unnoticed = [];
  for (let row = 2; row <= sheet.rows; row++) {
    const address = 'F' + row, formula = sheet.cells[address], figure = values[address].value;
    sheet.cells[address] = { type: 'number', value: (typeof figure === 'number' ? figure : 0) + 1000 };
    if (named(workbook, 'CHECK_all_pass').value) unnoticed.push(sheet.cells['A' + row].value.replace(/^.* · /u, '').trim());
    sheet.cells[address] = formula;
  }
  // These are shown for reading. No other figure is built from them, and the Checks sheet says so.
  assert.deepEqual([...new Set(unnoticed)].sort(), ['Acquisition cost per new subscriber', 'Annualized billings', 'Balance difference', 'Cancellation rate', 'Cash coverage at current spending', 'Estimated subscriber lifetime value',
    'Gross margin', 'Inquiry conversion', 'Lifetime value / acquisition cost', 'Month number', 'Retained opening cohort', 'Revenue per subscriber']);
  assert.equal(named(workbook, 'CHECK_all_pass').value, true);
  for (const [name, column] of [['Cash coverage at current spending', 'B'], ['Lifetime value / acquisition cost', 'M']]) {
    const address = column + rowOf(workbook, name), formula = sheet.cells[address];
    sheet.cells[address] = { type: 'number', value: 5 };
    assert.equal(named(workbook, 'CHECK_all_pass').value, false, name + ' is quoted, so it is checked where it is quoted');
    sheet.cells[address] = formula;
  }
});

test('checks hold for every plan the app allows, and a percentage typed as 25 is caught', () => {
  for (const change of [{}, { hiring: 1 }, { hiring: 24, hires: 3 }, { funding: 24 }, { openingCash: 0, overhead: 90000 }, { staff: 0, tools: 0, overhead: 0, capex: 0 }]) {
    const plan = fresh(2);
    Object.assign(plan.company, change);
    assert.equal(named(buildPlanningWorkbook(plan).workbook, 'CHECK_all_pass').value, true, JSON.stringify(change));
  }
  const quiet = fresh(1);
  Object.assign(quiet.segments[0], { churn: 0, leads: 0, opening: 0 });
  assert.equal(named(buildPlanningWorkbook(quiet).workbook, 'CHECK_all_pass').value, true);
  assert.equal(named(buildPlanningWorkbook(fresh(8)).workbook, 'CHECK_all_pass').value, true);
  const custom = fresh();
  custom.overrides = { recurring: 'active * 30', runRate: 'recurring * 6' };
  assert.equal(named(buildPlanningWorkbook(custom).workbook, 'CHECK_all_pass').value, true, "the owner's own formula is not an error");

  const { workbook } = buildPlanningWorkbook(fresh());
  workbook.sheets.assumptions.cells['D' + driverRow(workbook, 'convert', 'offer')] = { type: 'number', value: 25 };
  assert.equal(named(workbook, 'CHECK_all_pass').value, false);
  const poor = fresh();
  poor.company.overhead = 90000;
  const { workbook: short } = buildPlanningWorkbook(poor), warning = Object.entries(short.sheets.checks.cells).find(([, cell]) => cell.value === 'Cash stays at or above zero')[0].slice(1);
  assert.equal(evaluateOfficeWorkbook(short).sheets.checks['B' + warning].value, false, 'running out of cash is a warning about the plan');
});
