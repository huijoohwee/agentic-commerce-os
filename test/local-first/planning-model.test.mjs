import test from 'node:test';
import { summarizeSelectionRange } from '../../public/local-first/formula-engine.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPlan, newSegment } from '../../public/local-first/planning-scenarios.js';
import {
  projectPlan, periodValue, bucketPeriods, sensitivity, summarizePeriodSeries,
  previewFormulaOverride, effectiveCloseMonth, installedWorkbookFunctions,
  readSettlementPeriod, actualAt, cohortCount, computeSeriesFinance,
  groupDimensionSlices, parseLedgerImport, ledgerEntriesForCell,
  compareScenarioGroups, buildDriverDag, executePlanningCommand, monthAt, SUM_KEYS,
} from '../../public/local-first/planning-model.js';
import {
  buildPlanningWorkbook, exportPlanningCsvSheet, exportPlanningWorkbook, importPlanningCsv, importPlanningWorkbook,
} from '../../public/local-first/planning-workbook.js';
import { exportWorkbookXlsx, importWorkbookXlsx } from '../../public/local-first/exchange.mjs';
import {
  linkedPagesForMetric, DIMENSION_AXES, CHANNELS, REGIONS,
  DEFAULT_TABLE_SETTINGS, BLOCK_TYPES, createCanvasBlock, interpolateMetricTokens,
  PLANNING_TOOLS, formatValue, METRICS, OFFER_INPUTS, COMPANY_INPUTS,
} from '../../public/local-first/planning-catalog.js';
import { verifyPlanningPins } from '../../scripts/local-first-release/planning-pins.mjs';

test('shared projections match their pins', verifyPlanningPins);

const fixture = () => createPlan([], new Date('2026-12-01T00:00:00Z'));

test('segment aggregation, 2D Sheets SUM provenance and rolling balance checks', () => {
  const plan = fixture();
  Object.assign(plan.company, { hires: 2, hiring: 4, finance: 1300, funding: 3 });
  const baseline = projectPlan(plan);
  assert.equal(baseline.length, 24);
  assert.equal(baseline[1].period, '2027-01');
  for (const m of baseline) {
    assert.ok(Math.abs(m.data.check) < 1e-6);
    assert.equal(m.data.recurring, m.segments.reduce((sum, s) => sum + s.data.recurring, 0));
    assert.equal(m.segments[0].formulas.recurring.source, '=active * price');
    assert.match(m.formulas.recurring.source, /^=SUM\(B\d+:C\d+\)$/);
    assert.equal(m.formulas.recurring.references.length, 2);
  }
  assert.equal(baseline[2].data.funding, 1300);
  assert.equal(baseline[3].data.staff, 3);
  const variant = structuredClone(plan);
  variant.segments[0].price += 5;
  const changed = projectPlan(variant);
  assert.ok(Math.abs(changed[0].data.result - baseline[0].data.result - 5 * baseline[0].segments[0].data.active) < 1e-6);
  assert.notEqual(changed[23].data.cash, baseline[23].data.cash);
  const q = bucketPeriods(baseline, '2027-01', '2027-03', 'quarter')[0];
  assert.equal(q.label, '2027 Q1');
  assert.equal(periodValue(q, 'active'), baseline[3].data.active);
  assert.equal(periodValue(q, 'opening'), baseline[1].data.opening);
  const sums = k => q.months.reduce((n, m) => n + m.data[k], 0);
  assert.equal(periodValue(q, 'recurring'), sums('recurring'));
  assert.equal(periodValue(q, 'arpu'), sums('recurring') / sums('active'));
});

test('zero denominators stay unknown and sensitivity preserves the base scenario', () => {
  const p = fixture();
  p.segments.forEach(s => { s.opening = 0; s.leads = 0; });
  const ms = projectPlan(p);
  assert.equal(ms[0].data.lifetime, null);
  assert.equal(ms[0].data.cac, null);
  assert.equal(ms[0].data.multiple, null);
  const copy = JSON.stringify(p), rank = sensitivity(p, 5, 10);
  assert.equal(rank.length, 6);
  assert.equal(JSON.stringify(p), copy);
  assert.throws(() => sensitivity(p, 25, 10));
  p.company.hiring = 0;
  assert.throws(() => projectPlan(p));
});

test('saved offers retain their native monetary precision and revision', () => {
  const launch = {
    priceMinor: 920, deliveryCostMinor: 8, providerFeeMinor: 4, agentCostMinor: 2,
    acquisitionCostMinor: 3, fixedCostMinor: 0, merchantId: 'merchant', agentId: 'agent',
    audience: 'Members', outcome: 'Monthly service', currency: 'JPY',
  };
  const scenario = createPlan([{ id: 'x', title: 'Service', revision: 4, launch }]);
  assert.equal(scenario.segments[0].price, 920);
  assert.equal(scenario.segments[0].cost, 14);
  assert.equal(scenario.segments[0].source.revision, 4);
});

