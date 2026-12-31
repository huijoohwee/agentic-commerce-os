/** One local review copy. The journal owns confirmation, reversal and daily totals. */
import { businessDateAt, CURRENCY_SCALE, digestText, exportJournal, readJournalSummary } from './merchant-journal-core.mjs';
import { addressOf } from './schema.mjs';
import { OFFICE_LIMITS, evaluateOfficeWorkbook } from './formula-engine.mjs';
import { createOfficeWorkbook } from './workbook-model.mjs';
import { createStoreZip, exportSheetCsv, XLSX_MIME } from './exchange.mjs';
import { sheetRows, verifiedWorkbookXlsx } from './planning-workbook.js';

const schema = 'commerce/accounting-review/v1';
const basis = 'Confirmed sales and expenses only. Missing days are unknown. No proof of period lock, allocation or bank match.';
const withheld = 'Original IDs, notes, drafts, reversed lines, descriptions and other currencies are withheld.';
const alias = (kind, index) => kind + '_' + String(index + 1).padStart(4, '0');
const safe = value => {
  if (!Number.isSafeInteger(value) || Math.abs(value) >= 1e15) throw Error('Amount or revision exceeds exchange precision.');
  return value;
};

function snapshot(data, { month, currency }, now) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !Object.hasOwn(CURRENCY_SCALE, currency))
    throw Error('Select a business month and currency.');
  const settings = data?.settings?.[0];
  if (!settings?.merchantId || !Array.isArray(data.receipts) || !Array.isArray(data.closes))
    throw Error('A complete journal with receipts is required.');
  const from = month + '-01', last = new Date(Date.parse(from) + 31 * 86400000);
  last.setUTCDate(0);
  const today = businessDateAt(now, settings.businessTimeZone), end = last.toISOString().slice(0, 10);
  const through = end < today ? end : today;
  const { days, businessTimeZone } = readJournalSummary(data, { from, through }, now);
  const inScope = row => row.businessDate >= from && row.businessDate <= through;
  const reversed = new Set(data.reversals.map(link => link.entryId));
  const selected = data.entries.filter(e => inScope(e) && e.currency === currency && e.kind !== 'reversal');
  const lines = selected.filter(e => !reversed.has(e.id)).sort((a, b) =>
    a.businessDate.localeCompare(b.businessDate) || (a.id < b.id ? -1 : 1));
  if (!lines.length) throw Error('No confirmed lines in that scope. Missing activity is unknown.');
  const closes = data.closes.filter(c => inScope(c) && c.currencies.some(total => total.currency === currency))
    .map((c, i) => {
      if (c.merchantId !== settings.merchantId || c.journalRevision > settings.journalRevision ||
          c.id !== [settings.merchantId, c.businessDate, c.journalRevision].join('|') ||
          !days.some(day => day.businessDate === c.businessDate)) throw Error('Invalid close reference.');
      return [alias('close', i), c.businessDate, safe(c.journalRevision), c.amended ? 'amended' : 'original'];
    });
  if (Math.max(lines.length, closes.length) >= OFFICE_LIMITS.rows) throw Error('Review exceeds the sheet row limit. No rows were exported.');
  const totals = days.flatMap(day => day.currencies.filter(t => t.currency === currency));
  const sales = safe(totals.reduce((n, t) => n + t.salesMinor, 0));
  const expenses = safe(totals.reduce((n, t) => n + t.expensesMinor, 0));
  const pending = data.drafts.filter(d => inScope(d) && d.status === 'pending').reduce((n, d) =>
    n + d.items.filter(item => item.currency === currency && !d.confirmedItemIds.includes(item.id)).length, 0);
  const preview = { schema, merchant: 'merchant_01', from, through, zone: businessTimeZone, revision: safe(settings.journalRevision),
    currency, decimals: CURRENCY_SCALE[currency], lines: lines.length, recordedDays: totals.length, pending,
    reversed: selected.length - lines.length, closes: closes.length, amendments: closes.filter(c => c[3] === 'amended').length,
    sales, expenses, difference: sales - expenses, basis, withheld };
  return { preview, rows: lines.map((e, i) => [alias('line', i), e.businessDate, e.kind, currency, safe(e.amountMinor)]), closes };
}

const columns = ['line_id', 'business_date', 'kind', 'currency', 'amount_minor'];
function table(name, header, rows) {
  const styles = Object.fromEntries(header.map((_, i) => [addressOf(0, i), { bold: true }]));
  return { ...sheetRows(name, [header, ...rows], { columns: header.length, styles }), freezeRows: 1 };
}

