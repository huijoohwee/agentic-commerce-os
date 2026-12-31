import { prepareViewStylesheet } from './workspace-view-styles.js';
import { CURRENCY_SCALE, JOURNAL_LIMITS, JOURNAL_SUMMARY_TOOL, amountToMinor, cancelDraft, commitReversal, confirmDraft, createDraft,
  exportJournal, getTodaySnapshot, prepareConfirmation, prepareReversal, readJournalSummary, saveDailyClose, saveSettings, updateDraft } from './merchant-journal-core.mjs';

const styles = prepareViewStylesheet(new URL('./merchant-journal.css', import.meta.url).href);
const currencies = Object.keys(CURRENCY_SCALE);
const element = (tag, text = '', className = '') => {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
};
const field = (labelText, control) => {
  const label = element('label', labelText, 'merchant-journal-field');
  label.append(control);
  return label;
};
const action = (text, handler, secondary = false) => {
  const button = element('button', text, secondary ? 'secondary' : '');
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
};
function moneyText(minor, currency) {
  const scale = CURRENCY_SCALE[currency];
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: scale, maximumFractionDigits: scale })
    .format(minor / (10 ** scale));
}
function amountInputValue(minor, currency) {
  const scale = CURRENCY_SCALE[currency], factor = 10 ** scale;
  if (!scale) return String(minor);
  return Math.floor(minor / factor) + '.' + String(minor % factor).padStart(scale, '0');
}
function currencySelect(value) {
  const select = element('select');
  for (const currency of currencies) {
    const option = element('option', currency); option.value = currency; option.selected = currency === value; select.append(option);
  }
  return select;
}
function moneySummary(parent, summary) {
  if (!summary.currencies.length) {
    parent.append(element('p', 'No confirmed transactions are recorded for this business date. This is not a verified zero.', 'merchant-journal-empty'));
    return;
  }
  const grid = element('div', '', 'merchant-journal-totals');
  for (const total of summary.currencies) {
    const card = element('article', '', 'merchant-journal-total');
    card.append(element('p', total.currency + ' · recorded result', 'merchant-journal-eyebrow'));
    const list = element('dl');
    for (const [label, amount] of [['Sales', total.salesMinor], ['Expenses', total.expensesMinor], ['Recorded profit', total.profitMinor]]) {
      list.append(element('dt', label), element('dd', moneyText(amount, total.currency)));
    }
    card.append(list);
    const count = total.salesCount + total.expensesCount;
    card.append(element('p', count + ' confirmed line' + (count === 1 ? '' : 's') + (total.marginPercent === null ? '' : ' · ' + total.marginPercent.toFixed(1) + '% margin'), 'merchant-journal-footnote'));
    grid.append(card);
  }
  parent.append(grid);
}
function download({ name, bytes, type }) {
  const url = URL.createObjectURL(new Blob([bytes], { type })), link = element('a');
  link.href = url; link.download = name;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
}
async function downloadBackup() {
  const data = await exportJournal();
  download({ bytes: JSON.stringify(data, null, 2), type: 'application/json',
    name: 'commerce-merchant-journal-' + new Date().toISOString().slice(0, 10) + '.json' });
}