test('imported actuals, Last Close cutover, and cohort retention', () => {
  const start = Date.parse('2026-12-01T00:00:00Z'), end = Date.parse('2027-02-09T00:00:00Z');
  const line = {
    settlementId: 'entry', settledAmountMinor: 5000, markupMinor: 100,
    recordedAtMs: start, recordedAt: new Date(start).toISOString(), currency: 'USD',
  };
  const report = { ok: true, startInclusiveMs: start, endExclusiveMs: end, lineCount: 1, summedMarkupMinor: 100, lines: [line] };
  const data = readSettlementPeriod(report, 'USD', 2);
  assert.equal(actualAt(data, '2026-12'), 50);
  assert.equal(actualAt(data, '2027-01'), 0);
  assert.equal(actualAt(data, '2027-02'), null);
  assert.throws(() => readSettlementPeriod({ ...report, lines: [line, line], lineCount: 2 }, 'USD', 2));

  const p = fixture();
  p.settlements = { ...data, name: 'settlements.json' };
  assert.equal(effectiveCloseMonth(p), '2027-01');
  const ms = projectPlan(p);
  assert.equal(ms[0].isActual, true);
  assert.equal(ms[1].isLastClose, true);
  assert.equal(ms[2].isActual, false);
  assert.equal(ms[0].data.settledActual, 50);
  assert.equal(ms[0].ledgerCount, 1);
  assert.equal(cohortCount(ms, 0, 0), ms[0].data.added);
  assert.ok(cohortCount(ms, 0, 1) < ms[0].data.added);
});

test('formula overrides, period summaries, selection stats, linked views, and owner workbook export', () => {
  const p = fixture();
  const fns = installedWorkbookFunctions();
  for (const name of ['SUM', 'LAG', 'LEAD', 'YTD', 'ROLLING_SUM', 'ROLLING_AVG', 'NPV', 'IRR']) {
    assert.ok(fns.some(fn => fn.name === name), 'missing ' + name);
  }

  const badSelf = previewFormulaOverride('runRate', 'runRate + 1', p);
  assert.equal(badSelf.ok, false);
  const badUnknown = previewFormulaOverride('runRate', 'unknownDriver * 12', p);
  assert.equal(badUnknown.ok, false);

  const valid = previewFormulaOverride('runRate', 'recurring * 6', p);
  assert.equal(valid.ok, true);
  p.overrides = { runRate: 'recurring * 6' };
  const overridden = projectPlan(p);
  assert.ok(Math.abs(overridden[0].segments[0].data.runRate - overridden[0].segments[0].data.recurring * 6) < 1e-6);

  const groups = bucketPeriods(overridden, '2026-12', '2027-05', 'month');
  const summary = summarizePeriodSeries(groups, 'recurring');
  assert.ok(Math.abs(summary.total - groups.reduce((s, g) => s + periodValue(g, 'recurring'), 0)) < 1e-6);
  assert.ok(Math.abs(summary.average - summary.total / 6) < 1e-6);
  assert.ok(Number.isFinite(summary.changePct));

  const stats = summarizeSelectionRange([10, 20, 30, 40]);
  assert.deepEqual(stats, { count: 4, numericCount: 4, sum: 100, average: 25, min: 10, max: 40 });

  const linked = linkedPagesForMetric('recurring');
  assert.ok(linked.some(item => item.id === 'volume') && linked.some(item => item.id === 'statements'));

  const { workbook, sheets } = buildPlanningWorkbook(p);
  assert.deepEqual(sheets, ['Volume & Revenue', 'Assumptions', 'Financial Statements', 'Cohort Retention', 'Ledger', 'Actuals', 'Key figures', 'Checks']);
  const volumeSheet = Object.values(workbook.sheets).find(sheet => sheet.name === 'Volume & Revenue');
  assert.ok(Object.values(volumeSheet.cells).some(cell => cell.type === 'formula' && cell.value.includes('SUM(')));
  const formulas = importWorkbookXlsx(exportPlanningWorkbook(p), { name: p.name });
  const values = importWorkbookXlsx(exportPlanningWorkbook(p, { includeFormulas: false }), { name: p.name });
  assert.equal(formulas.sheetOrder.length, 8);
  assert.ok(Object.values(Object.values(formulas.sheets).find(sheet => sheet.name === 'Volume & Revenue').cells).some(cell => cell.type === 'formula'));
  assert.ok(Object.values(Object.values(values.sheets).find(sheet => sheet.name === 'Volume & Revenue').cells).every(cell => cell.type !== 'formula'));
});

test('planning workbook owner round-trip applies edited assumptions and actuals', async () => {
  const plan = fixture(), { workbook } = buildPlanningWorkbook(plan);
  const assumptions = workbook.sheets.assumptions;
  const priceRow = Object.entries(assumptions.cells).find(([address, cell]) => address.startsWith('C') && cell.value === 'price')[0].slice(1);
  const originalPrice = plan.segments[0].price;
  assumptions.cells[`D${priceRow}`].value = originalPrice + 5;
  workbook.sheets.actuals.cells.C2 = { type: 'number', value: 125 };
  const updated = await importPlanningWorkbook(exportWorkbookXlsx(workbook), plan);
  assert.equal(updated.segments[0].price, originalPrice + 5);
  assert.equal(updated.settlements.byMonth[plan.start], 125);
  const csvRows = exportPlanningCsvSheet(plan, 'Assumptions').trim().split(/\r?\n/);
  const priceRowIndex = csvRows.findIndex(row => row.split(',')[2] === 'price');
  const csvPriceRow = csvRows[priceRowIndex].split(',');
  csvPriceRow[3] = String(originalPrice + 8);
  csvRows[priceRowIndex] = csvPriceRow.join(',');
  assert.equal(importPlanningCsv(csvRows.join('\r\n'), 'assumptions.csv', plan).segments[0].price, originalPrice + 8);
});