function workbook({ preview: p, rows, closes }) {
  const evidence = table('Evidence', [...columns, 'sales_minor', 'expenses_minor'], rows);
  const summary = table('Summary', ['Measure', 'Value'], [
    ['Sales in minor units'], ['Expenses in minor units'], ['Difference in minor units'],
    ...Object.entries(p).filter(([k]) => !['sales', 'expenses', 'difference'].includes(k)),
  ]);
  rows.forEach((_, index) => {
    const r = index + 2;
    evidence.cells['F' + r] = { type: 'formula', value: '=IF(C' + r + '="sale",E' + r + ',0)' };
    evidence.cells['G' + r] = { type: 'formula', value: '=IF(C' + r + '="expense",E' + r + ',0)' };
  });
  for (const [address, value] of [['B2', '=SUM(Evidence!F2:F' + (rows.length + 1) + ')'],
    ['B3', '=SUM(Evidence!G2:G' + (rows.length + 1) + ')'], ['B4', '=B2-B3']])
    summary.cells[address] = { type: 'formula', value };
  const sheets = [summary, evidence,
    table('Allocations', ['Status', 'Evidence required'], [['Unknown', 'Supply independent payments, invoices and explicit links.']]),
    table('Exceptions', ['Check', 'Result'], [['Pending lines excluded', p.pending], ['Reversed originals excluded', p.reversed],
      ['Bank variance', 'Unknown without a complete statement and comparable ledger.'], ['Coverage', basis]]),
    table('Closes', ['close_id', 'business_date', 'revision', 'state'], closes)];
  const book = createOfficeWorkbook({ name: 'Accounting review', sheets });
  return verifiedWorkbookXlsx(book, { verify(copy) {
    const values = evaluateOfficeWorkbook(copy).sheets[copy.sheetOrder[0]];
    if (values.B2?.value !== p.sales || values.B3?.value !== p.expenses || values.B4?.value !== p.difference)
      throw Error('Workbook totals differ from confirmed activity. No download was created.');
    for (const [index, row] of rows.entries()) {
      if (row.some((v, c) => copy.sheets[copy.sheetOrder[1]].cells[addressOf(index + 1, c)]?.value !== v))
        throw Error('Reopened evidence differs from the journal.');
    }
  } });
}

async function tables({ preview, rows, closes }) {
  const files = {}, resources = [];
  async function add(name, names, types, data) {
    const fields = names.map((name, i) => ({ name, type: types[i] }));
    const book = createOfficeWorkbook({ sheets: [table(name, names, data)] });
    const path = name + '.csv', csv = exportSheetCsv(book, name);
    files[path] = csv;
    resources.push({ name, path, hash: 'sha256:' + await digestText(csv), schema: { fields, primaryKey: names[0] } });
  }
  await add('journal', columns, ['string', 'date', 'string', 'string', 'integer'], rows);
  await add('review_scope', ['field', 'value'], ['string', 'string'], Object.entries(preview));
  if (closes.length) await add('closes', ['close_id', 'business_date', 'revision', 'state'], ['string', 'date', 'integer', 'string'], closes);
  return createStoreZip({ ...files, 'datapackage.json': JSON.stringify({ name: 'accounting_review', resources }) });
}

/** Keep the private comparison key on this device. Recheck after all asynchronous file preparation. */
export async function previewAccountingReview({ month, currency }, read = exportJournal, now = Date.now) {
  const scope = { month, currency };
  const capture = async () => {
    const data = await read(), copy = snapshot(data, scope, now());
    const key = await digestText(JSON.stringify([data.settings[0].merchantId, copy, data.entries.map(e => [e.id, e.receiptId, e.sourceDigest])]));
    return { copy, key };
  };
  const { copy, key } = await capture();
  return Object.freeze({ preview: Object.freeze(copy.preview), async download(kind) {
    if (!['xlsx', 'zip'].includes(kind)) throw Error('Unknown review format.');
    const bytes = kind === 'xlsx' ? workbook(copy) : await tables(copy);
    if (bytes.length >= 500000) throw Error('Review exceeds the file limit. No download was created.');
    if ((await capture()).key !== key) throw Error('Journal changed. Preview the review again.');
    return { bytes, type: kind === 'xlsx' ? XLSX_MIME : 'application/zip', name: 'review-' + month + '-' + currency + '.' + kind };
  } });
}
