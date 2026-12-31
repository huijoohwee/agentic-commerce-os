import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlan } from '../../public/local-first/planning-scenarios.js';
import { actualAt, ledgerEntriesForCell, readSettlementPeriod } from '../../public/local-first/planning-model.js';
import { parseLedgerImport, mergeLedgerRows } from '../../public/local-first/planning-catalog.js';
import { exportPlanningWorkbook, importPlanningWorkbook, exportPlanningCsvSheet, importPlanningCsv } from '../../public/local-first/planning-workbook.js';
import { JOURNAL_SCHEMA, journalLedgerRows, readJournalSummary } from '../../public/local-first/merchant-journal-core.mjs';

const day = '2027-01-05', month = '2027-01', currency = 'SGD';
const range = { from: '2027-01-01', through: '2027-01-31', currency };
const start = Date.parse(range.from), end = Date.parse('2027-02-01');
const sale = { id: '0007', businessDate: day, currency, amountMinor: 25000, kind: 'sale' };
const expense = { ...sale, id: '0008', kind: 'expense', amountMinor: 4000 };
const journal = (entries = [sale]) => ({ schema: JOURNAL_SCHEMA, settings: [{ id: 'merchant', businessTimeZone: 'Asia/Singapore', journalRevision: 1 }],
  entries, drafts: [], reversals: [] });
const plan = () => Object.assign(createPlan([], new Date(day)), { currency, ledger: journalLedgerRows(journal(), range).rows,
  settlements: { start, end, lineCount: 1, byMonth: { [month]: 180 }, currency } });
const line = (code, amount, markup) => ({ settlementId: code, currency: code, settledAmountMinor: amount, markupMinor: markup,
  recordedAtMs: start, recordedAt: new Date(start).toISOString() });
const mixed = { ok: true, startInclusiveMs: start, endExclusiveMs: end, lineCount: 2, summedMarkupMinor: null,
  lines: [line('USD', 10000, 250), line('JPY', 15000, 375)],
  totalsByCurrency: { USD: { lineCount: 1, settledAmountMinor: 10000, summedMarkupMinor: 250 },
    JPY: { lineCount: 1, settledAmountMinor: 15000, summedMarkupMinor: 375 } } };

test('V1 both exchange routes keep journal identity and surface unproved overlap', async () => {
  const before = plan(), copy = structuredClone(before), csv = exportPlanningCsvSheet(before, 'Ledger');
  for (const p of [importPlanningCsv(csv, 'ledger.csv', before), await importPlanningWorkbook(exportPlanningWorkbook(before), before)]) {
    assert.deepEqual(p.ledger, before.ledger);
    const result = ledgerEntriesForCell(p, 'receipts', month);
    assert.equal(result.total, 180);
    assert.equal(result.overlaps[0].journalAmount, 250);
    assert.equal(result.reconciled, false);
    assert.deepEqual(mergeLedgerRows(p.ledger, before.ledger, 'journal:'), p.ledger);
  }
  assert.throws(() => importPlanningCsv(csv.replace(',250,', ',251,'), 'ledger.csv', before), /journal/i);
  assert.throws(() => importPlanningCsv(csv.replace('SGD', 'USD'), 'ledger.csv', before), /currency|uses SGD/i);
  assert.deepEqual(before, copy);
});

test('V2 cross-check every currency, including the unselected bucket, without adding unlike units', () => {
  assert.equal(actualAt(readSettlementPeriod(mixed, 'USD', 2), month), 100);
  assert.equal(actualAt(readSettlementPeriod(mixed, 'JPY', 0), month), 15000);
  assert.equal(actualAt(readSettlementPeriod(mixed, 'SGD', 2), month), null);
  assert.throws(() => readSettlementPeriod(mixed, 'JPY', 2));
  for (const override of [{ summedMarkupMinor: 625 }, { totalsByCurrency: {} }, { currencyFilter: 'USD' },
    { totalsByCurrency: { ...mixed.totalsByCurrency, JPY: { ...mixed.totalsByCurrency.JPY, settledAmountMinor: 1 } } }])
    assert.throws(() => readSettlementPeriod({ ...mixed, ...override }, 'USD', 2));
});

test('V2 preserve gaps and explicit zeros in manual actuals and filtered empty periods', () => {
  const p = importPlanningCsv('Period,Metric,Value\n2027-01,receipts,0\n2027-03,receipts,200', 'actuals.csv', { ...plan(), settlements: null });
  assert.deepEqual(['01','02','03'].map(m => actualAt(p.settlements, '2027-' + m)), [0, null, 200]);
  const empty = { ...mixed, lines: [], totalsByCurrency: {}, lineCount: 0, summedMarkupMinor: 0, currencyFilter: 'USD' };
  assert.equal(actualAt(readSettlementPeriod(empty, 'USD', 2), month), 0);
  assert.equal(actualAt(readSettlementPeriod(empty, 'SGD', 2), month), null);
  assert.equal(actualAt(readSettlementPeriod({ ...empty, endExclusiveMs: end - 1 }, 'USD', 2), month), null);
});

test('V3 import binds original IDs, skips identical replays and rejects conflicting or repeated evidence', () => {
  const csv = 'date,id,metric,amount,currency\n2027-01-05,0007,receipts,250,SGD';
  const read = text => parseLedgerImport(text, currency), rows = read(csv);
  assert.equal(rows[0].id, '0007');
  assert.deepEqual(mergeLedgerRows(rows, read(csv)), rows);
  assert.throws(() => mergeLedgerRows(rows, read(csv.replace('250','251'))), /conflict/i);
  assert.equal(mergeLedgerRows(rows, read(csv.replace('0007','0008'))).length, 2);
  assert.throws(() => read(csv + '\n' + csv.split('\n')[1]), /duplicate/i);
  assert.throws(() => read(JSON.stringify([rows[0], rows[0]])), /duplicate/i);
  const plain = 'date,metric,amount\n2027-01-05,receipts,250';
  assert.throws(() => mergeLedgerRows(read(plain), read(plain)), /possible duplicate/i);
  assert.throws(() => journalLedgerRows(journal([sale, sale]), range), /duplicate/i);
  assert.throws(() => journalLedgerRows({ ...journal(), reversals: [{ entryId: 'missing' }] }, range), /reversal/i);
  assert.throws(() => journalLedgerRows({ ...journal([{ ...sale, merchantId: 'other' }]), settings: [{ ...journal().settings[0], merchantId: 'm' }] }, range), /merchant/i);
});

test('V4 margin has the same meaning in memory and in a serialized summary', () => {
  for (const [entries, expected] of [[[sale, expense],84], [[{ ...sale, amountMinor: 2000 },expense],-100], [[expense],null]]) {
    const total = readJournalSummary(journal(entries), { through: day }, end).days[0].currencies[0];
    assert.equal(total.marginPercent, expected);
    assert.equal(JSON.parse(JSON.stringify(total)).marginPercent, expected);
  }
});