function accountingPanel({ settings, summary, todayDate }) {
  const panel = element('details', '', 'merchant-journal-settings'), form = element('div', '', 'merchant-journal-settings-form');
  const month = element('input'), currency = currencySelect(settings.defaultCurrency || summary.currencies[0]?.currency);
  month.type = 'month'; month.max = todayDate.slice(0, 7); month.value = summary.businessDate.slice(0, 7);
  if (!settings.defaultCurrency && !summary.currencies.length) currency.selectedIndex = -1;
  const output = element('div'), controls = element('div', '', 'merchant-journal-date-actions');
  output.setAttribute('aria-live', 'polite');
  let generation = 0;
  const clear = () => { generation++; output.replaceChildren(); controls.replaceChildren(); };
  for (const control of [month, currency]) {
    control.addEventListener('change', clear);
    control.addEventListener('input', clear);
  }
  panel.addEventListener('toggle', () => { if (!panel.open) clear(); });
  const preview = action('Preview accounting review', async () => {
    clear();
    const current = generation;
    const fresh = () => current === generation && panel.isConnected && panel.open;
    const showError = error => {
      if (fresh()) { clear(); output.textContent = error.message; }
    };
    try {
      const { previewAccountingReview } = await import('./accounting-review.mjs');
      const review = await previewAccountingReview({ month: month.value, currency: currency.value });
      if (!fresh()) return;
      const p = review.preview, money = n => moneyText(n, p.currency);
      output.append(element('strong', p.merchant + ' · ' + p.from + ' to ' + p.through + ' · ' + p.zone),
        element('p', p.currency + ' · ' + p.lines + (p.lines === 1 ? ' line' : ' lines') + ' across ' + p.recordedDays + (p.recordedDays === 1 ? ' recorded day' : ' recorded days') + ' · revision ' + p.revision),
        element('p', 'Sales ' + money(p.sales) + ' less expenses ' + money(p.expenses) + ' = ' + money(p.difference)),
        element('p', p.pending + ' pending · ' + p.reversed + ' reversed · ' + p.closes + ' saved closes including ' + p.amendments + ' amendments'),
        element('p', p.basis + ' ' + p.withheld, 'merchant-journal-footnote'));
      const save = kind => async () => {
        try {
          const file = await review.download(kind);
          if (fresh()) download(file);
        } catch (error) { showError(error); }
      };
      controls.append(action('Download review workbook', save('xlsx')),
        action('Download review tables', save('zip'), true), action('Discard preview', clear, true));
    } catch (error) { showError(error); }
  });
  panel.append(element('summary', 'Accounting review'), form);
  form.append(element('p', 'Create a separate copy for a trusted reviewer. Nothing is sent. Only share the copy you select.'),
    field('Review month', month), field('Review currency', currency), preview, output, controls);
  return panel;
}
function lineEditor(item, index, locked) {
  const set = element('fieldset', '', 'merchant-journal-line');
  set.append(element('legend', 'Line ' + (index + 1) + (locked ? ' · confirmed' : '')));
  const kind = element('select');
  for (const value of ['sale', 'expense']) { const option = element('option', value === 'sale' ? 'Sale' : 'Expense'); option.value = value; option.selected = item.kind === value; kind.append(option); }
  const currency = currencySelect(item.currency), amount = element('input'), quantity = element('input'), description = element('input');
  amount.type = 'text'; amount.inputMode = 'decimal'; amount.maxLength = 24; amount.required = true; amount.value = amountInputValue(item.unitMinor, item.currency); amount.setAttribute('aria-label', 'Unit amount');
  quantity.type = 'number'; quantity.inputMode = 'numeric'; quantity.min = '1'; quantity.max = String(JOURNAL_LIMITS.quantity); quantity.step = '1'; quantity.required = true; quantity.value = String(item.quantity); quantity.setAttribute('aria-label', 'Quantity');
  description.type = 'text'; description.maxLength = JOURNAL_LIMITS.description; description.required = true; description.value = item.description; description.setAttribute('aria-label', 'Description');
  for (const control of [kind, currency, amount, quantity, description]) control.disabled = locked;
  set.append(field('Kind', kind), field('Currency', currency), field('Unit amount', amount), field('Quantity', quantity), field('Description', description));
  const total = element('p', 'Line total · ' + moneyText(item.amountMinor, item.currency), 'merchant-journal-line-total');
  set.append(total);
  const refreshTotal = () => {
    try {
      const unitMinor = amountToMinor(amount.value, currency.value), count = Number(quantity.value), lineTotal = unitMinor * count;
      if (!Number.isSafeInteger(count) || count < 1 || count > JOURNAL_LIMITS.quantity || !Number.isSafeInteger(lineTotal) || lineTotal > JOURNAL_LIMITS.amountMinor) throw Error();
      total.textContent = 'Line total · ' + moneyText(lineTotal, currency.value);
    } catch { total.textContent = 'Line total · check amount and quantity'; }
  };
  for (const control of [currency, amount, quantity]) { control.addEventListener('input', refreshTotal); control.addEventListener('change', refreshTotal); }
  return { set, values: () => ({ id: item.id, kind: kind.value, currency: currency.value, unitMinor: amountToMinor(amount.value, currency.value), quantity: Number(quantity.value), description: description.value }) };
}
function receiptLine(receipt) {
  const row = element('p', 'Receipt ' + receipt.id.slice(0, 8) + ' · ' + new Date(receipt.createdAt).toLocaleString(), 'merchant-journal-receipt');
  return row;
}

