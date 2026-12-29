import assert from 'node:assert/strict';
import test from 'node:test';
import { CURRENCY_SCALE, JOURNAL_SCHEMA, JOURNAL_SUMMARY_DAYS, JOURNAL_SUMMARY_TOOL, amountToMinor, journalLedgerRows, readJournalSummary } from '../../public/local-first/merchant-journal-core.mjs';
import { LEDGER_LIMIT, mergeLedgerRows, parseLedgerImport } from '../../public/local-first/planning-catalog.js';
import { executePlanningCommand, ledgerEntriesForCell, projectPlan } from '../../public/local-first/planning-model.js';
import { createPlan } from '../../public/local-first/planning-scenarios.js';

const NOW = Date.parse('2027-03-15T04:00:00Z');
let serial = 0;
const entry = (businessDate, kind, amountMinor, currency = 'SGD') => ({ id: 'entry-' + ++serial, kind, currency, amountMinor, businessDate, description: 'PRIVATE note' });
const journal = (entries, { reversed = [], drafts = [], zone = 'Asia/Singapore' } = {}) => ({ schema: JOURNAL_SCHEMA,
  settings: [{ id: 'merchant', businessTimeZone: zone, journalRevision: 1 }], drafts,
  entries: [...entries, ...reversed.map(row => ({ ...row, id: 'reversal-' + row.id, kind: 'reversal' }))],
  reversals: reversed.map(row => ({ entryId: row.id })) });
const range = { currency: 'SGD', from: '2027-01-01', through: '2028-12-31' };
const plan = () => Object.assign(createPlan([], new Date('2027-01-10T00:00:00Z')), { currency: 'SGD' });

test('monthly plan rows equal the sum of the daily closes', () => {
  const entries = [];
  for (let day = 1; day <= 28; day++) for (const month of ['01', '02']) {
    const date = `2027-${month}-${String(day).padStart(2, '0')}`;
    entries.push(entry(date, 'sale', 1010 + day), entry(date, 'sale', 333), entry(date, 'expense', 207 * day));
  }
  const data = journal(entries, { reversed: [entries[0], entries[5]] });
  const { rows } = journalLedgerRows(data, range);
  assert.deepEqual(rows.map(row => row.id).sort(), ['journal:2027-01:expense', 'journal:2027-01:sale', 'journal:2027-02:expense', 'journal:2027-02:sale']);
  for (const [period, through] of [['2027-01', '2027-01-31'], ['2027-02', '2027-02-28']]) {
    const { days } = readJournalSummary(data, { from: period + '-01', through }, NOW);
    const sum = key => days.reduce((total, day) => total + (day.currencies[0]?.[key] ?? 0), 0);
    assert.equal(rows.find(row => row.id === `journal:${period}:sale`).amount, sum('salesMinor') / 100);
    assert.equal(rows.find(row => row.id === `journal:${period}:expense`).amount, sum('expensesMinor') / 100);
  }
});

test('reversed entries are left out and lines awaiting review are only counted', () => {
  const wrong = entry('2027-01-05', 'sale', 9900), right = entry('2027-01-05', 'sale', 990);
  const drafts = [{ id: 'd', status: 'pending', businessDate: '2027-01-06', items: [{ id: 'a' }, { id: 'b' }], confirmedItemIds: ['a'] }];
  const { rows, pendingCount } = journalLedgerRows(journal([wrong, right], { reversed: [wrong], drafts }), range);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 9.9);
  assert.equal(rows[0].date, '2027-01-05');
  assert.match(rows[0].description, /^1 confirmed line on 1 day, last on 2027-01-05$/u);
  assert.equal(pendingCount, 1);
  assert.deepEqual(journalLedgerRows(journal([wrong], { reversed: [wrong] }), range).rows, []);
});

test('currencies are never mixed or converted, and whole-unit currencies keep their scale', () => {
  const mixed = journal([entry('2027-01-05', 'sale', 500), entry('2027-01-05', 'sale', 700, 'USD')]);
  assert.throws(() => journalLedgerRows(mixed, range), /entries in USD and this plan uses SGD/u);
  // A foreign entry outside the plan's months does not block it.
  assert.equal(journalLedgerRows(journal([entry('2026-12-31', 'sale', 700, 'USD'), entry('2027-01-01', 'sale', 500)]), range).rows[0].amount, 5);
  assert.equal(journalLedgerRows(journal([entry('2027-01-05', 'sale', 1200, 'JPY')]), { ...range, currency: 'JPY' }).rows[0].amount, 1200);
});

test('a damaged or foreign file is refused before anything is added', () => {
  const good = journal([entry('2027-01-05', 'sale', 500)]);
  for (const bad of [null, {}, { ...good, schema: 'other/v1' }, { ...good, entries: null }, { ...good, settings: [] },
    journal([entry('2027-02-30', 'sale', 500)]), journal([entry('2027-01-05', 'sale', 1.5)]), journal([entry('2027-01-05', 'sale', 500, 'XXX')]),
    journal([entry('2027-01-05', 'gift', 500)])]) assert.throws(() => journalLedgerRows(bad, range));
  assert.throws(() => parseLedgerImport(JSON.stringify(good), 'SGD'), /Add journal totals/u);
});