test('2D time-series and financial overrides (LAG, LEAD, YTD, ROLLING_SUM, ROLLING_AVG, NPV, IRR) and computeSeriesFinance', () => {
  const base = fixture();
  const baseMonths = projectPlan(base);

  // LAG via <metric>_ROW and explicit A6:L6 range
  const lagPlan = structuredClone(base);
  assert.equal(previewFormulaOverride('runRate', 'LAG(recurring_ROW, PERIOD_INDEX, 1, 0) * 12', lagPlan).ok, true);
  assert.equal(previewFormulaOverride('runRate', 'LAG(A6:L6, PERIOD_INDEX, 1, 0) * 12', lagPlan).ok, true);
  lagPlan.overrides = { runRate: 'LAG(@recurring_SERIES, PERIOD_INDEX, 1, 0) * 12' };
  const lagMonths = projectPlan(lagPlan);
  assert.equal(lagMonths[0].data.runRate, 0);
  assert.ok(Math.abs(lagMonths[1].data.runRate - baseMonths[0].data.recurring * 12) < 1e-6);
  assert.ok(Math.abs(lagMonths[4].data.runRate - baseMonths[3].data.recurring * 12) < 1e-6);

  // LEAD, YTD, ROLLING_SUM, ROLLING_AVG
  const ytdPlan = structuredClone(base);
  ytdPlan.overrides = { runRate: 'YTD(recurring_ROW, PERIOD_INDEX)' };
  const ytdMonths = projectPlan(ytdPlan);
  const expectedYtd3 = baseMonths.slice(0, 3).reduce((acc, m) => acc + m.data.recurring, 0);
  assert.ok(Math.abs(ytdMonths[2].data.runRate - expectedYtd3) < 1e-6);

  const rollPlan = structuredClone(base);
  rollPlan.overrides = { runRate: 'ROLLING_AVG(recurring_ROW, PERIOD_INDEX, 3)' };
  const rollMonths = projectPlan(rollPlan);
  assert.ok(Math.abs(rollMonths[0].data.runRate - baseMonths[0].data.recurring) < 1e-6);
  assert.ok(Math.abs(rollMonths[2].data.runRate - expectedYtd3 / 3) < 1e-6);

  const rollSumPlan = structuredClone(base);
  rollSumPlan.overrides = { runRate: 'ROLLING_SUM(recurring_ROW, PERIOD_INDEX, 2) + LEAD(recurring_ROW, PERIOD_INDEX, 1, 0)' };
  const rollSumMonths = projectPlan(rollSumPlan);
  const expectedCombo = baseMonths[0].data.recurring + baseMonths[1].data.recurring + baseMonths[2].data.recurring;
  assert.ok(Math.abs(rollSumMonths[1].data.runRate - expectedCombo) < 1e-6);

  // NPV and IRR overrides + computeSeriesFinance
  const cfPlan = structuredClone(base);
  cfPlan.overrides = { cashFlow: 'PERIOD_INDEX * 250 - 600' };
  const cfMonths = projectPlan(cfPlan);
  const cfGroups = bucketPeriods(cfMonths, '2026-12', '2027-11', 'month');
  const fin = computeSeriesFinance(cfGroups, 'cashFlow', 0.01);
  const manualNpv = cfGroups.reduce((acc, g, t) => acc + periodValue(g, 'cashFlow') / (1.01 ** (t + 1)), 0);
  assert.ok(Math.abs(fin.npv - manualNpv) < 1e-6);
  assert.ok(fin.irr !== null && Number.isFinite(fin.irr));
  const irrResidual = cfGroups.reduce((acc, g, t) => acc + periodValue(g, 'cashFlow') / ((1 + fin.irr) ** (t + 1)), 0);
  assert.ok(Math.abs(irrResidual) < 1e-4);

  const npvPlan = structuredClone(base);
  npvPlan.overrides = { runRate: 'NPV(0.01, recurring_ROW)' };
  const npvMonths = projectPlan(npvPlan);
  const fullRecNpv = baseMonths.reduce((acc, m, t) => acc + m.data.recurring / (1.01 ** (t + 1)), 0);
  assert.ok(Math.abs(npvMonths[0].data.runRate - fullRecNpv) < 1e-5);
  for (const m of npvMonths) assert.ok(Math.abs(m.data.check) < 1e-6);

  const irrPlan = structuredClone(cfPlan);
  irrPlan.overrides = { cashFlow: 'PERIOD_INDEX * 250 - 600', result: 'IRR(cashFlow_ROW) * 100' };
  const irrMonths = projectPlan(irrPlan);
  assert.ok(irrMonths[0].data.result !== null && Number.isFinite(irrMonths[0].data.result));
});

