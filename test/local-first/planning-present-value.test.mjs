import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucketPeriods, computeSeriesFinance, executePlanningCommand, projectPlan } from '../../public/local-first/planning-model.js';
import { createPlan } from '../../public/local-first/planning-scenarios.js';

const plan = createPlan([], new Date('2027-01-10T00:00:00Z')), months = projectPlan(plan);
const grouped = (frequency, first = 0, last = 11) => bucketPeriods(months, months[first].period, months[last].period, frequency);

test('present value uses one monthly rate however the periods are grouped', () => {
  const monthly = months.slice(0, 12).reduce((sum, month, i) => sum + month.data.recurring / 1.01 ** (i + 1), 0);
  assert.ok(Math.abs(computeSeriesFinance(grouped('month'), 'recurring').npv - monthly) < 1e-6);

  const quarters = grouped('quarter'), byQuarter = [3, 6, 9, 12].reduce((sum, end) => sum + months.slice(end - 3, end).reduce((total, month) => total + month.data.recurring, 0) / 1.01 ** end, 0);
  assert.equal(quarters.length, 4);
  assert.ok(Math.abs(computeSeriesFinance(quarters, 'recurring').npv - byQuarter) < 1e-6);
  // Money counted at the end of each quarter is worth slightly less than the same money counted monthly, never more.
  assert.ok(byQuarter < monthly && byQuarter > monthly * 0.98);
  assert.ok(computeSeriesFinance(grouped('year'), 'recurring').npv < byQuarter);
});

test('a part period is discounted for the months it covers', () => {
  const part = grouped('quarter', 1, 5);
  assert.deepEqual(part.map(group => group.months.length), [2, 3]);
  const expected = [[1, 3, 2], [3, 6, 5]].reduce((sum, [from, to, elapsed]) => sum + months.slice(from, to).reduce((total, month) => total + month.data.recurring, 0) / 1.01 ** elapsed, 0);
  assert.ok(Math.abs(computeSeriesFinance(part, 'recurring').npv - expected) < 1e-6);
});

test('the agent tool states the rate and the period behind its figures', () => {
  const ask = frequency => executePlanningCommand({ name: 'planning.query.series', arguments: { metric: 'cashFlow', frequency } }, { plans: [plan], currentId: plan.id }).data.finance;
  for (const frequency of ['month', 'quarter']) assert.deepEqual([ask(frequency).discountRatePerMonth, ask(frequency).irrPeriod], [0.01, frequency]);
});
