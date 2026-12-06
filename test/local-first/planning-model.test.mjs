import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlan, newSegment } from '../../public/local-first/planning-scenarios.js';
import {
  projectPlan, periodValue, bucketPeriods, sensitivity, summarizePeriodSeries,
  selectionStats, previewFormulaOverride, effectiveCloseMonth, installedWorkbookFunctions,
  readSettlementPeriod, actualAt, cohortCount, computeSeriesFinance,
  groupDimensionSlices, parseLedgerImport, ledgerEntriesForCell,
  compareScenarioGroups, buildDriverDag, executePlanningCommand,
} from '../../public/local-first/planning-model.js';
import { buildWorkbookXlsx } from '../../public/local-first/planning-sources.js';
import {
  linkedPagesForMetric, PAGE_METRICS, DIMENSION_AXES, CHANNELS, REGIONS,
  DEFAULT_TABLE_SETTINGS, BLOCK_TYPES, createCanvasBlock, interpolateMetricTokens,
  PLANNING_TOOLS, formatValue, METRICS,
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
    assert.match(m.segments[0].formulas.recurring.source, /^=A\d+ \* A\d+$/);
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

test('formula overrides, period summaries, selection stats, linked views, and OOXML xlsx export', () => {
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

  const stats = selectionStats([10, 20, 30, 40]);
  assert.deepEqual(stats, { count: 4, sum: 100, avg: 25, min: 10, max: 40 });

  const linked = linkedPagesForMetric('recurring');
  assert.ok(linked.some(item => item.id === 'volume') && linked.some(item => item.id === 'statements'));

  const withFormulas = buildWorkbookXlsx(p, groups, PAGE_METRICS.volume, { includeFormulas: true });
  const valuesOnly = buildWorkbookXlsx(p, groups, PAGE_METRICS.volume, { includeFormulas: false });
  assert.equal(withFormulas[0], 0x50);
  assert.equal(withFormulas[1], 0x4b);
  const xmlFormulas = new TextDecoder().decode(withFormulas);
  const xmlValues = new TextDecoder().decode(valuesOnly);
  assert.match(xmlFormulas, /<f>SUM\(/);
  assert.match(xmlFormulas, /<f>AVERAGE\(/);
  assert.doesNotMatch(xmlValues, /<f>/);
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
