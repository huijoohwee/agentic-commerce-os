/** Local-first merchant journal. Confirmation and close records are owned by Commerce. */
import { CURRENCIES } from './schema.mjs';
export const JOURNAL_SCHEMA = 'commerce/merchant-journal/v1';
/** The currencies this journal accepts. Their decimal places come from the shared Sheets table. */
const ACCEPTED = ['SGD', 'MYR', 'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'JPY'];
export const CURRENCY_SCALE = Object.freeze(Object.fromEntries(ACCEPTED.map(code => [code, CURRENCIES[code].decimals])));
export const JOURNAL_LIMITS = Object.freeze({ noteBytes: 4000, lines: 25, description: 120, quantity: 10000, amountMinor: 100_000_000_000 });
const DATABASE = 'commerce-merchant-journal-v1';
const DATABASE_VERSION = 1;
const STORES = Object.freeze(['settings', 'drafts', 'entries', 'reversals', 'receipts', 'closes']);
const SETTINGS_ID = 'merchant';

function fail(message) { throw new Error(message); }
function uuid() {
  if (!globalThis.crypto?.randomUUID) fail('Secure local IDs are unavailable in this browser.');
  return crypto.randomUUID();
}
function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || Error('Journal transaction failed.'));
    transaction.onabort = () => reject(transaction.error || Error('Journal transaction was cancelled.'));
  });
}
function openDatabase() {
  if (!globalThis.indexedDB) return Promise.reject(Error('Browser storage is unavailable. The journal was not loaded.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('settings')) database.createObjectStore('settings', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('drafts')) database.createObjectStore('drafts', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('entries')) database.createObjectStore('entries', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('reversals')) database.createObjectStore('reversals', { keyPath: 'entryId' });
      if (!database.objectStoreNames.contains('receipts')) database.createObjectStore('receipts', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('closes')) database.createObjectStore('closes', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || Error('Could not open local journal storage.'));
    request.onblocked = () => reject(Error('Close older Commerce tabs before opening the journal.'));
  });
}
function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || Error('Journal read failed.'));
  });
}
function defaultTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
  catch { return 'UTC'; }
}
function freshSettings() {
  return { id: SETTINGS_ID, schema: JOURNAL_SCHEMA, merchantId: uuid(), businessTimeZone: defaultTimeZone(), defaultCurrency: '', settingsConfirmed: false, journalRevision: 0 };
}
export async function getSettings() {
  const database = await openDatabase(), transaction = database.transaction('settings', 'readwrite'), done = transactionDone(transaction);
  const store = transaction.objectStore('settings'), request = store.get(SETTINGS_ID);
  let settings;
  request.onsuccess = () => {
    settings = request.result;
    if (!settings) { settings = freshSettings(); store.add(settings); }
  };
  try { await done; return settings; } finally { database.close(); }
}
export function businessDateAt(timestamp, timeZone) {
  if (!Number.isSafeInteger(timestamp) || timestamp < 1) fail('Use a valid transaction time.');
  let parts;
  try { parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(timestamp)); }
  catch { fail('Choose a valid IANA business time zone.'); }
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}
function assertBusinessDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) fail('Choose a valid business date.');
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) fail('Choose a valid business date.');
  return value;
}
function incrementRevision(settings) {
  if (!Number.isSafeInteger(settings.journalRevision) || settings.journalRevision >= Number.MAX_SAFE_INTEGER) fail('Journal revision limit reached. Export a backup before continuing.');
  settings.journalRevision++;
}
function assertTimeZone(value) {
  if (typeof value !== 'string' || value.length > 80) fail('Choose a valid IANA business time zone.');
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(0); }
  catch { fail('Choose a valid IANA business time zone.'); }
  return value;
}
export async function saveSettings({ businessTimeZone, defaultCurrency }) {
  assertTimeZone(businessTimeZone);
  if (!Object.hasOwn(CURRENCY_SCALE, defaultCurrency)) fail('Choose a supported default currency.');
  const database = await openDatabase(), transaction = database.transaction('settings', 'readwrite'), done = transactionDone(transaction);
  const store = transaction.objectStore('settings'), request = store.get(SETTINGS_ID);
  let result, problem;
  request.onsuccess = () => {
    try {
      result = request.result || freshSettings();
      const changed = !result.settingsConfirmed || result.businessTimeZone !== businessTimeZone || result.defaultCurrency !== defaultCurrency;
      result.businessTimeZone = businessTimeZone;
      result.defaultCurrency = defaultCurrency;
      result.settingsConfirmed = true;
      if (changed) incrementRevision(result);
      store.put(result);
    } catch (error) { problem = error; transaction.abort(); }
  };
  try { await done; if (problem) throw problem; return result; } finally { database.close(); }
}
export function amountToMinor(raw, currency) {
  const scale = CURRENCY_SCALE[currency];
  if (scale === undefined) fail('Choose a supported currency.');
  if (typeof raw !== 'string' || !/^(?:0|[1-9]\d*)(?:[.,]\d+)?$/u.test(raw.trim())) fail('Use an amount without signs or digit grouping.');
  const text = raw.trim();
  if (text.includes('.') && text.includes(',')) fail('Use one decimal separator. Remove digit grouping.');
  const parts = text.split(/[.,]/u), fraction = parts[1] || '';
  if (fraction.length > scale) fail('This currency supports at most ' + scale + ' decimal places.');
  const factor = 10 ** scale;
  const minor = Number(BigInt(parts[0]) * BigInt(factor) + BigInt((fraction + '0'.repeat(scale)).slice(0, scale) || '0'));
  if (!Number.isSafeInteger(minor) || minor < 1 || minor > JOURNAL_LIMITS.amountMinor) fail('Use a positive amount within the supported limit.');
  return minor;
}
function validateDescription(value) {
  if (typeof value !== 'string') fail('Add a description to each item.');
  const description = value.trim();
  if (!description || description.length > JOURNAL_LIMITS.description || /[\u0000-\u001f\u007f]/u.test(description)) fail('Add a description of 1–120 plain-text characters.');
  return description;
}
function normalizedItem(item) {
  if (!item || !['sale', 'expense'].includes(item.kind)) fail('Choose sale or expense for every item.');
  const quantity = Number(item.quantity), unitMinor = Number(item.unitMinor);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > JOURNAL_LIMITS.quantity) fail('Use a whole quantity from 1 to ' + JOURNAL_LIMITS.quantity + '.');
  if (!Object.hasOwn(CURRENCY_SCALE, item.currency)) fail('Choose a supported currency.');
  if (!Number.isSafeInteger(unitMinor) || unitMinor < 1 || unitMinor > JOURNAL_LIMITS.amountMinor) fail('Use a positive unit amount within the supported limit.');
  const amountMinor = unitMinor * quantity;
  if (!Number.isSafeInteger(amountMinor) || amountMinor > JOURNAL_LIMITS.amountMinor) fail('The line total exceeds the supported limit.');
  if (typeof item.id !== 'string' || !/^[0-9a-f-]{36}$/iu.test(item.id)) fail('A line item identity is invalid.');
  return { id: item.id, kind: item.kind, currency: item.currency, quantity, unitMinor, amountMinor, description: validateDescription(item.description) };
}
export function parseMerchantNote(input) {
  if (typeof input !== 'string' || new TextEncoder().encode(input).byteLength > JOURNAL_LIMITS.noteBytes) fail('Keep the note under 4,000 bytes.');
  const lines = input.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  if (!lines.length || lines.length > JOURNAL_LIMITS.lines) fail('Enter 1–25 explicit sale or expense lines.');
  return lines.map((line, index) => {
    const match = /^(sale|expense)\s+([a-z]{3})\s+((?:0|[1-9]\d*)(?:[.,]\d+)?)(?:\s+x\s*([1-9]\d*))?\s+(.+)$/iu.exec(line);
    if (!match) fail('Line ' + (index + 1) + ': use “sale SGD 8.50 x 3 lunch sets” or “expense SGD 6,40 packaging”.');
    const kind = match[1].toLowerCase(), currency = match[2].toUpperCase(), quantity = match[4] ? Number(match[4]) : 1;
    return normalizedItem({ id: uuid(), kind, currency, unitMinor: amountToMinor(match[3], currency), quantity, description: match[5] });
  });
}
function canonicalDraft(draft) {
  return { id: draft.id, merchantId: draft.merchantId, sourceId: draft.sourceId, sourceKind: draft.sourceKind, rawText: draft.rawText,
    businessDate: draft.businessDate, businessTimeZone: draft.businessTimeZone, createdAt: draft.createdAt, updatedAt: draft.updatedAt, revision: draft.revision, status: draft.status,
    confirmedItemIds: [...draft.confirmedItemIds].sort(), items: draft.items.map(item => normalizedItem(item)) };
}
const sha256 = value => digestText(JSON.stringify(value));
export async function digestText(text) {
  if (!globalThis.crypto?.subtle) fail('Digest verification is unavailable in this browser.');
  const bytes = new TextEncoder().encode(text), digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export async function createDraft(rawText) {
  const items = parseMerchantNote(rawText), settings = await getSettings(), now = Date.now();
  const draft = { id: uuid(), merchantId: settings.merchantId, sourceId: uuid(), sourceKind: 'typed', rawText, businessDate: businessDateAt(now, settings.businessTimeZone), businessTimeZone: settings.businessTimeZone,
    createdAt: now, updatedAt: now, revision: 1, status: 'pending', confirmedItemIds: [], items };
  const database = await openDatabase(), transaction = database.transaction(['settings', 'drafts'], 'readwrite'), done = transactionDone(transaction);
  const settingsStore = transaction.objectStore('settings'), request = settingsStore.get(SETTINGS_ID); let result, problem;
  request.onsuccess = () => {
    try {
      const live = request.result || settings;
      draft.businessDate = businessDateAt(now, live.businessTimeZone);
      draft.businessTimeZone = live.businessTimeZone;
      draft.merchantId = live.merchantId;
      transaction.objectStore('drafts').add(draft);
      incrementRevision(live);
      settingsStore.put(live);
      result = draft;
    } catch (error) { problem = error; transaction.abort(); }
  };
  try { await done; if (problem) throw problem; return result; } finally { database.close(); }
}
export async function updateDraft(draftId, expectedRevision, items, businessDate) {
  if (!Array.isArray(items) || !items.length || items.length > JOURNAL_LIMITS.lines) fail('A draft must contain 1–25 items.');
  const normalized = items.map(normalizedItem);
  if (new Set(normalized.map(item => item.id)).size !== normalized.length) fail('Line item identities must be unique.');
  const database = await openDatabase(), transaction = database.transaction(['drafts', 'settings'], 'readwrite'), done = transactionDone(transaction);
  const request = transaction.objectStore('drafts').get(draftId); let result, problem;
  request.onsuccess = () => {
    try {
      const draft = request.result;
      if (!draft || draft.status !== 'pending') fail('This draft is no longer editable. Refresh the journal.');
      if (draft.revision !== expectedRevision) fail('This draft changed. Refresh it before saving corrections.');
      const nextById = new Map(normalized.map(item => [item.id, item]));
      for (const id of draft.confirmedItemIds) {
        const before = draft.items.find(item => item.id === id), after = nextById.get(id);
        if (!before || !after || JSON.stringify(normalizedItem(before)) !== JSON.stringify(after)) fail('Confirmed lines are immutable. Start a separate correction or reversal.');
      }
      const nextBusinessDate = assertBusinessDate(businessDate ?? draft.businessDate);
      if (nextBusinessDate > businessDateAt(Date.now(), draft.businessTimeZone)) fail('A business date cannot be in the future.');
      if (draft.confirmedItemIds.length && nextBusinessDate !== draft.businessDate) fail('A partially confirmed draft keeps its original business date.');
      draft.businessDate = nextBusinessDate;
      draft.items = normalized; draft.revision++; draft.updatedAt = Date.now();
      transaction.objectStore('drafts').put(draft);
      const settingsRequest = transaction.objectStore('settings').get(SETTINGS_ID);
      settingsRequest.onsuccess = () => { try { const settings = settingsRequest.result; if (!settings) fail('Journal settings are missing.'); incrementRevision(settings); transaction.objectStore('settings').put(settings); } catch (error) { problem = error; transaction.abort(); } };
      result = draft;
    } catch (error) { problem = error; transaction.abort(); }
  };
  try { await done; if (problem) throw problem; return result; } finally { database.close(); }
}
export async function cancelDraft(draftId, expectedRevision) {
  const database = await openDatabase(), transaction = database.transaction(['drafts', 'settings'], 'readwrite'), done = transactionDone(transaction);
  const request = transaction.objectStore('drafts').get(draftId); let result, problem;
  request.onsuccess = () => {
    try {
      const draft = request.result;
      if (!draft || draft.status !== 'pending') fail('Only a pending draft can be cancelled.');
      if (draft.revision !== expectedRevision) fail('This draft changed. Refresh it before cancelling.');
      draft.status = 'cancelled'; draft.revision++; draft.updatedAt = Date.now();
      transaction.objectStore('drafts').put(draft);
      const settingsRequest = transaction.objectStore('settings').get(SETTINGS_ID);
      settingsRequest.onsuccess = () => { try { const settings = settingsRequest.result; if (!settings) fail('Journal settings are missing.'); incrementRevision(settings); transaction.objectStore('settings').put(settings); } catch (error) { problem = error; transaction.abort(); } };
      result = draft;
    } catch (error) { problem = error; transaction.abort(); }
  };
  try { await done; if (problem) throw problem; return result; } finally { database.close(); }
}
async function getDraft(draftId) {
  const database = await openDatabase(), transaction = database.transaction('drafts', 'readonly'), done = transactionDone(transaction);
  const request = transaction.objectStore('drafts').get(draftId);
  try { const result = await requestValue(request); await done; return result || null; } finally { database.close(); }
}
export async function prepareConfirmation(draftId, selectedItemIds) {
  if (!Array.isArray(selectedItemIds) || !selectedItemIds.length || selectedItemIds.some(id => typeof id !== 'string')) fail('Select one or more pending lines to review.');
  const uniqueIds = [...new Set(selectedItemIds)];
  if (uniqueIds.length !== selectedItemIds.length) fail('Select each pending line only once.');
  const [draft, settings] = await Promise.all([getDraft(draftId), getSettings()]);
  if (!draft || draft.status !== 'pending') fail('This draft is no longer awaiting confirmation.');
  if (draft.merchantId !== settings.merchantId) fail('This draft belongs to a different merchant.');
  if (!settings.settingsConfirmed) fail('Save the business time zone and default currency before confirming entries.');
  const pending = draft.items.filter(item => !draft.confirmedItemIds.includes(item.id)).map(item => item.id);
  const selected = uniqueIds.filter(id => pending.includes(id)).sort();
  if (!selected.length || selected.length !== uniqueIds.length) fail('Select one or more pending lines to review.');
  const fields = { action: 'confirm', merchantId: settings.merchantId, actorId: 'local-owner', draftId, revision: draft.revision,
    selectedItemIds: selected, expiresAt: Date.now() + 5 * 60_000 };
  const snapshot = { ...fields, draft: canonicalDraft(draft) };
  return { id: uuid(), ...fields, snapshot, digest: await sha256(snapshot) };
}
function checkApproval(approval, action) {
  if (!approval || approval.action !== action || typeof approval.id !== 'string' || !/^[0-9a-f-]{36}$/iu.test(approval.id)
    || !Number.isSafeInteger(approval.expiresAt)
    || !/^[a-f0-9]{64}$/u.test(approval.digest)) fail('Review expired. Start the review again.');
}
export async function confirmDraft(approval) {
  checkApproval(approval, 'confirm');
  if (!approval.snapshot || approval.snapshot.action !== approval.action || approval.snapshot.merchantId !== approval.merchantId
    || approval.snapshot.actorId !== approval.actorId || approval.snapshot.draftId !== approval.draftId
    || approval.snapshot.revision !== approval.revision || approval.snapshot.expiresAt !== approval.expiresAt
    || !Array.isArray(approval.selectedItemIds) || !Array.isArray(approval.snapshot.selectedItemIds)
    || JSON.stringify([...approval.selectedItemIds].sort()) !== JSON.stringify([...approval.snapshot.selectedItemIds].sort())
    || approval.snapshot.draft?.id !== approval.draftId || approval.snapshot.draft?.revision !== approval.revision) fail('The review scope changed. Review the draft again.');
  if (await sha256(approval.snapshot) !== approval.digest) fail('Reviewed entries changed. Review the draft again.');
  const database = await openDatabase(), transaction = database.transaction(['settings', 'drafts', 'entries', 'receipts'], 'readwrite'), done = transactionDone(transaction);
  const receipts = transaction.objectStore('receipts'), existing = receipts.get(approval.id); let result, problem;
  existing.onsuccess = () => {
    if (existing.result) { if (existing.result.digest !== approval.digest || existing.result.action !== 'confirm') { problem = Error('Confirmation key conflicts with an earlier receipt.'); transaction.abort(); } else result = existing.result; return; }
    const draftRequest = transaction.objectStore('drafts').get(approval.draftId);
    draftRequest.onsuccess = () => {
      const settingsRequest = transaction.objectStore('settings').get(SETTINGS_ID);
      settingsRequest.onsuccess = () => {
        try {
          if (approval.expiresAt <= Date.now()) fail('Review expired. Start the review again.');
          const draft = draftRequest.result, settings = settingsRequest.result;
          if (!draft || !settings || draft.merchantId !== settings.merchantId || settings.merchantId !== approval.merchantId || approval.actorId !== 'local-owner') fail('Merchant or actor scope changed. Refresh and review again.');
          if (!settings.settingsConfirmed) fail('Save business settings before confirming entries.');
          if (draft.status !== 'pending' || draft.revision !== approval.revision || JSON.stringify(canonicalDraft(draft)) !== JSON.stringify(approval.snapshot.draft)) fail('This draft changed after review. Review the current version.');
          const pending = draft.items.filter(item => !draft.confirmedItemIds.includes(item.id));
          if (!approval.selectedItemIds.length || new Set(approval.selectedItemIds).size !== approval.selectedItemIds.length
            || approval.selectedItemIds.some(id => !pending.some(item => item.id === id))) fail('A selected line is no longer pending.');
          const now = Date.now(), businessDate = draft.businessDate, selected = pending.filter(item => approval.selectedItemIds.includes(item.id));
          const entries = selected.map(item => ({ id: item.id, schema: JOURNAL_SCHEMA, merchantId: settings.merchantId, actorId: approval.actorId,
            kind: item.kind, currency: item.currency, quantity: item.quantity, unitMinor: item.unitMinor, amountMinor: item.amountMinor,
            description: item.description, businessDate, businessTimeZone: draft.businessTimeZone, occurredAt: draft.createdAt, postedAt: now,
            sourceId: draft.sourceId, sourceKind: draft.sourceKind, sourceDigest: approval.digest, receiptId: approval.id }));
          const nextConfirmed = [...new Set([...draft.confirmedItemIds, ...approval.selectedItemIds])];
          draft.confirmedItemIds = nextConfirmed; draft.status = nextConfirmed.length === draft.items.length ? 'confirmed' : 'pending';
          draft.revision++; draft.updatedAt = now;
          const receipt = { id: approval.id, schema: JOURNAL_SCHEMA, merchantId: settings.merchantId, actorId: approval.actorId, action: 'confirm',
            draftId: draft.id, draftRevision: approval.revision, digest: approval.digest, entryIds: entries.map(entry => entry.id), createdAt: now };
          for (const entry of entries) transaction.objectStore('entries').add(entry);
          transaction.objectStore('drafts').put(draft); receipts.add(receipt);
          incrementRevision(settings); transaction.objectStore('settings').put(settings);
          result = receipt;
        } catch (error) { problem = error; transaction.abort(); }
      };
    };
  };
  try { await done; if (problem) throw problem; return result; } finally { database.close(); }
}
export async function prepareReversal(entryId, reason) {
  const cleanReason = validateDescription(reason), database = await openDatabase();
  const transaction = database.transaction(['entries', 'reversals', 'settings'], 'readonly'), done = transactionDone(transaction);
  const entryRequest = transaction.objectStore('entries').get(entryId), reversalRequest = transaction.objectStore('reversals').get(entryId), settingsRequest = transaction.objectStore('settings').get(SETTINGS_ID);
  try {
    const [entry, reversal, settings] = await Promise.all([requestValue(entryRequest), requestValue(reversalRequest), requestValue(settingsRequest)]);
    await done;
    if (!entry || !settings || entry.merchantId !== settings.merchantId || !['sale', 'expense'].includes(entry.kind)) fail('Only this merchant’s confirmed sale or expense can be reversed.');
    if (reversal) fail('This entry already has a reversal.');
    const expiresAt = Date.now() + 5 * 60_000;
    const fields = { action: 'reverse', merchantId: settings.merchantId, actorId: 'local-owner', entryId, reason: cleanReason, expiresAt };
    const snapshot = { entry, ...fields };
    return { id: uuid(), ...fields, snapshot, digest: await sha256(snapshot) };
  } finally { database.close(); }
}
export async function commitReversal(approval) {
  checkApproval(approval, 'reverse');
  if (!approval.snapshot || approval.snapshot.action !== approval.action || approval.snapshot.merchantId !== approval.merchantId
    || approval.snapshot.actorId !== approval.actorId || approval.snapshot.entryId !== approval.entryId
    || approval.snapshot.reason !== approval.reason || approval.snapshot.expiresAt !== approval.expiresAt
    || approval.snapshot.entry?.id !== approval.entryId) fail('The reversal review scope changed. Review it again.');
  if (await sha256(approval.snapshot) !== approval.digest) fail('Reversal details changed. Review the reversal again.');
  const database = await openDatabase(), transaction = database.transaction(['settings', 'entries', 'reversals', 'receipts'], 'readwrite'), done = transactionDone(transaction);
  const receipts = transaction.objectStore('receipts'), existing = receipts.get(approval.id); let result, problem;
  existing.onsuccess = () => {
    if (existing.result) { if (existing.result.digest !== approval.digest || existing.result.action !== 'reverse') { problem = Error('Reversal key conflicts with an earlier receipt.'); transaction.abort(); } else result = existing.result; return; }
    const entryRequest = transaction.objectStore('entries').get(approval.entryId), reversalRequest = transaction.objectStore('reversals').get(approval.entryId), settingsRequest = transaction.objectStore('settings').get(SETTINGS_ID);
    entryRequest.onsuccess = () => reversalRequest.onsuccess = () => settingsRequest.onsuccess = () => {
      try {
        if (approval.expiresAt <= Date.now()) fail('Review expired. Start the review again.');
        const entry = entryRequest.result, priorReversal = reversalRequest.result, settings = settingsRequest.result;
        if (!entry || !settings || entry.merchantId !== settings.merchantId || priorReversal || JSON.stringify(entry) !== JSON.stringify(approval.snapshot.entry) || settings.merchantId !== approval.merchantId || approval.actorId !== 'local-owner') fail('The entry was reversed or its merchant changed. Review again.');
        const now = Date.now(), reversal = { id: uuid(), schema: JOURNAL_SCHEMA, merchantId: settings.merchantId, actorId: approval.actorId,
          kind: 'reversal', currency: entry.currency, amountMinor: entry.amountMinor, originalId: entry.id, reason: approval.reason,
          businessDate: entry.businessDate, businessTimeZone: entry.businessTimeZone, occurredAt: now, postedAt: now,
          sourceId: entry.sourceId, sourceKind: 'reversal', sourceDigest: approval.digest, receiptId: approval.id };
        const receipt = { id: approval.id, schema: JOURNAL_SCHEMA, merchantId: settings.merchantId, actorId: approval.actorId,
          action: 'reverse', originalId: entry.id, entryIds: [reversal.id], digest: approval.digest, createdAt: now };
        transaction.objectStore('entries').add(reversal);
        transaction.objectStore('reversals').add({ entryId: entry.id, reversalId: reversal.id, reason: approval.reason, createdAt: now });
        receipts.add(receipt); incrementRevision(settings); transaction.objectStore('settings').put(settings); result = receipt;
      } catch (error) { problem = error; transaction.abort(); }
    };
  };
  try { await done; if (problem) throw problem; return result; } finally { database.close(); }
}
async function readSnapshotStores() {
  const database = await openDatabase(), transaction = database.transaction(['settings', 'drafts', 'entries', 'reversals', 'receipts', 'closes'], 'readonly'), done = transactionDone(transaction);
  const requests = STORES.map(name => transaction.objectStore(name).getAll());
  try { const values = await Promise.all(requests.map(requestValue)); await done; return Object.fromEntries(STORES.map((name, index) => [name, values[index]])); }
  finally { database.close(); }
}
function summarize(settings, entries, reversals, drafts, date) {
  const reversed = new Set(reversals.map(row => row.entryId)), totals = new Map();
  const ensure = currency => { if (!totals.has(currency)) totals.set(currency, { currency, salesMinor: 0, expensesMinor: 0, salesCount: 0, expensesCount: 0 }); return totals.get(currency); };
  const dayEntries = entries.filter(entry => entry.businessDate === date);
  for (const entry of dayEntries) {
    if (!['sale', 'expense'].includes(entry.kind) || reversed.has(entry.id)) continue;
    const total = ensure(entry.currency);
    if (entry.kind === 'sale') { total.salesMinor += entry.amountMinor; total.salesCount++; }
    else { total.expensesMinor += entry.amountMinor; total.expensesCount++; }
    if (!Number.isSafeInteger(total.salesMinor) || !Number.isSafeInteger(total.expensesMinor)) fail('Daily totals exceed the safe calculation limit. Export the journal and reconcile it before continuing.');
  }
  const currencies = [...totals.values()].map(total => {
    const profitMinor = total.salesMinor - total.expensesMinor;
    return { ...total, profitMinor, marginPercent: total.salesMinor > 0 ? profitMinor / total.salesMinor * 100 : null };
  });
  const pendingCount = drafts.filter(draft => draft.businessDate === date && draft.status === 'pending')
    .reduce((count, draft) => count + draft.items.filter(item => !draft.confirmedItemIds.includes(item.id)).length, 0);
  return { businessDate: date, businessTimeZone: settings.businessTimeZone, journalRevision: settings.journalRevision,
    pendingCount, currencies, entries: dayEntries.sort((a, b) => b.postedAt - a.postedAt), reversals };
}
export async function getTodaySnapshot(requestedDate) {
  const data = await readSnapshotStores(), settings = data.settings.find(item => item.id === SETTINGS_ID) || await getSettings();
  const todayDate = businessDateAt(Date.now(), settings.businessTimeZone), selectedDate = requestedDate === undefined ? todayDate : assertBusinessDate(requestedDate);
  if (selectedDate > todayDate) fail('Choose today or an earlier business date.');
  return { schema: JOURNAL_SCHEMA, settings, todayDate, summary: summarize(settings, data.entries, data.reversals, data.drafts, selectedDate), drafts: data.drafts.sort((a, b) => b.updatedAt - a.updatedAt), receipts: data.receipts, closes: data.closes };
}
export async function saveDailyClose(businessDate) {
  const snapshot = await getTodaySnapshot(businessDate), summary = snapshot.summary, id = snapshot.settings.merchantId + '|' + summary.businessDate + '|' + summary.journalRevision;
  const body = { id, schema: JOURNAL_SCHEMA, merchantId: snapshot.settings.merchantId, businessDate: summary.businessDate,
    businessTimeZone: summary.businessTimeZone, journalRevision: summary.journalRevision, pendingCount: summary.pendingCount,
    currencies: summary.currencies, entryIds: summary.entries.map(entry => entry.id) };
  const close = { ...body, digest: await sha256(body), createdAt: Date.now(), amended: false };
  const database = await openDatabase(), transaction = database.transaction(['settings', 'closes'], 'readwrite'), done = transactionDone(transaction);
  const settingsRequest = transaction.objectStore('settings').get(SETTINGS_ID); let result, problem;
  settingsRequest.onsuccess = () => {
    try {
      if (!settingsRequest.result || settingsRequest.result.journalRevision !== close.journalRevision) fail('The journal changed while this close was prepared. Refresh and save the current version.');
      const store = transaction.objectStore('closes'), existing = store.get(id);
      const all = store.getAll(); let existingReady = false, allReady = false, previous = [];
      const finish = () => {
        if (!existingReady || !allReady) return;
        if (existing.result) { result = existing.result; return; }
        result = { ...close, amended: previous.some(item => item.businessDate === close.businessDate && item.merchantId === close.merchantId && item.journalRevision < close.journalRevision) };
        store.add(result);
      };
      existing.onsuccess = () => { existingReady = true; finish(); };
      all.onsuccess = () => { previous = all.result; allReady = true; finish(); };
    } catch (error) { problem = error; transaction.abort(); }
  };
  try { await done; if (problem) throw problem; return result; } finally { database.close(); }
}
export async function exportJournal() {
  const data = await readSnapshotStores();
  return { schema: JOURNAL_SCHEMA, exportedAt: new Date().toISOString(), settings: data.settings, drafts: data.drafts,
    entries: data.entries, reversals: data.reversals, receipts: data.receipts, closes: data.closes };
}

/** Read-only totals for a range of business dates. Every day uses the same arithmetic as the daily close. */
export const JOURNAL_SUMMARY_DAYS = 92;
export const JOURNAL_SUMMARY_TOOL = Object.freeze({
  name: 'commerce.journal.summary',
  title: 'Read journal totals',
  description: 'Read confirmed sales and expenses by business date and currency. Returns totals only, never notes or descriptions. A date that is not listed has no confirmed entry; that is not a verified zero.',
  inputSchema: Object.freeze({ type: 'object', additionalProperties: false, properties: Object.freeze({
    from: Object.freeze({ type: 'string', format: 'date', description: 'First business date. Default: the same as through.' }),
    through: Object.freeze({ type: 'string', format: 'date', description: 'Last business date. Default: today in the business time zone.' }),
  }) }),
});
function checkEvidence(data, settings) {
  const byId = new Map(), reversed = new Set(), reversalIds = new Set(), receipts = new Map();
  if (data.receipts !== undefined && !Array.isArray(data.receipts)) fail('Invalid journal receipts.');
  for (const receipt of data.receipts ?? []) {
    if (!receipt?.id || receipts.has(receipt.id) || receipt.merchantId !== settings.merchantId ||
        !Array.isArray(receipt.entryIds) || !receipt.entryIds.length || new Set(receipt.entryIds).size !== receipt.entryIds.length) fail('Invalid or duplicate receipt.');
    receipts.set(receipt.id, receipt);
  }
  for (const entry of data.entries) {
    if (!entry.id.trim() || byId.has(entry.id)) fail('Missing or duplicate journal entry ID.');
    if (entry.merchantId !== settings.merchantId) fail('This entry belongs to another merchant.');
    if (settings.merchantId || entry.receiptId || data.receipts) {
      if (entry.kind !== 'reversal' && (!Number.isSafeInteger(entry.quantity) || entry.quantity < 1 ||
          !Number.isSafeInteger(entry.unitMinor) || entry.quantity * entry.unitMinor !== entry.amountMinor))
        fail('Journal entry amount mismatch.');
      const receipt = receipts.get(entry.receiptId);
      if (!receipt || !receipt.entryIds.includes(entry.id) || !receipt.digest || receipt.digest !== entry.sourceDigest ||
          receipt.action !== (entry.kind === 'reversal' ? 'reverse' : 'confirm') ||
          (entry.kind === 'reversal' && receipt.originalId !== entry.originalId)) fail('Journal receipt mismatch.');
    }
    byId.set(entry.id, entry);
  }
  for (const receipt of receipts.values()) {
    if (receipt.entryIds.some(id => byId.get(id)?.receiptId !== receipt.id)) fail('Dangling journal receipt.');
  }
  for (const link of data.reversals) {
    const original = byId.get(link?.entryId), reversal = byId.get(link?.reversalId);
    if (!original || original.kind === 'reversal' || reversed.has(link.entryId)) fail('Invalid or duplicate reversal.');
    if (settings.merchantId || link.reversalId) {
      if (!reversal || reversal.kind !== 'reversal' || reversal.originalId !== original.id ||
          reversal.amountMinor !== original.amountMinor || reversal.currency !== original.currency ||
          reversal.businessDate !== original.businessDate) fail('Reversal does not match the original entry.');
      reversalIds.add(reversal.id);
    }
    reversed.add(original.id);
  }
  if (data.entries.some(e => e.kind === 'reversal' && (settings.merchantId || e.originalId) && !reversalIds.has(e.id))) fail('Orphan reversal.');
}
export function checkedJournal(data) {
  const lists = ['settings', 'drafts', 'entries', 'reversals'];
  if (!data || data.schema !== JOURNAL_SCHEMA || lists.some(name => !Array.isArray(data[name]))) fail('Choose a merchant journal backup from this workspace.');
  const settings = data.settings.find(item => item?.id === SETTINGS_ID);
  if (!settings || data.settings.length !== 1) fail('This journal backup has no unique business settings.');
  assertTimeZone(settings.businessTimeZone);
  if (settings.merchantId != null && (typeof settings.merchantId !== 'string' || !settings.merchantId.trim() ||
      !Number.isSafeInteger(settings.journalRevision) || settings.journalRevision < 0)) fail('Invalid merchant or journal revision.');
  for (const entry of data.entries) {
    assertBusinessDate(entry?.businessDate);
    if (!['sale', 'expense', 'reversal'].includes(entry.kind) || typeof entry.id !== 'string' || !Object.hasOwn(CURRENCY_SCALE, entry.currency)
      || !Number.isSafeInteger(entry.amountMinor) || entry.amountMinor < 1) fail('This journal backup has an unreadable entry. Nothing was added.');
  }
  checkEvidence(data, settings);
  return settings;
}
function journalDays(data, from, through) {
  const settings = data.settings[0], inRange = date => date >= from && date <= through;
  const dates = new Set([...data.entries.map(entry => entry.businessDate),
    ...data.drafts.filter(draft => draft?.status === 'pending').map(draft => draft.businessDate)].filter(inRange));
  return [...dates].sort().map(date => {
    const { businessDate, pendingCount, currencies } = summarize(settings, data.entries, data.reversals, data.drafts, date);
    return { businessDate, pendingCount, currencies };
  });
}
export function readJournalSummary(data, { from, through } = {}, now = Date.now()) {
  const settings = checkedJournal(data), today = businessDateAt(now, settings.businessTimeZone);
  const last = assertBusinessDate(through ?? today), first = assertBusinessDate(from ?? last);
  if (last > today) fail('Choose today or an earlier business date.');
  const span = (Date.parse(last) - Date.parse(first)) / 86_400_000 + 1;
  if (span < 1 || span > JOURNAL_SUMMARY_DAYS) fail('Choose a range of 1 to ' + JOURNAL_SUMMARY_DAYS + ' days that starts on or before its last date.');
  return { ok: true, tool: JOURNAL_SUMMARY_TOOL.name, provenance: 'browser-local', schema: JOURNAL_SCHEMA,
    from: first, through: last, businessTimeZone: settings.businessTimeZone, days: journalDays(data, first, last),
    basis: 'Confirmed entries without reversed ones. Lines awaiting review, unrecorded items, fees and taxes are not included.' };
}
/** One sales row and one expenses row per month, in the plan's row shape and one currency. */
export function journalLedgerRows(data, { currency, from, through }) {
  const settings = checkedJournal(data), days = journalDays(data, from, through), months = new Map();
  const others = [...new Set(days.flatMap(day => day.currencies.map(total => total.currency)))].filter(code => code !== currency).sort();
  if (others.length) fail('The journal has entries in ' + others.join(' and ') + ' and this plan uses ' + currency + '. Nothing was added, because amounts are never converted.');
  for (const day of days) for (const total of day.currencies) for (const [kind, minor, count] of [
    ['sale', total.salesMinor, total.salesCount], ['expense', total.expensesMinor, total.expensesCount]]) {
    if (!count) continue;
    const period = day.businessDate.slice(0, 7), id = 'journal:' + period + ':' + kind;
    const row = months.get(id) ?? { id, period, kind, minor: 0, lines: 0, days: 0 };
    row.minor += minor; row.lines += count; row.days++; row.date = day.businessDate;
    if (!Number.isSafeInteger(row.minor)) fail('Monthly totals exceed the safe calculation limit.');
    months.set(id, row);
  }
  const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
  return { pendingCount: days.reduce((sum, day) => sum + day.pendingCount, 0),
    rows: [...months.values()].map(row => ({ id: row.id, date: row.date, period: row.period,
      ...(settings.merchantId ? { merchantId: settings.merchantId, journalRevision: settings.journalRevision } : {}),
      account: row.kind === 'sale' ? 'Journal sales' : 'Journal expenses', metric: row.kind === 'sale' ? 'receipts' : 'opex', segmentId: null,
      description: plural(row.lines, 'confirmed line') + ' on ' + plural(row.days, 'day') + ', last on ' + row.date,
      amount: row.minor / 10 ** CURRENCY_SCALE[currency] })) };
}
