import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPANY_INPUTS, METRICS, OFFER_INPUTS } from '../../public/local-first/planning-catalog.js';
import { evaluateOfficeWorkbook } from '../../public/local-first/formula-engine.mjs';
import { exportWorkbookXlsx, readStoreZipEntries } from '../../public/local-first/exchange.mjs';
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
    assert.deepEqual(numbers, ['B' + rowOf(workbook, 'Month number')], 'only the first month number is typed in');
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