test('multi-axis groupDimensionSlices across offer, channel, region, and offer_channel', () => {
  const p = fixture();
  p.segments.push({ ...newSegment('Enterprise tier', 2), opening: 4, price: 120, channel: 'Direct', region: 'International' });
  assert.deepEqual(CHANNELS, ['Direct', 'Partner']);
  assert.deepEqual(REGIONS, ['Domestic', 'International']);
  assert.equal(DIMENSION_AXES.length, 4);
  assert.equal(DEFAULT_TABLE_SETTINGS.dimensionAxis, 'offer');
  assert.equal(DEFAULT_TABLE_SETTINGS.viewMode, 'grid');
  assert.equal(DEFAULT_TABLE_SETTINGS.compareScenarioId, '');

  const months = projectPlan(p);
  const groups = bucketPeriods(months, '2026-12', '2027-05', 'quarter');

  const offerSlices = groupDimensionSlices(groups, 'recurring', 'offer');
  assert.equal(offerSlices.length, 3);
  assert.equal(offerSlices[0].axisLabel, 'OFFER');
  assert.equal(offerSlices[0].label, p.segments[0].name);

  const channelSlices = groupDimensionSlices(groups, 'recurring', 'channel');
  assert.equal(channelSlices.length, 2);
  assert.equal(channelSlices[0].axisLabel, 'CHANNEL');
  assert.deepEqual(channelSlices.map(s => s.label), ['Direct', 'Partner']);
  for (let c = 0; c < groups.length; c++) {
    const sliceSum = channelSlices.reduce((sum, s) => sum + s.values[c], 0);
    assert.ok(Math.abs(sliceSum - periodValue(groups[c], 'recurring')) < 1e-6);
  }

  const regionSlices = groupDimensionSlices(groups, 'recurring', 'region');
  assert.equal(regionSlices.length, 2);
  assert.equal(regionSlices[0].axisLabel, 'REGION');
  assert.deepEqual(regionSlices.map(s => s.label), ['Domestic', 'International']);

  const crossSlices = groupDimensionSlices(groups, 'arpu', 'offer_channel');
  assert.equal(crossSlices.length, 3);
  assert.equal(crossSlices[0].axisLabel, 'OFFER × CHANNEL');
  assert.equal(crossSlices[0].label, 'Service membership · Direct');
  assert.ok(crossSlices[0].values.every(v => typeof v === 'number' && v > 0));
});

test('parseLedgerImport (CSV + JSON) and ledgerEntriesForCell record relation reconciliation', () => {
  const csv = [
    'date,account,metric,description,amount',
    '2026-12-05,4000 Subscriptions,recurring,"Enterprise annual invoice, tier A",1250',
    '2026-12-18,6100 Hosting,,Cloud compute cluster,310.50',
    '2027-01-10,4100 Settlements,,Customer settlement batch,480',
  ].join('\n');
  const parsedCsv = parseLedgerImport(csv, 'USD');
  assert.equal(parsedCsv.length, 3);
  assert.equal(parsedCsv[0].metric, 'recurring');
  assert.equal(parsedCsv[0].description, 'Enterprise annual invoice, tier A');
  assert.equal(parsedCsv[1].metric, 'opex');
  assert.equal(parsedCsv[2].metric, 'receipts');

  const parsedJson = parseLedgerImport(JSON.stringify([
    { date: '2026-12-20', account: '5200 Payroll', metric: 'Payroll expense', description: 'Monthly payroll', amount: 550 },
  ]));
  assert.equal(parsedJson[0].metric, 'payroll');
  assert.throws(() => parseLedgerImport('2026-02-31,4000 Sales,recurring,Bad date,100'));

  const p = fixture();
  const baseMonths = projectPlan(p);
  const exactRecurring = baseMonths[0].data.recurring;
  p.ledger = parseLedgerImport(`2026-12-12,4000 Subscriptions,recurring,Cycle billing,${exactRecurring}`);
  const projected = projectPlan(p);
  assert.equal(projected[0].ledgerCount, 1);

  const decCell = ledgerEntriesForCell(p, 'recurring', '2026-12');
  assert.equal(decCell.entries.length, 1);
  assert.ok(Math.abs(decCell.total - exactRecurring) < 1e-6);
  assert.equal(decCell.reconciled, true);

  const q4Cell = ledgerEntriesForCell(p, 'recurring', '2026 Q4');
  assert.equal(q4Cell.entries.length, 1);
});

