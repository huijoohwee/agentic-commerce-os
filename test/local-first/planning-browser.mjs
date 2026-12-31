import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { expect } from '@playwright/test';
import { createStoreZip, readStoreZipEntries } from '../../public/local-first/exchange.mjs';

/** The same workbook as Excel saves it: every part compressed. `edit` may change the parts first. */
export function savedByExcel(bytes, edit = () => {}) {
  const files = Object.fromEntries([...readStoreZipEntries(bytes)].map(([name, data]) => [name, new TextDecoder().decode(data)]));
  edit(files);
  const plain = Buffer.from(createStoreZip(files)), locals = [], directory = [];
  let at = plain.readUInt32LE(plain.length - 6), offset = 0;
  for (let i = 0; i < Object.keys(files).length; i++) {
    const nameLength = plain.readUInt16LE(at + 28), start = plain.readUInt32LE(at + 42), size = plain.readUInt32LE(at + 24);
    const local = Buffer.from(plain.subarray(start, start + 30 + nameLength)), central = Buffer.from(plain.subarray(at, at + 46 + nameLength));
    const body = deflateRawSync(plain.subarray(start + 30 + nameLength, start + 30 + nameLength + size));
    local.writeUInt16LE(8, 8); local.writeUInt32LE(body.length, 18);
    central.writeUInt16LE(8, 10); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(offset, 42);
    locals.push(local, body); directory.push(central); offset += local.length + body.length; at += central.length;
  }
  const end = Buffer.from(plain.subarray(plain.length - 22));
  end.writeUInt32LE(Buffer.concat(directory).length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, ...directory, end]));
}

