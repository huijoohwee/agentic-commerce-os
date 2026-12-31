import { moneyDigits } from './launch.js';
import { defaults, OFFER_INPUTS, COMPANY_INPUTS, CHANNELS, REGIONS, BLOCK_TYPES, METRICS } from './planning-catalog.js';
import { projectPlan } from './planning-model.js';
import { validLaunchTerms, isArchived, LAUNCH_VARIABLE_COST_FIELDS } from './drafts.js';

export const newSegment = (name = 'New offer', index = 0) => ({
  id: crypto.randomUUID(),
  name,
  channel: CHANNELS[index % CHANNELS.length],
  region: REGIONS[index % REGIONS.length],
  ...defaults(OFFER_INPUTS),
});

function normalizeSegments(segments = []) {
  return segments.map((s, i) => ({
    ...s,
    channel: CHANNELS.includes(s.channel) ? s.channel : (i % 2 === 0 ? 'Direct' : 'Partner'),
    region: REGIONS.includes(s.region) ? s.region : (i % 2 === 0 ? 'Domestic' : 'International'),
  }));
}

function normalizeBlocks(blocks) {
  if (blocks == null) return {};
  if (typeof blocks !== 'object' || Array.isArray(blocks)) throw Error('Invalid canvas blocks');
  const out = {};
  for (const [pageId, list] of Object.entries(blocks)) {
    if (!Array.isArray(list)) throw Error('Invalid canvas block list');
    if (list.length > 12) throw Error('A page supports up to 12 canvas blocks');
    out[pageId] = list.map(b => ({
      id: typeof b?.id === 'string' && b.id ? b.id : crypto.randomUUID(),
      kind: BLOCK_TYPES.some(([k]) => k === b?.kind) ? b.kind : 'prose',
      metricKey: Object.hasOwn(METRICS, b?.metricKey) ? b.metricKey : 'recurring',
      title: String(b?.title ?? '').slice(0, 120),
      text: String(b?.text ?? '').slice(0, 4000),
    }));
  }
  return out;
}

function normalizeLedger(ledger) {
  if (ledger == null) return [];
  if (!Array.isArray(ledger) || ledger.length > 250) throw Error('A scenario supports up to 250 ledger entries');
  return ledger.map(entry => {
    const date = String(entry?.date ?? '').trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) throw Error('Invalid ledger entry date');
    const amount = Number(entry?.amount);
    if (!Number.isFinite(amount)) throw Error('Invalid ledger entry amount');
    return {
      id: typeof entry?.id === 'string' && entry.id ? entry.id : 'unlinked:' + crypto.randomUUID(),
      ...(entry.merchantId ? { merchantId: entry.merchantId, journalRevision: entry.journalRevision } : {}),
      date,
      period: typeof entry?.period === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(entry.period) ? entry.period : date.slice(0, 7),
      account: String(entry?.account ?? 'General').trim().slice(0, 120) || 'General',
      metric: Object.hasOwn(METRICS, entry?.metric) ? entry.metric : 'receipts',
      segmentId: typeof entry?.segmentId === 'string' && entry.segmentId ? entry.segmentId : null,
      description: String(entry?.description ?? '').trim().slice(0, 240),
      amount,
    };
  });
}

function normalizePlan(plan) {
  if (plan.closeMonth == null && typeof plan.closePeriod === 'string' && plan.closePeriod) plan.closeMonth = plan.closePeriod;
  plan.segments = normalizeSegments(plan.segments);
  plan.blocks = normalizeBlocks(plan.blocks);
  plan.ledger = normalizeLedger(plan.ledger);
  return plan;
}

export function createPlan(drafts = [], now = new Date()) {
  const parsedNow = now instanceof Date ? now : new Date(now);
  const clock = !Number.isNaN(parsedNow.valueOf()) ? parsedNow : new Date();
  const eligible = drafts.filter(d => !isArchived(d) && validLaunchTerms(d.launch));
  const currency = eligible[0]?.launch.currency ?? 'USD';
  const segments = eligible.filter(d => d.launch.currency === currency).slice(0, 8).map((d, i) => {
    const t = d.launch, scale = 10 ** moneyDigits(currency);
    return {
      ...newSegment(d.title, i),
      price: t.priceMinor / scale,
      cost: LAUNCH_VARIABLE_COST_FIELDS.filter(k => k !== 'acquisitionCostMinor').reduce((n, k) => n + t[k], 0) / scale,
      cac: t.acquisitionCostMinor / scale,
      source: { id: d.id, revision: d.revision, title: d.title },
    };
  });
  if (!segments.length) {
    segments.push(
      { ...newSegment('Service membership', 0), opening: 18 },
      { ...newSegment('Care subscription', 1), opening: 6, price: 59, cost: 14, leads: 5 },
    );
  }
  return normalizePlan({
    id: crypto.randomUUID(),
    name: eligible.length ? 'Offer plan' : 'Example plan',
    revision: 0,
    start: clock.toISOString().slice(0, 7),
    closeMonth: null,
    overrides: {},
    blocks: {},
    ledger: [],
    currency,
    company: defaults(COMPANY_INPUTS),
    segments,
  });
}

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('commerce-model-scenarios', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('plans', { keyPath: 'id' });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

async function transaction(mode, op) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('plans', mode), store = tx.objectStore('plans');
    let result, reason;
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onabort = () => { db.close(); reject(reason || tx.error || Error('Plan storage unavailable')); };
    const fail = err => { reason = err; tx.abort(); };
    try { op(store, v => { result = v; }, fail); } catch (err) { fail(err); }
  });
}

export function loadPlans(seed) {
  return transaction('readwrite', (store, done, fail) => {
    const req = store.getAll();
    req.onsuccess = () => {
      try {
        if (req.result.length) { done(req.result.map(p => normalizePlan(p))); return; }
        const first = createPlan(seed);
        first.revision = 1;
        store.add(first);
        done([first]);
      } catch (err) { fail(err); }
    };
  });
}

export function savePlan(input) {
  const snapshot = normalizePlan(structuredClone(input));
  if (!snapshot.name?.trim() || snapshot.name.length > 120 || snapshot.segments.some(s => !s.name?.trim() || s.name.length > 120)) {
    throw Error('Add a name of up to 120 characters');
  }
  if (snapshot.overrides && Object.keys(snapshot.overrides).length > 32) {
    throw Error('A scenario supports up to 32 formula overrides');
  }
  projectPlan(snapshot);
  return transaction('readwrite', (store, done, fail) => {
    const req = store.get(snapshot.id);
    req.onsuccess = () => {
      if ((req.result?.revision ?? 0) !== snapshot.revision) {
        return fail(Error('This scenario changed in another tab. Reload the saved scenario before editing.'));
      }
      snapshot.revision++;
      store.put(snapshot);
      done(snapshot);
    };
  });
}
