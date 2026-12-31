import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLedgerImport } from '../../public/local-first/planning-catalog.js';
import { buildDriverDag, executePlanningCommand, projectPlan } from '../../public/local-first/planning-model.js';
import { createPlan } from '../../public/local-first/planning-scenarios.js';
import { exportPlanningCsvSheet } from '../../public/local-first/planning-workbook.js';

const read = (csv, currency = 'USD') => parseLedgerImport(csv, currency);
const amountOf = (text, currency) => read(`date,metric,amount\n2027-01-20,receipts,"${text}"`, currency)[0].amount;
const metricOf = (account, metric = '') => read(`date,account,metric,amount\n2027-01-20,${account},${metric},10`)[0].metric;

test('a file without an account or metric column is refused instead of read by position', () => {
  for (const csv of ['date,description,amount\n2027-01-20,Deposit from Acme,3400', 'date,customer,amount\n2027-01-20,Acme Corp,3400']) {
    assert.throws(() => read(csv), /account or metric.*This file has: date, (?:description|customer), amount.*Nothing was added/u);
  }
  assert.throws(() => read('date,account,metric\n2027-01-20,4000 Sales,receipts'), /Name the ledger columns/u);
  assert.throws(() => read('2027-01-20,4000 Sales,3400'), /Row 1 has no amount/u);
});

test('named columns are read by name in any order', () => {
  const [row] = read('posted,amount,note,metric,account\n2027-01-20,3400,ignored,receipts,Acme Corp');
  assert.deepEqual([row.date, row.amount, row.metric, row.account, row.description, row.segmentId], ['2027-01-20', 3400, 'receipts', 'Acme Corp', '', null]);
});

test('a row that does not say money in or out is refused', () => {
  for (const account of ['Acme Corp', 'Invoice 1042', 'Card payout', 'Income tax', 'Sales tax', '6200 Subscriptions', '2100 Loan', '']) {
    assert.throws(() => metricOf(account), /Row 1 does not say whether .* is money in or out/u, account);
  }
  assert.throws(() => parseLedgerImport(JSON.stringify([{ date: '2027-01-20', amount: 10 }])), /"no account" is money in or out/u);
  for (const [account, metric, expected] of [
    ['4000 Subscriptions', '', 'receipts'], ['4100 Settlements', '', 'receipts'], ['Online sales', '', 'receipts'],
    ['6100 Hosting', '', 'opex'], ['5200 Payroll', '', 'opex'], ['Electricity bill', '', 'opex'], ['Rent', '', 'opex'],
    ['Acme Corp', 'receipts', 'receipts'], ['Acme Corp', 'Cash collected', 'receipts'], ['Acme Corp', 'revenue', 'receipts'], ['Acme Corp', 'expense', 'opex'],
  ]) assert.equal(metricOf(account, metric), expected, `${account} ${metric}`);
});

test('refunds keep their sign and amounts keep their size', () => {
  for (const [text, expected] of [['(200.00)', -200], ['-200', -200], ['−200', -200], ['-USD 200', -200], ['USD -200', -200], ['(USD 1,200.50)', -1200.5],
    ['USD 3,400', 3400], ['3,400 USD', 3400], ['$1,250.75', 1250.75], ['1,23,456', 123456], ['1e3', 1000], ['0', 0]]) assert.equal(amountOf(text), expected, text);
  assert.equal(amountOf('EUR 3,400', 'EUR'), 3400);
  assert.equal(amountOf('€3,400', 'EUR'), 3400);
  for (const text of ['3.400,00', '3,4', '1,2345', '--5', '(-5)', 'S$50', 'about 50', 'NaN']) assert.throws(() => amountOf(text), /plain number/u, text);
  assert.throws(() => amountOf(''), /Row 1 has no amount/u);
});

test('another currency is refused, never relabelled', () => {
  for (const text of ['GBP 3,400', '3400 GBP', 'EUR 3,400', '€3,400', '£3,400']) assert.throws(() => amountOf(text), /this plan uses USD.*never converted/u, text);
  assert.throws(() => read('date,metric,amount,currency\n2027-01-20,receipts,3400,GBP'), /Row 1 is in GBP/u);
  assert.throws(() => parseLedgerImport(JSON.stringify([{ date: '2027-01-20', metric: 'receipts', amount: 3400, currency: 'GBP' }]), 'USD'), /Row 1 is in GBP/u);
  assert.equal(read('date,metric,amount,currency\n2027-01-20,receipts,3400,usd')[0].amount, 3400);
});

test("the plan's own ledger download can be pasted back unchanged", () => {
  const plan = createPlan([], new Date('2027-01-10T00:00:00Z')), offer = plan.segments[0].id;
  plan.ledger = [
    { id: 'a', date: '2027-01-20', period: '2027-01', account: '4000 Sales', metric: 'recurring', description: 'Tier A, annual', amount: 1250.5, segmentId: offer },
    { id: 'b', date: '2027-01-21', period: '2027-01', account: 'Acme Corp', metric: 'receipts', description: 'Refund', amount: -200, segmentId: null },
  ];
  const facts = rows => rows.map(({ id, ...row }) => row);
  assert.deepEqual(facts(read(exportPlanningCsvSheet(plan, 'Ledger'), plan.currency)), facts(plan.ledger));
});

test('runway counts equipment purchases and leaves funding out', () => {
  const base = createPlan([], new Date('2027-01-10T00:00:00Z'));
  const first = company => { const plan = structuredClone(base); Object.assign(plan.company, company); return projectPlan(plan)[0]; };
  const heavy = first({ openingCash: 5000, capex: 500 });
  assert.ok(Math.abs(heavy.data.runway - heavy.data.cash / (heavy.data.burn + 500)) < 1e-9);
  assert.ok(heavy.data.runway < 6 && heavy.data.cash / heavy.data.burn > 14);
  assert.match(heavy.formulas.runway.expression, /equipment purchases, before any funding/u);

  const funded = first({ openingCash: 5000, capex: 500, finance: 1000, funding: 1 });
  assert.ok(Math.abs(funded.data.runway - (heavy.data.cash + 1000) / (heavy.data.burn + 500)) < 1e-9);

  // Trading covers itself but equipment still drains cash, so there is a runway to show.
  const earning = first({ openingCash: 5000, overhead: 0, staff: 0, tools: 0, capex: 5000 });
  assert.ok(earning.data.burn < 0 && earning.data.runway >= 0 && earning.data.runway !== null);
  assert.equal(first({ openingCash: 5000, overhead: 0, staff: 0, tools: 0, capex: 0 }).data.runway, null);
  assert.equal(first({ openingCash: 0, capex: 500 }).data.runway, 0);

  assert.ok(buildDriverDag('runway').upstream.some(node => node.id === 'capex'));
  const series = executePlanningCommand({ name: 'planning.query.series', arguments: { metric: 'runway' } }, { plans: [base], currentId: base.id });
  assert.equal(series.data.series[0].value, projectPlan(base)[0].data.runway);
});