export async function checkPlanning({ browser, url, screenshot }) {
  await checkJournalPlanLink({ browser, url });
  const context = await browser.newContext({ viewport: { width: 1200, height: 850 }, acceptDownloads: true });
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url + '#vendor');
    await page.getByRole('link', { name: 'Planning model', exact: true }).click();
    const root = page.locator('#planning-root'), nav = root.getByRole('tree', { name: 'Planning pages and source files' });
    await expect(nav).toBeVisible();
    await expect(root.getByRole('heading', { name: 'Volume and revenue' })).toBeVisible();
    const visibleRows = await root.locator('tbody tr').evaluateAll(rows => rows.filter(row => {
      const box = row.getBoundingClientRect(); return box.top < innerHeight && box.bottom > 0;
    }).length);
    const layout = await page.evaluate(() => {
      const box = selector => { const rect = document.querySelector(selector)?.getBoundingClientRect(); return rect ? [rect.top, rect.bottom, rect.height] : null; };
      return { viewport: innerHeight, root: box('#planning-root'), controls: box('#planning-root > .agentic-model-controls'),
        shell: box('.agentic-model-workspace'), article: box('.agentic-model-workspace > article'), grid: box('.agentic-model-scroll'),
        rows: [...document.querySelectorAll('#planning-root .agentic-model-scroll tbody tr')].slice(0, 20).map(row => {
          const rect = row.getBoundingClientRect(); return [rect.top, rect.bottom, rect.height];
        }) };
    });
    expect(visibleRows, JSON.stringify(layout)).toBeGreaterThanOrEqual(18);
    const period = await root.getByRole('columnheader').nth(1).textContent();
    const nextPeriod = await root.getByRole('columnheader').nth(2).textContent();
    const choose = async (label, value) => {
      await root.getByRole('button', { name: label, exact: true }).click();
      await page.getByRole('menuitemradio', { name: value, exact: true }).click();
    };
    const pageLink = async (section, name) => {
      if (!await nav.isVisible()) await root.locator('summary').filter({ hasText: /^Explorer$/ }).click();
      const folder = nav.getByRole('treeitem', { name: new RegExp(section + '$') });
      if (await folder.getAttribute('aria-expanded') === 'false') await folder.click();
      await nav.getByRole('treeitem', { name, exact: true }).click();
      await expect(root.getByRole('heading', { name, exact: true })).toBeVisible();
    };
    const cell = key => root.getByRole('button', { name: new RegExp('^' + key + ' · ' + period + ' ·') }).first();
    const baseline = await cell('Subscription billings').textContent();
    await cell('Subscription billings').click();
    await expect(root.getByLabel('Cell formula')).toContainText('Sum across offers');
    await expect(root.getByRole('region', { name: 'Selection summary' })).toContainText('Count: 1');

    // Spreadsheet grid keyboard navigation: ArrowRight, Shift+ArrowDown/Left 2x2 range, and Escape deselection
    await page.keyboard.press('ArrowRight');
    await expect(root.getByLabel('Cell formula')).toContainText(nextPeriod);
    await expect(root.getByRole('button', { name: new RegExp('^Subscription billings · ' + nextPeriod + ' ·') }).first()).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(root.getByRole('region', { name: 'Selection summary' })).toContainText('Count: 2');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(root.getByRole('region', { name: 'Selection summary' })).toContainText('Count: 4');
    await page.keyboard.press('Escape');
    await expect(root.getByLabel('Cell formula')).toContainText('Select a cell to inspect its formula');
    await expect(root.getByRole('region', { name: 'Selection summary' })).toHaveText('');

    // Expand offer dimension breakdown, verify dimension section header, segment formula, and multi-cell range selection
    await root.getByRole('button', { name: '▸ Subscription billings', exact: true }).click();
    await expect(root.getByRole('rowheader', { name: 'OFFER', exact: true }).first()).toBeVisible();
    await root.getByRole('button', { name: new RegExp('Subscription billings · Service membership · ' + period) }).click();
    await expect(root.getByLabel('Cell formula')).toContainText('active * price');
    await root.getByRole('button', { name: 'Range select', exact: true }).click();
    await root.getByRole('button', { name: new RegExp('Subscription billings · Care subscription · ' + period) }).click();
    await expect(root.getByRole('region', { name: 'Selection summary' })).toContainText('Count: 2');
    await root.getByRole('button', { name: 'Range select: On', exact: true }).click();

    // Verify inline Show formulas, Table setup drawer, custom LAG/YTD formula override, and Table settings
    await root.getByRole('button', { name: 'Show formulas', exact: true }).click();
    await expect(root.getByRole('columnheader', { name: 'Actuals formula', exact: true })).toBeVisible();
    await expect(root.getByRole('columnheader', { name: 'Forecast formula', exact: true })).toBeVisible();
    await root.getByRole('button', { name: 'Hide formulas', exact: true }).click();

    await root.getByRole('button', { name: 'Show table setup', exact: true }).click();
    await expect(root.getByRole('complementary', { name: 'Table setup' })).toBeVisible();
    await root.getByRole('button', { name: 'Show table setup', exact: true }).click();

    const arpuBaseline = await cell('Revenue per subscriber').textContent();
    await cell('Revenue per subscriber').click();
    await root.getByRole('button', { name: 'All formulas', exact: true }).click();
    await expect(root.getByText('Installed workbook functions:', { exact: false })).toContainText('LAG(');
    await root.getByLabel('Forecast formula override').fill('LAG(recurring_ROW, PERIOD_INDEX, 1, 10) + YTD(recurring_ROW, PERIOD_INDEX)');
    await root.getByRole('button', { name: 'Apply formula', exact: true }).click();
    await expect(root.locator('.agentic-formula-bar code')).toContainText('LAG(recurring_ROW, PERIOD_INDEX, 1, 10)');
    await expect(cell('Revenue per subscriber')).not.toHaveText(arpuBaseline);
    await root.getByRole('button', { name: 'Reset formula', exact: true }).click();
    await expect(cell('Revenue per subscriber')).toHaveText(arpuBaseline);
    await root.getByRole('button', { name: 'All formulas', exact: true }).click();
    await cell('Revenue per subscriber').press('Enter');
    const inlineFormula = root.getByLabel(new RegExp('Forecast formula for Revenue per subscriber'));
    await expect(inlineFormula).toHaveValue(/.+/);
    await inlineFormula.fill('LAG(recurring_ROW, PERIOD_INDEX, 1, 10)');
    await inlineFormula.press('Enter');
    await expect(cell('Revenue per subscriber')).not.toHaveText(arpuBaseline);
    await cell('Revenue per subscriber').dblclick();
    const reopenedFormula = root.getByLabel(new RegExp('Forecast formula for Revenue per subscriber'));
    await expect(reopenedFormula).toHaveValue('LAG(recurring_ROW, PERIOD_INDEX, 1, 10)');
    await reopenedFormula.press('Escape');
    const undoKey = process.platform === 'darwin' ? 'Meta+Z' : 'Control+Z';
    const redoKey = process.platform === 'darwin' ? 'Meta+Shift+Z' : 'Control+Shift+Z';
    await page.keyboard.press(undoKey);
    await expect(cell('Revenue per subscriber')).toHaveText(arpuBaseline);
    await page.keyboard.press(redoKey);
    await expect(cell('Revenue per subscriber')).not.toHaveText(arpuBaseline);
    await page.keyboard.press(undoKey);
    await expect(cell('Revenue per subscriber')).toHaveText(arpuBaseline);

    await root.locator('summary').filter({ hasText: /^Table settings$/ }).click();
    await root.getByLabel('Show total columns').check();
    await expect(root.getByRole('columnheader', { name: 'Total', exact: true })).toBeVisible();
    await root.getByLabel('Show total columns').uncheck();
    await choose('Dimension breakdown', 'Channel');
    await expect(root.getByRole('rowheader', { name: 'CHANNEL', exact: true }).first()).toBeVisible();
    await expect(root.getByRole('rowheader', { name: /Direct/ }).first()).toBeVisible();
    await choose('Dimension breakdown', 'Offer');
    await expect(root.getByRole('rowheader', { name: 'OFFER', exact: true }).first()).toBeVisible();
    await choose('View mode', 'Multi-dimensional pivot');
    await expect.poll(() => root.locator('.agentic-pivot-host').evaluate(el => el.shadowRoot?.textContent ?? '')).toContain('Subscription billings');
    await choose('View mode', 'Spreadsheet grid');
    await root.locator('summary').filter({ hasText: /^Table settings$/ }).click();

    // Verify OOXML (.xlsx) downloads with formulas and values-only
    await root.locator('summary').filter({ hasText: /^Download spreadsheet$/ }).click();
    const xlsxDownloadPromise = page.waitForEvent('download');
    await root.getByRole('button', { name: /Download .*\.xlsx.* · With formulas/ }).click();
    const formulasDownload = await xlsxDownloadPromise;
    expect(formulasDownload.suggestedFilename()).toBe('planning-formulas.xlsx');
    const xlsxValuesPromise = page.waitForEvent('download');
    await root.getByRole('button', { name: /Download .*\.xlsx.* · Values only/ }).click();
    expect((await xlsxValuesPromise).suggestedFilename()).toBe('planning-values.xlsx');

    // Open the download again as Excel saves it: unedited, edited, then the original to restore the plan
    const exported = new Uint8Array(await readFile(await formulasDownload.path())), openFile = async (name, bytes) => {
      await root.locator('input[type="file"][accept=".xlsx,.csv"]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
    };
    const beforeImport = await cell('Subscription billings').textContent();
    await openFile('unedited.xlsx', savedByExcel(exported));
    await expect(root).toContainText('unedited.xlsx matches this plan. Nothing changed.');
    await openFile('edited.xlsx', savedByExcel(exported, files => {
      files['xl/worksheets/sheet2.xml'] = files['xl/worksheets/sheet2.xml'].replace(/(>price<\/t><\/is><\/c><c r="D\d+"[^>]*><v>)[^<]*/u, '$199');
    }));
    await expect(root).toContainText('Imported edited.xlsx');
    await expect(cell('Subscription billings')).not.toHaveText(beforeImport);
    await openFile('unedited.xlsx', savedByExcel(exported));
    await expect(cell('Subscription billings')).toHaveText(beforeImport);
    await openFile('forecast.xlsx', savedByExcel(exported, files => { files['xl/workbook.xml'] = files['xl/workbook.xml'].replace(/name="(Assumptions|Actuals|Ledger)"/gu, 'name="Other $1"'); }));
    await expect(root).toContainText('Import failed: This file has no Assumptions, Actuals or Ledger sheet from this plan. Nothing was imported.');

    // Scenario duplication, composable narrative (@metric), actuals drill-through CSV import, inline scenario variance, and commands
    await root.getByRole('button', { name: 'Duplicate scenario' }).click();
    await choose('Add block', 'Narrative (@metric)');
    await root.getByRole('button', { name: 'Insert block', exact: true }).click();
    await expect(root.getByLabel('Narrative template')).toHaveValue(/Closing recurring billings @recurring/);
    await expect(root.locator('.agentic-narrative-preview')).toContainText('Closing recurring billings $');
    const parseMoney = s => Number(String(s).replace(/−/g, '-').replace(/[^0-9.-]/g, ''));
    const readNarrativeBillings = async () => parseMoney((await root.locator('.agentic-narrative-preview').textContent()).split(' with ending cash')[0]);
    const recBase = await readNarrativeBillings();

    await cell('Subscription billings').click();
    await root.getByRole('button', { name: 'Inspect actuals', exact: true }).click();
    const actualsRegion = root.getByRole('region', { name: 'Actuals drill-through' });
    await expect(actualsRegion).toBeVisible();
    await actualsRegion.getByLabel('Ledger CSV or JSON').fill(period + '-05,4000 Subscriptions,recurring,Enterprise annual invoice,1250');
    await actualsRegion.getByRole('button', { name: 'Import ledger entries', exact: true }).click();
    await expect(actualsRegion).toContainText('Enterprise annual invoice');
    await actualsRegion.getByRole('button', { name: 'Close actuals', exact: true }).click();

    await root.locator('summary').filter({ hasText: /^Commands & WebMCP$/ }).click();
    await root.getByRole('button', { name: 'Run command', exact: true }).click();
    await expect(root.locator('.agentic-command-panel')).toContainText('browser-local');
    await root.locator('summary').filter({ hasText: /^Commands & WebMCP$/ }).click();

    // Dynamic non-hardcoded reactivity across non-round assumptions, @metric narrative, and scenario variance delta
    const ensureSettings = async open => {
      const details = root.locator('details.agentic-table-settings');
      if ((await details.evaluate(el => el.open)) !== open) await details.locator('summary').click();
    };
    const varianceCell = () => root.locator('tbody tr')
      .filter({ has: page.getByRole('button', { name: /^[▸▾] Subscription billings$/ }) })
      .locator('td').nth(13);

    await pageLink('Commercial plan', 'Assumptions');
    await root.getByLabel('Recurring price').fill('37.85');
    await root.getByLabel('Recurring price').press('Tab');
    await pageLink('Commercial plan', 'Volume and revenue');
    const recMid = await readNarrativeBillings();
    expect(recMid).toBeGreaterThan(recBase);
    await ensureSettings(true);
    await choose('Compare scenario', 'Example plan');
    await expect(root.getByRole('columnheader', { name: 'Baseline', exact: true })).toBeVisible();
    await expect(root.getByRole('columnheader', { name: 'Variance', exact: true })).toBeVisible();
    await expect(varianceCell()).toHaveAttribute('data-sign', 'positive');
    const varMid = parseMoney(await varianceCell().textContent());
    expect(varMid).toBeGreaterThan(0);

    await pageLink('Commercial plan', 'Assumptions');
    await root.getByLabel('Recurring price').fill('19.35');
    await root.getByLabel('Recurring price').press('Tab');
    await pageLink('Commercial plan', 'Volume and revenue');
    expect(await readNarrativeBillings()).toBeLessThan(recBase);
    await expect(varianceCell()).toHaveAttribute('data-sign', 'negative');
    expect(parseMoney(await varianceCell().textContent())).toBeLessThan(0);

    await pageLink('Commercial plan', 'Assumptions');
    await root.getByLabel('Recurring price').fill('54');
    await root.getByLabel('Recurring price').press('Tab');
    await root.getByRole('button', { name: 'Save scenario' }).click();
    await expect(root.getByRole('status')).toContainText('Saved scenario revision 1');
    await pageLink('Commercial plan', 'Volume and revenue');
    expect(await readNarrativeBillings()).toBeGreaterThan(recMid);
    await expect(cell('Subscription billings')).not.toHaveText(baseline);
    expect(parseMoney(await varianceCell().textContent())).toBeGreaterThan(varMid);
    await ensureSettings(true);
    await choose('Compare scenario', 'None');
    await ensureSettings(false);
    await choose('Scenario', 'Example plan');
    await expect(cell('Subscription billings')).toHaveText(baseline);
    await choose('Period grouping', 'Quarterly');
    await expect(root.getByRole('columnheader').nth(1)).toContainText('Q');
    await pageLink('Growth', 'Unit economics');
    const slider = root.getByRole('slider', { name: 'Recurring price' });
    const initial = await root.getByText(/Estimated lifetime value \/ acquisition cost/).textContent();
    await slider.focus();
    await slider.press('ArrowRight');
    await expect(root.getByText(/Estimated lifetime value \/ acquisition cost/)).not.toHaveText(initial);
    await pageLink('Decisions', 'Driver sensitivity');
    await expect(root.getByRole('listitem')).toHaveCount(6);
    await pageLink('Commercial plan', 'Financial statements');
    await expect(root.getByRole('rowheader', { name: 'Total assets' })).toBeVisible();
    if (screenshot) await page.screenshot({ path: screenshot });
    await pageLink('Source files', 'Model sources');
    await expect(root.getByText('Calculation workbook', { exact: true }).first()).toBeVisible();
    const query = root.getByRole('searchbox', { name: 'Filter pages and files' });
    await query.fill('Offer assumptions');
    await nav.getByRole('treeitem', { name: 'Service membership', exact: true }).click();
    await expect(root.getByRole('button', { name: 'Download source JSON' })).toBeVisible();
    await query.fill('');
    await pageLink('Growth', 'Subscriber retention');
    await expect(root.getByRole('heading', { name: 'Acquisition cohorts' })).toBeVisible();
    await pageLink('Operations', 'Expense requests');
    await root.getByLabel('Expense description').fill('Workshop supplies');
    await root.getByLabel('Requested amount').fill('22');
    await root.getByLabel('Expense date').fill(period + '-03');
    await root.getByRole('button', { name: 'Record request' }).click();
    await root.getByRole('button', { name: 'Mark reviewed · Workshop supplies' }).click();
    await expect(root.getByRole('cell', { name: 'Reviewed', exact: true })).toBeVisible();
    await pageLink('Decisions', 'Scenario comparison');
    await expect(root.getByText('Difference', { exact: true }).first()).toBeVisible();
    await pageLink('Commercial plan', 'Plan and settlements');
    const start = Date.parse(period + '-01T00:00:00Z'), end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);
    const receipt = { ok: true, startInclusiveMs: start, endExclusiveMs: +end, currencyFilter: 'USD', totalsByCurrency: {}, lineCount: 0, lines: [], summedMarkupMinor: 0 };
    await root.getByLabel('Revenue period JSON').setInputFiles({ name: 'recorded-period.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(receipt)) });
    await expect(root.getByText('recorded-period.json · 0 settlement lines · USD')).toBeVisible();
    for (const [section, leaf] of [
      ['Growth', 'Subscriber dashboard'], ['Growth', 'Acquisition funnel'], ['Operations', 'Staffing schedule'],
      ['Operations', 'Budget timeline'], ['Operations', 'Operating budget'], ['Operations', 'Tool spending'],
      ['Operations', 'Balance checks'], ['Decisions', 'Profitability and runway'], ['Commercial plan', 'Offer mapping'],
      ['Reporting', 'Brand notes'], ['Reporting', 'Message draft'], ['Reporting', 'Management brief'], ['Reporting', 'Board packet'],
    ]) await pageLink(section, leaf);
    const file = page.waitForEvent('download');
    await root.getByRole('button', { name: 'Download board-packet.txt' }).click();
    expect((await file).suggestedFilename()).toBe('board-packet.txt');
    await pageLink('Source files', 'Model sources');
    await page.getByText('Offline access is ready.', { exact: false }).waitFor({ state: 'attached' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(root.getByRole('heading', { name: 'Model sources' })).toBeVisible();
    await pageLink('Commercial plan', 'Assumptions');
    await choose('Scenario', 'Example plan copy');
    await expect(root.getByLabel('Recurring price')).toHaveValue('54');
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/, '-mobile.png') });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) {
      throw Error('Mobile planning page overflows the viewport');
    }
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}