test('canvas blocks, interpolateMetricTokens, compareScenarioGroups, buildDriverDag, and executePlanningCommand', () => {
  assert.equal(BLOCK_TYPES.length, 4);
  assert.equal(PLANNING_TOOLS.length, 4);
  const block = createCanvasBlock('prose', 'recurring');
  assert.equal(block.kind, 'prose');
  assert.match(block.text, /@recurring/);

  const base = fixture();
  const upside = structuredClone(base);
  upside.id = crypto.randomUUID();
  upside.name = 'Upside plan';
  upside.segments[0].price += 10;

  const baseGroups = bucketPeriods(projectPlan(base), '2026-12', '2027-05', 'month');
  const upGroups = bucketPeriods(projectPlan(upside), '2026-12', '2027-05', 'month');

  const interp = interpolateMetricTokens(block.text + ' (@planning stays literal)', baseGroups, base.currency);
  assert.equal(interp.tokens.length, 3);
  assert.ok(interp.text.includes(formatValue(periodValue(baseGroups.at(-1), 'recurring'), METRICS.recurring.unit, base.currency)));
  assert.ok(interp.text.includes('@planning'));

  const cmp = compareScenarioGroups(upGroups, baseGroups, ['recurring', 'result']);
  assert.ok(cmp instanceof Map);
  const recDiff = cmp.get('recurring');
  assert.equal(recDiff.length, 6);
  assert.ok(recDiff.deltaTotal > 0);
  assert.ok(recDiff.deltaPctTotal > 0);
  assert.ok(recDiff[0].delta > 0);

  const dag = buildDriverDag('recurring');
  assert.equal(dag.metric, 'recurring');
  assert.ok(dag.upstream.some(n => n.id === 'price' && n.kind === 'assumption' && n.page === 'inputs'));
  assert.ok(dag.upstream.some(n => n.id === 'active' && n.kind === 'metric'));
  assert.ok(dag.downstream.some(n => n.id === 'margin'));
  assert.ok(dag.downstream.some(n => n.id === 'result'));

  const snapshotBefore = JSON.stringify([base, upside]);
  const plansMap = new Map([[base.id, base], [upside.id, upside]]);

  const r1 = executePlanningCommand('/planning.query.series @planning #workbook {"metric":"recurring","axis":"channel"}', { plans: plansMap, currentId: upside.id });
  assert.equal(r1.ok, true);
  assert.equal(r1.provenance, 'browser-local');
  assert.equal(r1.data.slices.length, 2);

  const r2 = executePlanningCommand({ name: 'planning.compare.scenarios', arguments: { baselineId: base.id, metrics: ['recurring', 'cash'] } }, { plans: [base, upside], currentId: upside.id });
  assert.equal(r2.ok, true);
  assert.ok(r2.data.comparisons.recurring.deltaTotal > 0);

  const r3 = executePlanningCommand('/planning.explain.actuals @planning #actuals {"metric":"receipts","period":"2026-12"}', { plans: plansMap, currentId: base.id });
  assert.equal(r3.ok, true);
  assert.ok(Array.isArray(r3.data.upstream));

  const r4 = executePlanningCommand('/planning.simulate.whatif @planning #whatif {"driver":"price","deltaPct":15}', { plans: plansMap, currentId: base.id });
  assert.equal(r4.ok, true);
  assert.ok(r4.data.cashDelta > 0);
  assert.equal(JSON.stringify([base, upside]), snapshotBefore);
});

