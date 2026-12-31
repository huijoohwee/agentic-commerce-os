import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { previewAccountingReview } from '../../public/local-first/accounting-review.mjs';
import { JOURNAL_SCHEMA, journalLedgerRows } from '../../public/local-first/merchant-journal-core.mjs';
import { importWorkbookXlsx, readStoreZipEntries } from '../../public/local-first/exchange.mjs';
import { evaluateOfficeWorkbook } from '../../public/local-first/formula-engine.mjs';
import { mergeLedgerRows } from '../../public/local-first/planning-catalog.js';
import { verifiedWorkbookXlsx } from '../../public/local-first/planning-workbook.js';
import { createOfficeWorkbook } from '../../public/local-first/workbook-model.mjs';

const scope = { month: '2026-01', currency: 'SGD' }, date = '2026-01-31', merchantId = 'PRIVATE-MERCHANT';
const entry = (index, kind, amountMinor, currency = 'SGD', businessDate = date) => ({
  id: 'PRIVATE-' + index, merchantId, kind, quantity: 1, unitMinor: amountMinor, amountMinor, businessDate,
  currency, description: '=PRIVATE-NOTE()', sourceDigest: 'PRIVATE-DIGEST-' + index, receiptId: 'PRIVATE-KEY-' + index,
});
function journal() {
  const entries = [entry(1, 'sale', 25000), entry(2, 'expense', 4000), entry(3, 'sale', 1900),
    { ...entry(4, 'reversal', 1900), originalId: 'PRIVATE-3' }, entry(5, 'sale', 15000, 'JPY'),
    entry(6, 'expense', 13000, 'SGD', '2026-02-01')];
  const receipts = entries.map(e => ({ id: e.receiptId, digest: e.sourceDigest, merchantId, entryIds: [e.id],
    action: e.kind === 'reversal' ? 'reverse' : 'confirm', originalId: e.originalId }));
  return { schema: JOURNAL_SCHEMA, settings: [{ id: 'merchant', merchantId, businessTimeZone: 'Asia/Singapore', journalRevision: 7 }],
    entries, receipts, reversals: [{ entryId: 'PRIVATE-3', reversalId: 'PRIVATE-4' }],
    drafts: [{ businessDate: date, status: 'pending', items: [entry(7, 'sale', 500)], confirmedItemIds: [], rawText: 'PRIVATE-DRAFT' }],
    closes: [6, 7].map(rev => ({ id: [merchantId, date, rev].join('|'), merchantId, businessDate: date,
      journalRevision: rev, currencies: [{ currency: 'SGD' }], amended: rev === 7 })) };
}
const load = (data, options = scope) => previewAccountingReview(options, async () => data, () => Date.parse('2026-02-05'));
const text = b => new TextDecoder().decode(b);

test('V5 a separate formula workbook traces the preview to active lines without private or unrelated activity', async () => {
  const original = journal(), before = structuredClone(original), review = await load(original), p = review.preview;
  assert.deepEqual([p.sales, p.expenses, p.difference, p.lines, p.recordedDays, p.pending, p.reversed, p.closes, p.amendments],
    [25000, 4000, 21000, 2, 1, 1, 1, 2, 1]);
  const { bytes } = await review.download('xlsx');
  assert.doesNotMatch(text(bytes), /PRIVATE|JPY|2026-02-01/);
  const book = importWorkbookXlsx(bytes), sheets = book.sheetOrder.map(id => book.sheets[id]);
  assert.deepEqual(sheets.map(s => s.name), ['Summary', 'Evidence', 'Allocations', 'Exceptions', 'Closes']);
  assert.equal(sheets[0].cells.B2.value, '=SUM(Evidence!F2:F3)');
  assert.equal(evaluateOfficeWorkbook(book).sheets[sheets[0].sheetId].B4.value, 21000);
  assert.equal(sheets[1].cells.A2.value, 'line_0001');
  assert.equal(sheets[2].cells.A2.value, 'Unknown');
  assert.equal(sheets[4].cells.D3.value, 'amended');
  assert.deepEqual(original, before);
});

test('V5 one locally verifiable Data Package, including explicit scope and zero-decimal currency', async () => {
  const review = await load(journal(), { ...scope, currency: 'JPY' });
  assert.equal(review.preview.decimals, 0);
  assert.equal(review.preview.sales, 15000);
  const { bytes } = await review.download('zip'), files = readStoreZipEntries(bytes);
  assert.doesNotMatch(text(bytes), /PRIVATE|SGD/);
  for (const resource of JSON.parse(text(files.get('datapackage.json'))).resources)
    assert.equal(resource.hash, 'sha256:' + createHash('sha256').update(files.get(resource.path)).digest('hex'));
  assert.equal(text(files.get('journal.csv')), 'line_id,business_date,kind,currency,amount_minor\nline_0001,2026-01-31,sale,JPY,15000');
  assert.match(text(files.get('review_scope.csv')), /zone,Asia\/Singapore/);
});