// Browser agents get totals only, only after the owner allows it, and only while this page is open.
let agentAccess = null;
function setAgentAccess(allowed) {
  if (agentAccess) { agentAccess.abort(); agentAccess = null; document.modelContext?.unregisterTool?.(JOURNAL_SUMMARY_TOOL.name); }
  if (!allowed || !document.modelContext?.registerTool) return Promise.resolve();
  const access = agentAccess = new AbortController();
  return Promise.resolve(document.modelContext.registerTool({ ...JOURNAL_SUMMARY_TOOL,
    annotations: { readOnlyHint: true, untrustedContentHint: false, consequentialHint: false },
    execute: async args => readJournalSummary(await exportJournal(), args ?? {}),
  }, { signal: access.signal })).catch(error => { if (agentAccess === access) agentAccess = null; throw error; });
}
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#vendor-merchant-close')) void setAgentAccess(false); });
window.addEventListener('pagehide', () => { void setAgentAccess(false); });

export async function openMerchantJournal(host) {
  if (!(host instanceof HTMLElement)) throw Error('merchant_journal_mount_missing');
  await styles();
  let noteText = '', statusText = '', statusError = false, selectedDate = '', approvals = new Map();

  async function render() {
    let snapshot;
    try { snapshot = await getTodaySnapshot(selectedDate || undefined); selectedDate = snapshot.summary.businessDate; }
    catch (error) {
      host.replaceChildren(element('p', error.message || 'Journal storage is unavailable.', 'merchant-journal-error'));
      return;
    }
    const { settings, summary } = snapshot, page = element('section', '', 'merchant-journal');
    const header = element('header', '', 'merchant-journal-header');
    const heading = element('div');
    heading.append(element('p', 'LOCAL · PRIVATE TO THIS BROWSER', 'merchant-journal-eyebrow'), element('h1', 'Record & today'),
      element('p', 'Review each sale or expense before it changes your recorded result.', 'merchant-journal-intro'));
    const exportButton = action('Download private backup', async () => {
      try { await downloadBackup(); statusText = 'Backup downloaded. Keep it private.'; statusError = false; await render(); }
      catch (error) { statusText = error.message; statusError = true; await render(); }
    }, true);
    header.append(heading, exportButton); page.append(header);

    const status = element('p', statusText, statusError ? 'merchant-journal-status is-error' : 'merchant-journal-status');
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); page.append(status);

    const settingsPanel = element('details', '', 'merchant-journal-settings');
    settingsPanel.open = !settings.settingsConfirmed;
    settingsPanel.append(element('summary', 'Business day settings'));
    const settingsForm = element('form', '', 'merchant-journal-settings-form');
    const timeZone = element('input'); timeZone.type = 'text'; timeZone.maxLength = 80; timeZone.required = true; timeZone.value = settings.businessTimeZone; timeZone.autocomplete = 'off';
    timeZone.setAttribute('aria-describedby', 'merchant-timezone-help');
    const defaultCurrency = element('select');
    const emptyCurrency = element('option', 'Choose a currency'); emptyCurrency.value = ''; emptyCurrency.selected = !settings.defaultCurrency; defaultCurrency.append(emptyCurrency);
    for (const value of currencies) { const option = element('option', value); option.value = value; option.selected = settings.defaultCurrency === value; defaultCurrency.append(option); }
    settingsForm.append(field('Business time zone (IANA)', timeZone), field('Default currency for reference', defaultCurrency));
    settingsForm.append(element('p', 'Suggested from this device. The note still names the currency for every line.', 'merchant-journal-footnote'));
    const saveSettingsButton = element('button', 'Save business settings'); saveSettingsButton.type = 'submit'; settingsForm.append(saveSettingsButton);
    settingsForm.addEventListener('submit', async event => {
      event.preventDefault(); saveSettingsButton.disabled = true;
      try { await saveSettings({ businessTimeZone: timeZone.value.trim(), defaultCurrency: defaultCurrency.value }); statusText = 'Business settings saved on this device.'; statusError = false; }
      catch (error) { statusText = error.message; statusError = true; }
      await render();
    });
    const timeZoneHelp = element('p', 'Business dates use this zone. Changing it affects future entries; existing dates retain their recorded zone.', 'merchant-journal-footnote');
    timeZoneHelp.id = 'merchant-timezone-help'; settingsForm.append(timeZoneHelp); settingsPanel.append(settingsForm); page.append(settingsPanel);

    const today = element('section', '', 'merchant-journal-today panel');
    const todayHeader = element('header', '', 'merchant-journal-section-heading');
    todayHeader.append(element('div', '', 'merchant-journal-title-block'));
    todayHeader.firstElementChild.append(element('p', summary.businessTimeZone, 'merchant-journal-eyebrow'), element('h2', 'Daily result · ' + summary.businessDate));
    const datePicker = element('input'); datePicker.type = 'date'; datePicker.required = true; datePicker.value = summary.businessDate; datePicker.max = snapshot.todayDate;
    datePicker.addEventListener('change', () => { if (datePicker.value) { selectedDate = datePicker.value; void render(); } });
    const dateActions = element('div', '', 'merchant-journal-date-actions');
    dateActions.append(field('Business date', datePicker), action('Today', async () => { selectedDate = ''; await render(); }, true));
    const saveClose = action('Save daily close', async () => {
      try { const close = await saveDailyClose(summary.businessDate); statusText = 'Saved close for ' + close.businessDate + ' · revision ' + close.journalRevision + (close.amended ? ' · amended' : ''); statusError = false; }
      catch (error) { statusText = error.message; statusError = true; }
      await render();
    });
    saveClose.disabled = !summary.entries.length;
    todayHeader.append(dateActions, saveClose); today.append(todayHeader);
    if (summary.pendingCount) today.append(element('p', summary.pendingCount + ' line' + (summary.pendingCount === 1 ? '' : 's') + ' awaiting review. The shown result excludes them.', 'merchant-journal-warning'));
    moneySummary(today, summary);
    today.append(element('p', 'Recorded transactions only. Inventory costs, fees, taxes and unrecorded items may be missing. This device has no cross-device sync.', 'merchant-journal-footnote'));
    const savedCloses = snapshot.closes.filter(close => close.businessDate === summary.businessDate).sort((a, b) => b.journalRevision - a.journalRevision);
    if (savedCloses.length) today.append(element('p', 'Latest saved close · revision ' + savedCloses[0].journalRevision + (savedCloses[0].amended ? ' · amended' : ''), 'merchant-journal-receipt'));
    const compare = element('a', 'Compare with the plan'); compare.href = '#vendor-planning?page=actuals'; today.append(compare);
    page.append(today, accountingPanel(snapshot));

    const agents = element('details', '', 'merchant-journal-settings'), allow = element('input'), supported = Boolean(document.modelContext?.registerTool);
    agents.append(element('summary', 'Browser agents'));
    allow.type = 'checkbox'; allow.checked = Boolean(agentAccess); allow.disabled = !supported; agents.open = allow.checked;
    allow.addEventListener('change', async () => {
      try { await setAgentAccess(allow.checked); statusText = allow.checked ? 'Browser agents can read daily totals while this page is open.' : 'Browser agents can no longer read this journal.'; statusError = false; }
      catch { statusText = 'This browser refused the agent tool. Nothing was shared.'; statusError = true; }
      await render();
    });
    agents.append(field('Let browser agents read daily totals while this page is open', allow),
      element('p', supported ? 'They get totals by date and currency, never your notes or descriptions. The agent’s provider may receive them. Monthly totals you add to a plan are shared with agents on the planning page.' : 'This browser does not support agent tools.', 'merchant-journal-footnote'));
    page.append(agents);

    const notePanel = element('section', '', 'merchant-journal-note panel');
    notePanel.append(element('h2', 'Record a note'));
    const noteForm = element('form');
    const note = element('textarea'); note.id = 'merchant-note-input'; note.rows = 4; note.maxLength = JOURNAL_LIMITS.noteBytes; note.required = true; note.value = noteText;
    note.setAttribute('aria-describedby', 'merchant-note-help');
    noteForm.append(field('Typed note', note));
    const help = element('p', 'One explicit line per item. Example: sale SGD 8.50 x 3 lunch sets · expense SGD 6,40 packaging. Use sale or expense, currency, amount, optional x quantity, and description. Comma or period decimals are accepted; digit grouping is refused.', 'merchant-journal-footnote');
    help.id = 'merchant-note-help'; noteForm.append(help);
    const createButton = element('button', 'Create draft for review'); createButton.type = 'submit'; noteForm.append(createButton);
    note.addEventListener('input', () => { noteText = note.value; });
    noteForm.addEventListener('submit', async event => {
      event.preventDefault(); noteText = note.value; createButton.disabled = true;
      try { await createDraft(noteText); noteText = ''; statusText = 'Draft created. Check every line before confirming.'; statusError = false; approvals.clear(); }
      catch (error) { statusText = error.message; statusError = true; }
      await render();
    });
    notePanel.append(noteForm); page.append(notePanel);

    const draftsPanel = element('section', '', 'merchant-journal-drafts');
    draftsPanel.append(element('h2', 'Drafts and receipts'));
    const drafts = snapshot.drafts;
    if (!drafts.length) draftsPanel.append(element('p', 'No drafts yet. A note never changes totals until you confirm its reviewed lines.', 'merchant-journal-empty'));
    for (const draft of drafts) draftsPanel.append(renderDraft(draft, snapshot.receipts, snapshot.todayDate));
    page.append(draftsPanel);
    const entriesPanel = element('section', '', 'merchant-journal-entries panel');
    entriesPanel.append(element('h2', 'Entries · ' + summary.businessDate));
    const reversals = new Map(snapshot.summary.reversals.map(row => [row.entryId, row]));
    if (!summary.entries.length) entriesPanel.append(element('p', 'No confirmed entries for this business date.', 'merchant-journal-empty'));
    for (const entry of summary.entries) entriesPanel.append(renderEntry(entry, reversals));
    page.append(entriesPanel);
    host.replaceChildren(page);
  }

  function renderDraft(draft, receipts, todayDate) {
    const card = element('article', '', 'merchant-journal-draft-card'), approval = approvals.get(draft.id);
    const head = element('header', '', 'merchant-journal-draft-header');
    head.append(element('div', '', 'merchant-journal-title-block'));
    head.firstElementChild.append(element('h3', draft.status === 'pending' ? 'Pending review' : draft.status === 'confirmed' ? 'Confirmed' : 'Cancelled'),
      element('p', 'Business date ' + draft.businessDate + ' · revision ' + draft.revision, 'merchant-journal-footnote'));
    card.append(head);
    const original = element('details'); original.append(element('summary', 'Original note')); original.append(element('pre', draft.rawText)); card.append(original);
    const form = element('form', '', 'merchant-journal-line-form'), lineViews = [];
    const confirmed = new Set(draft.confirmedItemIds);
    const businessDate = element('input'); businessDate.type = 'date'; businessDate.value = draft.businessDate; businessDate.max = todayDate; businessDate.required = true;
    businessDate.disabled = draft.status !== 'pending' || confirmed.size > 0 || Boolean(approval);
    form.append(field('Business date · ' + draft.businessTimeZone, businessDate));
    draft.items.forEach((item, index) => {
      const line = lineEditor(item, index, confirmed.has(item.id) || Boolean(approval));
      if (!confirmed.has(item.id) && draft.status === 'pending') {
        const checkbox = element('input'); checkbox.type = 'checkbox'; checkbox.checked = true; checkbox.value = item.id; checkbox.disabled = Boolean(approval);
        checkbox.setAttribute('aria-label', 'Select line ' + (index + 1) + ' for confirmation');
        line.set.append(field('Include in this confirmation', checkbox)); line.checkbox = checkbox;
      }
      lineViews.push(line); form.append(line.set);
    });
    if (draft.status === 'pending') {
      if (!approval) {
        const saveEdits = element('button', 'Save corrections'); saveEdits.type = 'button';
        saveEdits.addEventListener('click', async () => {
          try {
            await updateDraft(draft.id, draft.revision, lineViews.map(line => line.values()), businessDate.value);
            approvals.delete(draft.id); statusText = 'Corrections saved. Review the updated revision.'; statusError = false;
          } catch (error) { statusText = error.message; statusError = true; }
          await render();
        });
        const review = element('button', 'Review selected lines'); review.type = 'button'; review.className = 'secondary';
        review.addEventListener('click', async () => {
          try {
            const selected = lineViews.filter(line => line.checkbox?.checked).map(line => line.checkbox.value);
            if (!selected.length) throw Error('Select one or more pending lines to review.');
            await updateDraft(draft.id, draft.revision, lineViews.map(line => line.values()), businessDate.value);
            approvals.set(draft.id, await prepareConfirmation(draft.id, selected));
            statusText = 'Corrections saved. Review the exact lines below, then confirm.'; statusError = false;
          } catch (error) { statusText = error.message; statusError = true; }
          await render();
        });
        form.append(saveEdits, review);
      } else {
        const selected = new Set(approval.selectedItemIds), approvedLines = draft.items.filter(item => selected.has(item.id));
        const panel = element('section', '', 'merchant-journal-approval'); panel.append(element('h4', 'Confirm these exact entries'));
        panel.append(element('p', 'Business date · ' + draft.businessDate + ' · ' + draft.businessTimeZone, 'merchant-journal-footnote'));
        for (const item of approvedLines) panel.append(element('p', (item.kind === 'sale' ? 'Sale' : 'Expense') + ' · ' + item.quantity + ' × ' + item.description + ' · ' + moneyText(item.amountMinor, item.currency)));
        panel.append(element('p', 'Digest ' + approval.digest.slice(0, 16) + '… · expires in five minutes', 'merchant-journal-footnote'));
        const confirm = action('Confirm selected entries', async () => {
          try { const receipt = await confirmDraft(approval); approvals.delete(draft.id); statusText = 'Confirmed ' + receipt.entryIds.length + ' entr' + (receipt.entryIds.length === 1 ? 'y' : 'ies') + '. Receipt ' + receipt.id.slice(0, 8) + '.'; statusError = false; }
          catch (error) { approvals.delete(draft.id); statusText = error.message; statusError = true; }
          await render();
        });
        panel.append(confirm, action('Edit draft instead', async () => { approvals.delete(draft.id); await render(); }, true));
        form.append(panel);
      }
      form.append(action('Cancel pending draft', async () => {
        try { await cancelDraft(draft.id, draft.revision); approvals.delete(draft.id); statusText = 'Pending lines cancelled. Confirmed entries were retained.'; statusError = false; }
        catch (error) { statusText = error.message; statusError = true; }
        await render();
      }, true));
      card.append(form);
    }
    if (draft.status !== 'pending') card.append(element('p', 'Business date · ' + draft.businessDate + ' · ' + draft.businessTimeZone, 'merchant-journal-footnote'));
    for (const receipt of receipts.filter(row => row.draftId === draft.id)) card.append(receiptLine(receipt));
    return card;
  }

  function renderEntry(entry, reversals) {
    const card = element('article', '', 'merchant-journal-entry'), head = element('div', '', 'merchant-journal-entry-head');
    if (entry.kind === 'reversal') {
      head.append(element('div', '', 'merchant-journal-title-block'));
      head.firstElementChild.append(element('strong', 'Reversal · ' + entry.businessDate), element('p', entry.reason, 'merchant-journal-footnote'));
      head.append(element('strong', '−' + moneyText(entry.amountMinor, entry.currency)));
    } else {
      const reversal = reversals.get(entry.id);
      head.append(element('div', '', 'merchant-journal-title-block'));
      head.firstElementChild.append(element('strong', entry.description), element('p', (entry.kind === 'sale' ? 'Sale' : 'Expense') + ' · ' + entry.quantity + ' × ' + moneyText(entry.unitMinor, entry.currency) + (reversal ? ' · reversed' : ''), 'merchant-journal-footnote'));
      head.append(element('strong', moneyText(entry.amountMinor, entry.currency)));
      if (!reversal) head.append(action('Reverse', () => openReversal(entry)));
    }
    card.append(head);
    card.append(element('p', 'Receipt ' + entry.receiptId.slice(0, 8) + ' · ' + new Date(entry.postedAt).toLocaleString(), 'merchant-journal-receipt'));
    return card;
  }

  function openReversal(entry) {
    const dialog = element('dialog', '', 'merchant-journal-dialog'), form = element('form'), reason = element('textarea'), detail = element('p');
    const close = action('Cancel', () => dialog.close(), true), submit = element('button', 'Review reversal'); submit.type = 'submit';
    reason.rows = 3; reason.maxLength = JOURNAL_LIMITS.description; reason.required = true;
    form.append(element('h2', 'Reverse confirmed entry'), field('Reason', reason),
      element('p', 'This appends a reversal and revises the close for ' + entry.businessDate + '.', 'merchant-journal-footnote'), detail, close, submit);
    let approval = null;
    form.addEventListener('submit', async event => {
      event.preventDefault(); submit.disabled = true;
      try {
        if (!approval) {
          approval = await prepareReversal(entry.id, reason.value);
          reason.disabled = true; detail.textContent = 'Review ' + (entry.kind === 'sale' ? 'sale' : 'expense') + ' of ' + moneyText(entry.amountMinor, entry.currency) + ' for ' + entry.businessDate + '. Confirm to append one reversal.';
          submit.textContent = 'Confirm reversal'; submit.disabled = false; return;
        }
        const receipt = await commitReversal(approval); dialog.close(); statusText = 'Reversal recorded. Receipt ' + receipt.id.slice(0, 8) + '.'; statusError = false; await render();
      } catch (error) { statusText = error.message; statusError = true; submit.disabled = false; }
    });
    dialog.append(form); host.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    reason.focus();
  }

  try { await render(); }
  catch (error) { host.replaceChildren(element('p', error.message || 'Could not open the merchant journal.', 'merchant-journal-error')); }
}