test('adding totals again replaces them, keeps other rows and never drops any', () => {
  const other = parseLedgerImport('2027-01-10,4000 Sales,receipts,Market stall,120', 'SGD');
  const first = journalLedgerRows(journal([entry('2027-01-05', 'sale', 500), entry('2027-01-05', 'expense', 100)]), range).rows;
  const once = mergeLedgerRows(other, first, 'journal:');
  const again = mergeLedgerRows(once, journalLedgerRows(journal([entry('2027-01-05', 'sale', 800)]), range).rows, 'journal:');
  assert.equal(once.length, 3);
  assert.deepEqual(again.map(row => [row.account, row.amount]), [['4000 Sales', 120], ['Journal sales', 8]]);
  const full = Array.from({ length: LEDGER_LIMIT }, (_, index) => ({ ...other[0], id: 'row-' + index }));
  assert.throws(() => mergeLedgerRows(full, first, 'journal:'), /already has 250\. Nothing was added/u);
  assert.throws(() => mergeLedgerRows(full, other), /Nothing was added/u);
});

test('journal totals are compared with the plan without changing the forecast or counting a settlement twice', () => {
  const p = plan(), before = projectPlan(p).map(month => month.data);
  p.ledger = journalLedgerRows(journal([entry('2027-01-05', 'sale', 25000), entry('2027-01-09', 'expense', 4000)]), range).rows;
  assert.deepEqual(projectPlan(p).map(month => month.data), before);
  assert.equal(ledgerEntriesForCell(p, 'receipts', '2027-01').total, 250);
  assert.equal(ledgerEntriesForCell(p, 'opex', '2027-01').total, 40);
  const covered = { start: Date.parse('2027-01-01T00:00:00Z'), end: Date.parse('2027-02-01T00:00:00Z'), lineCount: 1, currency: 'SGD' };
  p.settlements = { ...covered, byMonth: { '2027-01': 180 } };
  assert.equal(ledgerEntriesForCell(p, 'receipts', '2027-01').total, 180);
  // A covered month with nothing settled must not hide sales that only the journal has.
  p.settlements = { ...covered, byMonth: {} };
  assert.equal(ledgerEntriesForCell(p, 'receipts', '2027-01').total, 250);
});

test('planning tools can read monthly totals once they are in the plan, but no journal descriptions', () => {
  const p = plan();
  p.ledger = journalLedgerRows(journal([entry('2027-01-05', 'sale', 25000)]), range).rows;
  const result = executePlanningCommand({ name: 'planning.explain.actuals', arguments: { metric: 'receipts', period: '2027-01' } }, { plans: new Map([[p.id, p]]), currentId: p.id });
  assert.match(JSON.stringify(result), /Journal sales/u);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});

test('the agent summary returns totals only, for a bounded range in the business time zone', () => {
  const data = journal([entry('2027-03-14', 'sale', 500), entry('2027-03-15', 'expense', 200)]);
  const today = readJournalSummary(data, {}, NOW);
  assert.deepEqual(today.days.map(day => day.businessDate), ['2027-03-15']);
  assert.equal(readJournalSummary(data, { from: '2027-03-01' }, NOW).days.length, 2);
  assert.equal(JSON.stringify(readJournalSummary(data, { from: '2027-03-01' }, NOW)).includes('PRIVATE'), false);
  // 17:00 UTC is already the next business day in Singapore.
  assert.equal(readJournalSummary(data, {}, Date.parse('2027-03-15T17:00:00Z')).through, '2027-03-16');
  assert.throws(() => readJournalSummary(data, { through: '2027-03-16' }, NOW), /today or an earlier/u);
  assert.throws(() => readJournalSummary(data, { from: '2026-12-01' }, NOW), new RegExp(`1 to ${JOURNAL_SUMMARY_DAYS} days`, 'u'));
  assert.throws(() => readJournalSummary(data, { from: '2027-03-15', through: '2027-03-14' }, NOW));
  assert.equal(JOURNAL_SUMMARY_TOOL.inputSchema.additionalProperties, false);
});

test('the journal takes ringgit, and its decimal places come from the shared currency table', () => {
  assert.deepEqual(CURRENCY_SCALE, { SGD: 2, MYR: 2, USD: 2, EUR: 2, GBP: 2, AUD: 2, NZD: 2, JPY: 0 });
  assert.equal(amountToMinor('12.50', 'MYR'), 1250); assert.throws(() => amountToMinor('12.505', 'MYR'), /at most 2 decimal places/u);
  assert.throws(() => amountToMinor('1.5', 'JPY'), /at most 0 decimal places/u);
  // Sheets' table also has these. The journal accepts only the currencies it lists.
  for (const code of ['CAD', 'HKD']) assert.throws(() => amountToMinor('1', code), /supported currency/u);
  const ringgit = entry('2027-01-05', 'sale', 1250, 'MYR');
  assert.deepEqual(journalLedgerRows(journal([ringgit]), { ...range, currency: 'MYR' }).rows.map(row => row.amount), [12.5]);
  assert.throws(() => journalLedgerRows(journal([ringgit]), range), /never converted/u);
});