test('V5 refuse stale or empty previews, orphaned receipts, changed quantities and lossy formulas', async () => {
  const data = journal(), view = await load(data);
  data.settings[0].journalRevision++;
  await assert.rejects(view.download('xlsx'), /changed/);
  await assert.rejects(view.download('zip'), /changed/);
  await assert.rejects(load(journal(), { ...scope, currency: 'USD' }), /No confirmed/);
  const bad = journal(); bad.entries[0].amountMinor++;
  await assert.rejects(load(bad), /amount/);
  const missing = journal(); missing.receipts.pop();
  await assert.rejects(load(missing), /receipt/);
  const lost = createOfficeWorkbook({ sheets: [{ name: 'Evidence', cells: { A1: 10, A2: 8, B1: '=YTD(A1:A2,2)' } }] });
  assert.throws(() => verifiedWorkbookXlsx(lost), /lose|Formula changed/);
});

test('V3 replacing journal rows checks prior merchant identity and snapshot even with an empty new set', () => {
  const data = journal(), settings = data.settings[0];
  data.entries.splice(4); data.receipts.splice(4);
  const { rows } = journalLedgerRows(data, { from: date, through: date, currency: 'SGD' });
  for (const change of [{}, { merchantId: 'other', journalRevision: 8 }, { journalRevision: 6 }])
    assert.throws(() => mergeLedgerRows(rows, [], 'journal:', { ...settings, ...change }), /snapshot/);
  assert.deepEqual(mergeLedgerRows(rows, [], 'journal:', { ...settings, journalRevision: 8 }), []);
});

// Opt-in contract test. Supply absolute local checkouts in ACCOUNTING_REVIEW_OWNERS.
// No sibling checkout, provider, account or service is required for normal journal operation.
if (process.env.ACCOUNTING_REVIEW_OWNERS) test('V6 native owners read the selected files and load one matching skill offline', async t => {
  const { join } = await import('node:path'), { pathToFileURL } = await import('node:url');
  const { tmpdir } = await import('node:os'), fs = await import('node:fs/promises');
  const roots = JSON.parse(process.env.ACCOUNTING_REVIEW_OWNERS);
  const owner = (repo, file) => import(pathToFileURL(join(roots[repo], file)));
  const { openTableSource } = await owner('database', 'src/table-source.mjs');
  const { createGatewayMcpServer } = await owner('gateway', 'mcp/server.mjs');
  const { createWorkbookFacade } = await owner('sheets', 'sheets/facade.mjs');
  const { importWorkbookXlsx: reopen } = await owner('sheets', 'sheets/exchange.mjs');
  const { readPortableSkill } = await owner('os', 'bin/agentic-os-invocation.mjs');
  const { openReferenceIndex } = await owner('gateway', 'references.mjs');
  const ref = path => fs.readFile(join(roots.gateway, 'references', path + '.json'), 'utf8');
  const index = await openReferenceIndex(await ref('index'), JSON.parse(await ref('pin')));
  const skill = readPortableSkill('load', 'accounting-review');
  const matches = index.list().filter(row => row.id === 'skill/accounting-review');
  assert.equal(matches.length, 1);
  assert.equal('sha256:' + matches[0].digest, skill.descriptor.digest);
  assert.equal(matches[0].revision, skill.descriptor.revision);
  assert.equal(skill.content, await fs.readFile(join(roots.skills, matches[0].path), 'utf8'));
  assert.equal(skill.authority, false);
  const review = await load(journal());
  const b = reopen((await review.download('xlsx')).bytes);
  const coordinates = { workbookId: b.workbookId, revision: b.revision, sheetId: b.sheetOrder[0], range: 'B2:B4' };
  const handle = createWorkbookFacade(b).openReview(coordinates);
  assert.deepEqual(handle.invokeTool('sheets_read_range', coordinates).values, [[25000], [4000], [21000]]);
  handle.revoke();
  assert.throws(() => handle.invokeTool('sheets_read_range', coordinates), /expired/);
  const folder = await fs.mkdtemp(join(tmpdir(), 'commerce-review-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  for (const [name, bytes] of readStoreZipEntries((await review.download('zip')).bytes)) {
    assert.match(name, /^(journal\.csv|review_scope\.csv|closes\.csv|datapackage\.json)$/);
    await fs.writeFile(join(folder, name), bytes);
  }
  const source = openTableSource({ paths: [folder] });
  try {
    const server = createGatewayMcpServer({ env: {}, profile: 'tables', tableSource: source });
    const ask = sql => server.callTool('gateway.tables.query', { sql });
    const result = await ask('SELECT currency, kind, SUM(amount_minor), COUNT(*) FROM journal GROUP BY 1, 2 ORDER BY 2');
    assert.equal(result.truncated, false);
    assert.deepEqual(result.rows, [['SGD', 'expense', 4000, 1], ['SGD', 'sale', 25000, 1]]);
    assert.deepEqual((await ask("SELECT value FROM review_scope WHERE field = 'difference'")).rows, [['21000']]);
    await assert.rejects(ask('DELETE FROM journal'), /refused|read.only|syntax|select/i);
  } finally { source.close(); }
  await fs.appendFile(join(folder, 'journal.csv'), 'altered');
  const changed = openTableSource({ paths: [folder] });
  try { await assert.rejects(changed.list(), { code: 'TABLE_DIGEST_MISMATCH' }); }
  finally { changed.close(); }
});