/** Owner path: confirm entries, compare them with the plan, reverse one, then add the totals again. */
export async function checkJournalPlanLink({ browser, url, screenshot }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    // Stand-in for a browser with agent tools, to prove the journal shares nothing until the owner allows it.
    await context.addInitScript(() => {
      const tools = new Map();
      Object.defineProperty(document, 'modelContext', { value: {
        registerTool: async (tool, { signal }) => { tools.set(tool.name, tool); signal.addEventListener('abort', () => tools.delete(tool.name)); },
        unregisterTool: name => tools.delete(name), tools } });
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url + '#vendor-merchant-close');
    const journal = page.locator('#merchant-journal-root'), planning = page.locator('#planning-root');
    // The plan starts in the current UTC month, so the journal uses the same zone here.
    await journal.getByLabel('Business time zone (IANA)').fill('UTC');
    await journal.getByRole('button', { name: 'Default currency for reference' }).click();
    await page.getByRole('menuitemradio', { name: 'USD', exact: true }).click();
    await journal.getByRole('button', { name: 'Save business settings' }).click();
    await expect(journal.getByRole('status')).toContainText('Business settings saved');
    await journal.getByLabel('Typed note').fill('sale USD 8.50 x 3 lunch sets\nsale USD 100 catering\nexpense USD 6.40 packaging');
    await journal.getByRole('button', { name: 'Create draft for review' }).click();
    await journal.getByRole('button', { name: 'Review selected lines' }).click();
    await journal.getByRole('button', { name: 'Confirm selected entries' }).click();
    await expect(journal.getByRole('status')).toContainText('Confirmed 3 entries');

    const shared = () => page.evaluate(() => document.modelContext.tools.has('commerce.journal.summary'));
    expect(await shared()).toBe(false);
    await journal.locator('summary').filter({ hasText: 'Browser agents' }).click();
    await journal.getByLabel('Let browser agents read daily totals while this page is open').check();
    await expect(journal.getByRole('status')).toContainText('can read daily totals');
    const summary = await page.evaluate(() => document.modelContext.tools.get('commerce.journal.summary').execute({}));
    expect(summary.days[0].currencies[0]).toMatchObject({ currency: 'USD', salesMinor: 12550, expensesMinor: 640 });
    expect(JSON.stringify(summary)).not.toContain('catering');
    await journal.locator('summary').filter({ hasText: 'Accounting review' }).click();
    await journal.getByRole('button', { name: 'Preview accounting review' }).click();
    await expect(journal.getByText(/USD · 3 lines across 1 recorded day/)).toBeVisible();
    for (const [kind, suffix] of [['workbook', '.xlsx'], ['tables', '.zip']]) {
      const pending = page.waitForEvent('download');
      await journal.getByRole('button', { name: 'Download review ' + kind }).click();
      const file = await pending;
      expect(file.suggestedFilename().endsWith(suffix)).toBe(true);
      const bytes = await readFile(await file.path());
      expect(bytes.toString('utf8')).not.toMatch(/catering|lunch sets|packaging/);
      expect(readStoreZipEntries(bytes).size).toBeGreaterThan(1);
    }
    await journal.getByRole('button', { name: 'Discard preview' }).click();
    await expect(journal.getByRole('button', { name: 'Download review workbook' })).toHaveCount(0);

    const table = planning.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Journal', exact: true }) });
    const forecast = () => planning.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Reported settlements' }) }).textContent();
    await journal.getByRole('link', { name: 'Compare with the plan' }).click();
    await expect(planning.getByRole('heading', { name: 'Plan and settlements', exact: true })).toBeVisible();
    await expect(table).toHaveCount(0);
    expect(await shared()).toBe(false);
    const before = await forecast();
    await planning.getByRole('button', { name: 'Add journal totals' }).click();
    await expect(table).toContainText('$125.50');
    await expect(table).toContainText('$6.40');
    // The recorded figures must be readable on a phone without scrolling the table sideways.
    const figure = await table.getByRole('cell', { name: '$125.50', exact: true }).boundingBox();
    expect(figure.x + figure.width).toBeLessThanOrEqual(390);
    await expect(planning.getByText('The forecast is unchanged.', { exact: false })).toBeVisible();
    expect(await forecast()).toBe(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (screenshot) await page.screenshot({ path: screenshot, fullPage: true });

    await page.goto(url + '#vendor-merchant-close');
    await journal.locator('.merchant-journal-entry').filter({ hasText: 'catering' }).getByRole('button', { name: 'Reverse' }).click();
    const dialog = journal.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('Entered twice');
    await dialog.getByRole('button', { name: 'Review reversal' }).click();
    await dialog.getByRole('button', { name: 'Confirm reversal' }).click();
    await expect(journal.getByRole('status')).toContainText('Reversal recorded');
    await journal.getByRole('link', { name: 'Compare with the plan' }).click();
    await planning.getByRole('button', { name: 'Add journal totals' }).click();
    await expect(table).toContainText('$25.50');
    await expect(table).not.toContainText('$125.50');
    expect(errors).toEqual([]);
  } finally { await context.close(); }
}