test('source anti-hardcode and origin-neutrality gate', () => {
  const readRel = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const runtimeJs = [
    'planning-catalog.js', 'planning-grid.js', 'planning-model.js',
    'planning-scenarios.js', 'planning-sources.js', 'planning-workbook.js',
    'planning-history.js', 'planning-workspace.js',
  ].map(name => ['public/local-first/' + name, readRel('../../public/local-first/' + name)]);
  const formulaOwners = [
    'planning-model.js', 'planning-catalog.js', 'planning-sources.js',
    'planning-workbook.js', 'planning-grid.js',
  ].map(name => [name, readRel('../../public/local-first/' + name)]);
  const shadowedWorkbookEngine = /\b(?:EXTRA_WORKBOOK_FNS|solveIrr|splitCallArgs|compile2DOverride|selectionStats|CRC_TABLE|crc32|storeZip|buildWorkbookXlsx)\b/;
  for (const [name, source] of formulaOwners) assert.doesNotMatch(source, shadowedWorkbookEngine, name);
  const planningWorkbook = readRel('../../public/local-first/planning-workbook.js');
  assert.match(planningWorkbook, /from '\.\/formula-engine\.mjs'/);
  assert.match(planningWorkbook, /from '\.\/exchange\.mjs'/);
  assert.match(planningWorkbook, /from '\.\/workbook-model\.mjs'/);
  assert.match(planningWorkbook, /from '\.\/facade\.mjs'/);
  const styleCss = ['public/local-first/style.css', readRel('../../public/local-first/style.css')];
  const testMjs = ['planning-model.test.mjs', 'planning-browser.mjs']
    .map(name => ['test/local-first/' + name, readRel('./' + name)]);

  const externalSchemeRe = new RegExp('https?' + '://', 'i');
  const inlineStyleRe = /\bstyle\s*=|setAttribute\(\s*['"`]style['"`]/i;
  const hexColorRe = /#[0-9a-fA-F]{3,8}(?![0-9a-fA-Za-z_-])/;
  const quotedYearRe = /['"`]2026\b/;

  for (const [label, src] of [...runtimeJs, styleCss, ...testMjs]) {
    assert.doesNotMatch(src, externalSchemeRe, 'unexpected external URL in ' + label);
  }
  for (const [label, src] of runtimeJs) {
    assert.doesNotMatch(src, inlineStyleRe, 'unexpected inline style attribute in ' + label);
    assert.doesNotMatch(src, quotedYearRe, 'unexpected hardcoded 2026 literal in ' + label);
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(codeOnly, /\b2026\b/, 'unexpected hardcoded 2026 year in runtime code of ' + label);
  }
  for (const [label, src] of [...runtimeJs, styleCss, ...testMjs]) {
    assert.doesNotMatch(src, hexColorRe, 'unexpected hex color literal in ' + label);
  }
});

test('multi-seed dynamic calculation invariance across horizons, currencies, overrides, xlsx, and commands', () => {
  const seeds = [
    {
      startIso: '2028-04-01T00:00:00Z',
      currency: 'EUR',
      closeOffset: 1,
      discountRate: 0.0125,
      whatIf: { driver: 'price', deltaPct: 13.5 },
      company: { openingCash: 14250.75, overhead: 318.4, staff: 2, hires: 1, hiring: 8, wages: 485.5, tools: 73.25, capex: 34.8, receivable: 12.5, payable: 8.25, finance: 1850.5, funding: 4, target: 3.4 },
      offers: [{ name: 'Core retainer', channel: 'Direct', region: 'Domestic', opening: 13, leads: 19, convert: 23.75, growth: 2.35, churn: 3.15, price: 47.85, cost: 11.4, cac: 29.65 }],
    },
    {
      startIso: '2029-08-01T00:00:00Z',
      currency: 'JPY',
      closeOffset: 2,
      discountRate: 0.0085,
      whatIf: { driver: 'convert', deltaPct: 11.25 },
      company: { openingCash: 875000, overhead: 68400, staff: 2, hires: 1, hiring: 9, wages: 92500, tools: 14750, capex: 24500, receivable: 15.5, payable: 9.5, finance: 180000, funding: 4, target: 2.8 },
      offers: [
        { name: 'Standard plan', channel: 'Direct', region: 'Domestic', opening: 23, leads: 17, convert: 18.4, growth: 1.65, churn: 1.85, price: 3850, cost: 910, cac: 2150 },
        { name: 'Reseller bundle', channel: 'Partner', region: 'International', opening: 11, leads: 9, convert: 31.2, growth: 2.85, churn: 2.75, price: 6420, cost: 1530, cac: 3480 },
        { name: 'Priority desk', channel: 'Direct', region: 'International', opening: 4, leads: 5, convert: 42.5, growth: 0.95, churn: 1.45, price: 9175, cost: 2240, cac: 4890 },
      ],
    },
    {
      startIso: '2031-11-01T00:00:00Z',
      currency: 'SGD',
      closeOffset: 3,
      discountRate: 0.0175,
      whatIf: { driver: 'wages', deltaPct: -7.5 },
      company: { openingCash: 28410.6, overhead: 2612.35, staff: 4, hires: 3, hiring: 6, wages: 745.8, tools: 118.9, capex: 62.45, receivable: 18.75, payable: 11.25, finance: 12750.25, funding: 2, target: 4.1 },
      offers: [
        { name: 'Local starter', channel: 'Direct', region: 'Domestic', opening: 31, leads: 22, convert: 21.6, growth: 1.45, churn: 2.25, price: 33.45, cost: 8.15, cac: 24.5 },
        { name: 'Agency domestic', channel: 'Partner', region: 'Domestic', opening: 14, leads: 15, convert: 28.4, growth: 2.15, churn: 3.45, price: 78.9, cost: 19.4, cac: 48.75 },
        { name: 'Cross-border pro', channel: 'Direct', region: 'International', opening: 9, leads: 8, convert: 34.8, growth: 3.05, churn: 1.95, price: 124.65, cost: 31.25, cac: 82.3 },
        { name: 'Regional alliance', channel: 'Partner', region: 'International', opening: 6, leads: 5, convert: 46.2, growth: 1.85, churn: 1.35, price: 219.35, cost: 54.8, cac: 135.6 },
      ],
    },
  ];

  seeds.forEach((seed, seedIdx) => {
    const plan = createPlan([], new Date(seed.startIso));
    plan.name = `Synthetic scenario ${seedIdx + 1}`;
    plan.currency = seed.currency;
    Object.assign(plan.company, seed.company);
    plan.segments = seed.offers.map((o, idx) => ({ ...newSegment(o.name, idx), ...o }));
    plan.closeMonth = monthAt(plan.start, seed.closeOffset);

    const months = projectPlan(plan);
    const S = seed.offers.length, lastSegCol = String.fromCharCode(65 + S);
    assert.equal(months.length, 24);
    assert.equal(months[0].period, seed.startIso.slice(0, 7));
    assert.equal(effectiveCloseMonth(plan), months[seed.closeOffset].period);
    assert.ok(months.every(m => !m.period.startsWith('2026')));

    for (let t = 0; t < 24; t++) {
      const m = months[t], prev = months[t - 1];
      assert.equal(m.isActual, t <= seed.closeOffset);
      assert.equal(m.isLastClose, t === seed.closeOffset);
      assert.match(m.formulas.recurring.source, new RegExp(`^=SUM\\(B\\d+:${lastSegCol}\\d+\\)$`));
      m.segments.forEach((seg, j) => {
        const cfg = seed.offers[j], prevSeg = prev?.segments[j].data;
        const opening = t === 0 ? cfg.opening : prevSeg.active;
        const leads = t === 0 ? cfg.leads : prevSeg.leads * (1 + cfg.growth / 100);
        const added = leads * cfg.convert / 100, lost = opening * cfg.churn / 100;
        const active = opening + added - lost, recurring = active * cfg.price;
        const service = active * cfg.cost, acquisition = added * cfg.cac, margin = recurring - service;
        const original = (t === 0 ? cfg.opening : prevSeg.original) * (1 - cfg.churn / 100);
        for (const [val, exp] of [
          [seg.data.opening, opening], [seg.data.leads, leads], [seg.data.added, added], [seg.data.lost, lost],
          [seg.data.active, active], [seg.data.recurring, recurring], [seg.data.runRate, recurring * 12],
          [seg.data.service, service], [seg.data.acquisition, acquisition], [seg.data.margin, margin], [seg.data.original, original],
        ]) assert.ok(Math.abs(val - exp) < 1e-5);
      });
      for (const k of SUM_KEYS) {
        assert.ok(Math.abs(m.data[k] - m.segments.reduce((acc, s) => acc + s.data[k], 0)) < 1e-5);
      }
      const c = plan.company, staff = c.staff + (t + 1 >= c.hiring ? c.hires : 0);
      const payroll = staff * c.wages, opex = payroll + c.tools + c.overhead + m.data.acquisition;
      const result = m.data.margin - opex, ar = m.data.recurring * c.receivable / 100, ap = m.data.service * c.payable / 100;
      const receipts = m.data.recurring - ar + (prev?.data.ar ?? 0), paid = m.data.service - ap + (prev?.data.ap ?? 0);
      const burn = paid + opex - receipts, funding = t + 1 === c.funding ? c.finance : 0;
      const cashFlow = funding - c.capex - burn, cash = (prev?.data.cash ?? c.openingCash) + cashFlow;
      const equipment = (prev?.data.equipment ?? 0) + c.capex, equity = (prev?.data.equity ?? c.openingCash) + funding + result;
      for (const [val, exp] of [
        [m.data.staff, staff], [m.data.payroll, payroll], [m.data.opex, opex], [m.data.result, result],
        [m.data.receipts, receipts], [m.data.paid, paid], [m.data.burn, burn], [m.data.cashFlow, cashFlow],
        [m.data.cash, cash], [m.data.equipment, equipment], [m.data.equity, equity],
        [m.data.assets, cash + ar + equipment], [m.data.liabilitiesEquity, ap + equity], [m.data.check, 0],
      ]) assert.ok(Math.abs(val - exp) < 1e-5);
    }

    // Custom LAG, LEAD, YTD, ROLLING_SUM, ROLLING_AVG, NPV, and IRR overrides
    const lagOff = (seedIdx % 2) + 1, win = seedIdx + 2, fbLag = -13.5, fbLead = 9.25;
    const ovrPlan = structuredClone(plan);
    ovrPlan.overrides = {
      arpu: `LAG(opex_ROW, PERIOD_INDEX, ${lagOff}, ${fbLag}) + LEAD(opex_ROW, PERIOD_INDEX, 1, ${fbLead})`,
      churnRate: `YTD(opex_ROW, PERIOD_INDEX) - ROLLING_SUM(opex_ROW, PERIOD_INDEX, ${win}) + ROLLING_AVG(opex_ROW, PERIOD_INDEX, ${win})`,
    };
    const ovrMonths = projectPlan(ovrPlan);
    for (let t = 0; t < 24; t++) {
      const expLag = t >= lagOff ? months[t - lagOff].data.opex : fbLag;
      const expLead = t + 1 < 24 ? months[t + 1].data.opex : fbLead;
      assert.ok(Math.abs(ovrMonths[t].data.arpu - (expLag + expLead)) < 1e-5);
      const ytd = months.slice(0, t + 1).reduce((a, x) => a + x.data.opex, 0);
      const trail = months.slice(Math.max(0, t + 1 - win), t + 1).map(x => x.data.opex);
      const rSum = trail.reduce((a, v) => a + v, 0), rAvg = rSum / trail.length;
      assert.ok(Math.abs(ovrMonths[t].data.churnRate - (ytd - rSum + rAvg)) < 1e-5);
    }

    const finPlan = structuredClone(plan);
    finPlan.overrides = {
      arpu: `NPV(${seed.discountRate}, cashFlow_ROW)`,
      churnRate: 'IRR(cashFlow_ROW)',
    };
    const finMonths = projectPlan(finPlan);
    const fullGroups = bucketPeriods(months, months[0].period, months[23].period, 'month');
    const finCalc = computeSeriesFinance(fullGroups, 'cashFlow', seed.discountRate);
    const manualNpv = months.reduce((acc, m, t) => acc + m.data.cashFlow / ((1 + seed.discountRate) ** (t + 1)), 0);
    assert.ok(Math.abs(finMonths[0].data.arpu - manualNpv) < 1e-4);
    assert.ok(Math.abs(finCalc.npv - manualNpv) < 1e-4);
    assert.ok(finCalc.irr !== null && Math.abs(finMonths[0].data.churnRate - finCalc.irr) < 1e-6);
    const npvAtIrr = months.reduce((acc, m, t) => acc + m.data.cashFlow / ((1 + finCalc.irr) ** (t + 1)), 0);
    const cfScale = months.reduce((acc, m) => acc + Math.abs(m.data.cashFlow), 0);
    assert.ok(Math.abs(npvAtIrr) / cfScale < 1e-7);

    // Dynamic CSV + JSON ledger import and reconciliation
    const exactRec0 = months[0].data.recurring, partA = Number((exactRec0 * 0.4).toFixed(4)), partB = exactRec0 - partA;
    const csvRows = parseLedgerImport(`${months[0].period}-09,4000 Subscriptions,recurring,Cycle slice A,${partA}`, plan.currency);
    const jsonRows = parseLedgerImport(JSON.stringify([{ date: `${months[0].period}-19`, account: '4010 Billings', metric: 'recurring', description: 'Cycle slice B', amount: partB }]), plan.currency);
    plan.ledger = [...csvRows, ...jsonRows];
    const drill = ledgerEntriesForCell(plan, 'recurring', months[0].period);
    assert.equal(drill.entries.length, 2);
    assert.equal(drill.reconciled, true);
    assert.ok(Math.abs(drill.total - exactRec0) < 1e-5);

    // Dynamic .xlsx export and 4-axis dimension slices scaling with offer count S and period count P
    const P = 4 + seedIdx * 2, groups = bucketPeriods(months, months[0].period, months[P - 1].period, 'month');
    for (const [axisId] of DIMENSION_AXES) {
      const slices = groupDimensionSlices(groups, 'recurring', axisId);
      if (axisId === 'offer' || axisId === 'offer_channel') assert.equal(slices.length, S);
      groups.forEach((g, cIdx) => assert.ok(Math.abs(slices.reduce((a, s) => a + s.values[cIdx], 0) - periodValue(g, 'recurring')) < 1e-5));
    }
    const exported = importWorkbookXlsx(exportPlanningWorkbook(plan), { name: plan.name });
    assert.ok(Object.values(Object.values(exported.sheets).find(sheet => sheet.name === 'Volume & Revenue').cells).some(cell => cell.type === 'formula' && cell.value.includes('SUM(')));
    const valueOnly = importWorkbookXlsx(exportPlanningWorkbook(plan, { includeFormulas: false }), { name: plan.name });
    assert.ok(Object.values(Object.values(valueOnly.sheets).find(sheet => sheet.name === 'Volume & Revenue').cells).every(cell => cell.type !== 'formula'));

    // @metric token interpolation, scenario comparison, and all 4 WebMCP /planning.* commands
    const interp = interpolateMetricTokens('Billings @recurring | Cash @cash | Active @active | @literalToken', groups, plan.currency);
    assert.equal(interp.tokens.length, 3);
    assert.ok(interp.text.includes(formatValue(periodValue(groups.at(-1), 'recurring'), 'money', plan.currency)));
    assert.ok(interp.text.includes('@literalToken'));

    const deltaPrice = 7.35 * (seedIdx + 1), variant = structuredClone(plan);
    variant.id = crypto.randomUUID();
    variant.name = `${plan.name} upside`;
    for (const s of variant.segments) s.price += deltaPrice;
    const varMonths = projectPlan(variant), varGroups = bucketPeriods(varMonths, varMonths[0].period, varMonths[P - 1].period, 'month');
    const cmp = compareScenarioGroups(varGroups, groups, ['recurring', 'result', 'cash']);
    assert.ok(Math.abs(cmp.get('recurring')[0].delta - deltaPrice * periodValue(groups[0], 'active')) < 1e-5);
    assert.ok(Math.abs(cmp.get('result').deltaTotal - cmp.get('recurring').deltaTotal) < 1e-4);

    const ctx = { plans: new Map([[plan.id, plan], [variant.id, variant]]), currentId: variant.id };
    const qRes = executePlanningCommand('/planning.query.series @planning #workbook {"metric":"recurring","axis":"region","frequency":"quarter"}', ctx);
    assert.equal(qRes.ok, true);
    const q12 = bucketPeriods(varMonths, varMonths[0].period, varMonths[11].period, 'quarter');
    assert.ok(Math.abs(qRes.data.summary.total - summarizePeriodSeries(q12, 'recurring').total) < 1e-4);

    const cRes = executePlanningCommand(`/planning.compare.scenarios @planning #scenarios {"baselineId":"${plan.id}","metrics":["recurring","result"],"frequency":"month"}`, ctx);
    assert.equal(cRes.ok, true);
    const exp12Delta = varMonths.slice(0, 12).reduce((a, m, i) => a + deltaPrice * months[i].data.active, 0);
    assert.ok(Math.abs(cRes.data.comparisons.recurring.deltaTotal - exp12Delta) < 1e-4);

    const aRes = executePlanningCommand(`/planning.explain.actuals @planning #actuals {"metric":"recurring","period":"${months[0].period}"}`, { plans: ctx.plans, currentId: plan.id });
    assert.equal(aRes.ok, true);
    assert.equal(aRes.data.reconciled, true);
    assert.equal(aRes.data.entries.length, 2);

    const manualClone = structuredClone(plan), { driver, deltaPct } = seed.whatIf, factor = 1 + deltaPct / 100;
    if (Object.hasOwn(OFFER_INPUTS, driver)) {
      for (const s of manualClone.segments) s[driver] = Math.min(OFFER_INPUTS[driver].max, s[driver] * factor);
    } else {
      manualClone.company[driver] = Math.min(COMPANY_INPUTS[driver].max, manualClone.company[driver] * factor);
    }
    const manualSim = projectPlan(manualClone);
    const sRes = executePlanningCommand(`/planning.simulate.whatif @planning #simulation ${JSON.stringify(seed.whatIf)}`, { plans: ctx.plans, currentId: plan.id });
    assert.equal(sRes.ok, true);
    assert.ok(Math.abs(sRes.data.cashDelta - (manualSim.at(-1).data.cash - months.at(-1).data.cash)) < 1e-5);
    assert.ok(Math.abs(sRes.data.resultDelta - (manualSim.at(-1).data.result - months.at(-1).data.result)) < 1e-5);
  });
});
