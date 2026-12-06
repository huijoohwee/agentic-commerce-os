import { createRecordRelation } from './record-links.js';
import { periodValue } from './planning-model.js';

// Rates use percentage points; monetary inputs use the plan currency's major unit.
const field = (label, unit, max, initial) => ({ label, unit, max, initial });
export const OFFER_INPUTS = {
  opening: field('Opening subscribers', 'count', 100000, 0),
  leads: field('Monthly inquiries', 'count', 100000, 12),
  convert: field('Inquiry conversion', '%', 100, 25),
  growth: field('Monthly inquiry growth', '%', 10, 1),
  churn: field('Monthly cancellation rate', '%', 100, 2),
  price: field('Recurring price', 'money', 1e9, 24),
  cost: field('Service cost per subscriber', 'money', 3e9, 6),
  cac: field('Cost per acquisition', 'money', 1e9, 18),
};
export const COMPANY_INPUTS = {
  openingCash: field('Opening cash', 'money', 1e9, 5000),
  overhead: field('Monthly operating budget', 'money', 1e7, 220),
  staff: field('Opening team size', 'count', 10000, 1),
  hires: field('New staff at hiring date', 'count', 10000, 0),
  hiring: field('Hiring month', 'period', 24, 6),
  wages: field('Monthly cost per staff member', 'money', 1e6, 550),
  tools: field('Tools budget per month', 'money', 1e7, 48),
  capex: field('Monthly equipment purchases', 'money', 1e7, 20),
  receivable: field('Sales collected next month', '%', 100, 10),
  payable: field('Service costs paid next month', '%', 100, 5),
  finance: field('Equity funding amount', 'money', 1e9, 0),
  funding: field('Funding month', 'period', 24, 12),
  target: field('Target lifetime value / acquisition cost', 'ratio', 100, 3),
};
export const defaults = fields => Object.fromEntries(Object.entries(fields).map(([key, spec]) => [key, spec.initial]));
export const DIMENSION_LABEL = 'OFFER';
export const DIMENSION_AXES = Object.freeze([
  ['offer', 'Offer'],
  ['channel', 'Channel'],
  ['region', 'Region'],
  ['offer_channel', 'Offer × Channel'],
]);
export const CHANNELS = Object.freeze(['Direct', 'Partner']);
export const REGIONS = Object.freeze(['Domestic', 'International']);
export const DEFAULT_TABLE_SETTINGS = Object.freeze({
  showFormulaBar: true,
  showFormulas: false,
  showSetup: false,
  setupTab: 'layout',
  showDimensionHeaders: true,
  subtotalsBelow: false,
  rowsOpenTo: 'default',
  showTotals: false,
  totalsAfter: true,
  pinTotals: false,
  wrapHeaders: false,
  colorBySign: false,
  filterQuery: '',
  dimensionAxis: 'offer',
  viewMode: 'grid',
  compareScenarioId: '',
});
export const BLOCK_TYPES = Object.freeze([
  ['prose', 'Narrative (@metric)'],
  ['kpi', 'KPI summary'],
  ['chart', 'Trend chart'],
  ['pivot', 'Multi-dimensional pivot'],
]);
export const PAGES = [
  ['volume', 'Commercial plan/Volume and revenue'], ['inputs', 'Commercial plan/Assumptions'],
  ['segments', 'Commercial plan/Offer mapping'], ['statements', 'Commercial plan/Financial statements'],
  ['retention', 'Growth/Subscriber retention'], ['funnel', 'Growth/Acquisition funnel'], ['unit', 'Growth/Unit economics'],
  ['compare', 'Decisions/Scenario comparison'], ['sensitivity', 'Decisions/Driver sensitivity'], ['profit', 'Decisions/Profitability and runway'],
  ['budget', 'Operations/Operating budget'], ['staffing', 'Operations/Staffing schedule'], ['tools', 'Operations/Tool spending'],
  ['actuals', 'Commercial plan/Plan and settlements'], ['dashboard', 'Growth/Subscriber dashboard'],
  ['expenses', 'Operations/Expense requests'], ['timeline', 'Operations/Budget timeline'],
  ['board', 'Reporting/Board packet'], ['identity', 'Reporting/Brand notes'], ['mail', 'Reporting/Message draft'],
  ['reconcile', 'Operations/Balance checks'], ['report', 'Reporting/Management brief'], ['sources', 'Source files/Model sources'],
].map(([id, name]) => ({ id, name, title: name.split('/').at(-1) }));

const metric = (label, unit = 'money', aggregation = 'sum', signed = false) => ({ label, unit, aggregation, signed });
export const METRICS = {
  leads: metric('Inquiries', 'count'),
  added: metric('New subscribers', 'count', 'sum', true),
  lost: metric('Cancellations', 'count'),
  active: metric('Closing subscribers', 'count', 'last'),
  opening: metric('Opening subscribers', 'count', 'first'),
  recurring: metric('Subscription billings', 'money', 'sum', true),
  runRate: metric('Annualized billings', 'money', 'last', true),
  service: metric('Service expense'),
  acquisition: metric('Acquisition spending'),
  margin: metric('Gross profit', 'money', 'sum', true),
  arpu: metric('Revenue per subscriber', 'money', 'weighted'),
  churnRate: metric('Cancellation rate', '%', 'weighted'),
  marginRate: metric('Gross margin', '%', 'weighted', true),
  cac: metric('Acquisition cost per new subscriber', 'money', 'weighted'),
  lifetime: metric('Estimated subscriber lifetime value', 'money', 'weighted'),
  multiple: metric('Lifetime value / acquisition cost', 'ratio', 'weighted', true),
  conversion: metric('Inquiry conversion', '%', 'weighted'),
  original: metric('Retained opening cohort', 'count', 'last'),
  staff: metric('Staff on payroll', 'count', 'last'),
  payroll: metric('Payroll expense'),
  tools: metric('Tools expense'),
  overhead: metric('Operating expense budget'),
  opex: metric('Total operating expenses'),
  result: metric('Operating result', 'money', 'sum', true),
  funding: metric('Capital received', 'money', 'sum', true),
  capex: metric('Equipment purchases'),
  receipts: metric('Cash collected', 'money', 'sum', true),
  paid: metric('Cash paid to suppliers'),
  cashFlow: metric('Net cash movement', 'money', 'sum', true),
  cash: metric('Closing cash', 'money', 'last', true),
  equipment: metric('Equipment at cost', 'money', 'last'),
  ar: metric('Receivables', 'money', 'last'),
  ap: metric('Payables', 'money', 'last'),
  equity: metric('Closing equity', 'money', 'last', true),
  assets: metric('Total assets', 'money', 'last'),
  liabilitiesEquity: metric('Liabilities and equity', 'money', 'last'),
  check: metric('Balance difference', 'money', 'last', true),
  burn: metric('Operating cash burn'),
  runway: metric('Cash coverage at current burn', 'months', 'last'),
};
export const PAGE_METRICS = {
  volume: ['leads', 'added', 'lost', 'active', 'recurring', 'runRate', 'arpu'],
  retention: ['opening', 'lost', 'active', 'original', 'churnRate'],
  funnel: ['leads', 'added', 'conversion', 'acquisition', 'cac'],
  unit: ['arpu', 'marginRate', 'churnRate', 'lifetime', 'cac', 'multiple'],
  statements: ['recurring', 'service', 'margin', 'opex', 'result', 'receipts', 'paid', 'capex', 'funding', 'cashFlow', 'cash', 'ar', 'equipment', 'assets', 'ap', 'equity', 'liabilitiesEquity'],
  profit: ['recurring', 'opex', 'result', 'burn', 'cash', 'runway'],
  budget: ['service', 'acquisition', 'payroll', 'tools', 'overhead', 'opex', 'result'],
  staffing: ['staff', 'payroll'],
  tools: ['tools', 'opex'],
  reconcile: ['cash', 'ar', 'equipment', 'assets', 'ap', 'equity', 'liabilitiesEquity', 'check'],
};
const EXTRA_PAGE_METRICS = {
  actuals: ['receipts'],
  dashboard: ['active', 'recurring', 'margin'],
  timeline: ['staff', 'opex', 'capex', 'funding', 'cash'],
  compare: ['result'],
  sensitivity: ['result'],
  board: ['active', 'recurring', 'result', 'cash'],
  report: ['active', 'recurring', 'result', 'cash'],
};
export const formatValue = (value, unit, currency = 'USD') => value == null ? '—' : new Intl.NumberFormat(undefined,
  unit === 'money' ? { style: 'currency', currency, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 }).format(value)
  + (unit === '%' ? '%' : unit === 'ratio' ? '×' : unit === 'months' ? ' mo' : '');

export const formatStatNumber = value => value == null || !Number.isFinite(value)
  ? '—'
  : new Intl.NumberFormat(undefined, { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value);

export function createCanvasBlock(kind = 'prose', metricKey = 'recurring') {
  const validKind = BLOCK_TYPES.some(([k]) => k === kind) ? kind : 'prose';
  const validKey = Object.hasOwn(METRICS, metricKey) ? metricKey : 'recurring';
  const title = BLOCK_TYPES.find(([k]) => k === validKind)?.[1] ?? 'Narrative (@metric)';
  const text = validKind === 'prose'
    ? 'Closing recurring billings @recurring with ending cash @cash and active subscribers @active.'
    : '';
  return { id: crypto.randomUUID(), kind: validKind, metricKey: validKey, title, text };
}

export function interpolateMetricTokens(text, groups, currency = 'USD') {
  const tokens = [];
  const closing = Array.isArray(groups) && groups.length ? groups.at(-1) : null;
  const rendered = String(text ?? '').replace(/@([a-zA-Z][a-zA-Z0-9]*)/g, (match, key) => {
    if (!Object.hasOwn(METRICS, key)) return match;
    const spec = METRICS[key];
    const value = closing ? periodValue(closing, key) : null;
    const formatted = formatValue(value, spec.unit, currency);
    tokens.push({ token: match, key, label: spec.label, formatted });
    return formatted;
  });
  return { text: rendered, tokens };
}

const toolSpec = (name, title, description, defaultInvocation, defaultArgs) => Object.freeze({
  name,
  title,
  description,
  defaultInvocation,
  defaultArgs: Object.freeze(defaultArgs),
  inputSchema: Object.freeze({ type: 'object', additionalProperties: true }),
});

export const PLANNING_TOOLS = Object.freeze([
  toolSpec(
    'planning.query.series',
    'Query metric series',
    'Read period series, totals, NPV, IRR, and dimension slices for a workbook metric.',
    '/planning.query.series @planning #workbook {"metric":"recurring","axis":"offer"}',
    { metric: 'recurring', axis: 'offer', frequency: 'month' },
  ),
  toolSpec(
    'planning.compare.scenarios',
    'Compare scenarios',
    'Compute active vs. baseline variances across scenarios for selected workbook metrics.',
    '/planning.compare.scenarios @planning #scenarios {"metrics":["recurring","result","cash"]}',
    { metrics: Object.freeze(['recurring', 'result', 'cash']), frequency: 'quarter' },
  ),
  toolSpec(
    'planning.explain.actuals',
    'Explain actuals variance',
    'Reconcile closed-period ledger transactions and settlement lines against modeled values.',
    '/planning.explain.actuals @planning #actuals {"metric":"receipts"}',
    { metric: 'receipts', period: '' },
  ),
  toolSpec(
    'planning.simulate.whatif',
    'Simulate driver adjustment',
    'Evaluate non-destructive offer or operating driver adjustments on closing cash and result.',
    '/planning.simulate.whatif @planning #simulation {"driver":"price","deltaPct":10}',
    { driver: 'price', deltaPct: 10 },
  ),
]);

const PAGE_RELATION = (() => {
  const metricKeys = Object.keys(METRICS);
  const pageIds = PAGES.map(p => p.id);
  const links = [];
  for (const [pageId, keys] of [...Object.entries(PAGE_METRICS), ...Object.entries(EXTRA_PAGE_METRICS)]) {
    for (const key of keys) if (METRICS[key]) links.push({ source: key, target: pageId, label: PAGES.find(p => p.id === pageId)?.title ?? pageId });
  }
  return createRecordRelation({ sources: metricKeys, targets: pageIds, links });
})();

export function linkedPagesForMetric(key) {
  if (!METRICS[key]) return [];
  return PAGE_RELATION.from(key).map(edge => ({ id: edge.target, title: edge.label }));
}

export const EXTRA_WORKBOOK_FNS = Object.freeze([
  ['finance.irr', 'IRR', 'IRR(range)', 'Periodic internal rate of return across cashflows with a sign change.'],
  ['series.lag', 'LAG', 'LAG(range, index, offset, fallback)', 'Prior period value from a 1D/2D series at 1-based PERIOD_INDEX minus offset.'],
  ['series.lead', 'LEAD', 'LEAD(range, index, offset, fallback)', 'Forward period value from a 1D/2D series at 1-based PERIOD_INDEX plus offset.'],
  ['finance.npv', 'NPV', 'NPV(rate, range)', 'Discounted net present value across periodic cashflows.'],
  ['series.rolling_avg', 'ROLLING_AVG', 'ROLLING_AVG(range, index, window)', 'Trailing arithmetic mean ending at 1-based PERIOD_INDEX.'],
  ['series.rolling_sum', 'ROLLING_SUM', 'ROLLING_SUM(range, index, window)', 'Trailing window sum ending at 1-based PERIOD_INDEX.'],
  ['series.ytd', 'YTD', 'YTD(range, index)', 'Cumulative horizon sum through 1-based PERIOD_INDEX.'],
].map(([id, name, signature, summary]) => Object.freeze({ id, name, signature, summary })));

export const DAG_EDGES = Object.freeze([
  ['growth', 'leads'], ['leads', 'added'], ['convert', 'added'], ['opening', 'lost'], ['churn', 'lost'],
  ['opening', 'active'], ['added', 'active'], ['lost', 'active'], ['active', 'recurring'], ['price', 'recurring'],
  ['recurring', 'runRate'], ['active', 'service'], ['cost', 'service'], ['added', 'acquisition'], ['cac', 'acquisition'],
  ['recurring', 'margin'], ['service', 'margin'], ['opening', 'original'], ['churn', 'original'],
  ['hires', 'staff'], ['hiring', 'staff'], ['staff', 'payroll'], ['wages', 'payroll'],
  ['payroll', 'opex'], ['tools', 'opex'], ['overhead', 'opex'], ['acquisition', 'opex'],
  ['margin', 'result'], ['opex', 'result'], ['recurring', 'ar'], ['receivable', 'ar'],
  ['service', 'ap'], ['payable', 'ap'], ['recurring', 'receipts'], ['ar', 'receipts'],
  ['service', 'paid'], ['ap', 'paid'], ['paid', 'burn'], ['opex', 'burn'], ['receipts', 'burn'],
  ['finance', 'funding'], ['funding', 'cashFlow'], ['capex', 'cashFlow'], ['burn', 'cashFlow'],
  ['openingCash', 'cash'], ['cashFlow', 'cash'], ['capex', 'equipment'],
  ['openingCash', 'equity'], ['funding', 'equity'], ['result', 'equity'],
  ['cash', 'assets'], ['ar', 'assets'], ['equipment', 'assets'], ['ap', 'liabilitiesEquity'], ['equity', 'liabilitiesEquity'],
  ['assets', 'check'], ['liabilitiesEquity', 'check'], ['cash', 'runway'], ['burn', 'runway'],
  ['recurring', 'arpu'], ['active', 'arpu'], ['lost', 'churnRate'], ['opening', 'churnRate'],
  ['margin', 'marginRate'], ['recurring', 'marginRate'], ['margin', 'lifetime'], ['active', 'lifetime'],
  ['lost', 'lifetime'], ['opening', 'lifetime'], ['lifetime', 'multiple'], ['cac', 'multiple'],
  ['added', 'conversion'], ['leads', 'conversion'],
]);

export function buildDriverDag(metricKey) {
  const nodeMeta = id => Object.hasOwn(METRICS, id)
    ? { id, label: METRICS[id].label, kind: 'metric', page: linkedPagesForMetric(id)[0]?.id ?? 'volume' }
    : { id, label: (OFFER_INPUTS[id] ?? COMPANY_INPUTS[id])?.label ?? id, kind: 'assumption', page: 'inputs' };
  const allNodes = [...new Set([...Object.keys(METRICS), ...Object.keys(OFFER_INPUTS), ...Object.keys(COMPANY_INPUTS)])];
  if (!allNodes.includes(metricKey)) return { metric: metricKey, label: METRICS[metricKey]?.label ?? metricKey, upstream: [], downstream: [] };
  const rel = createRecordRelation({
    sources: allNodes, targets: allNodes,
    links: DAG_EDGES.filter(([u, v]) => allNodes.includes(u) && allNodes.includes(v)).map(([source, target]) => ({ source, target })),
  });
  const walk = (start, stepFn) => {
    const visited = new Set([start]), queue = [start], out = [];
    while (queue.length && out.length < 10) {
      for (const next of stepFn(queue.shift())) {
        if (visited.has(next)) continue;
        visited.add(next); out.push(nodeMeta(next)); queue.push(next);
        if (out.length >= 10) break;
      }
    }
    return out;
  };
  return {
    metric: metricKey,
    label: METRICS[metricKey]?.label ?? OFFER_INPUTS[metricKey]?.label ?? COMPANY_INPUTS[metricKey]?.label ?? metricKey,
    upstream: walk(metricKey, id => rel.to(id).map(e => e.source)),
    downstream: walk(metricKey, id => rel.from(id).map(e => e.target)),
  };
}

function splitCsvRow(line) {
  const cols = [];
  let cur = '', inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') inQuotes = false; else cur += ch; }
    else if (ch === '"') inQuotes = true; else if (ch === ',') { cols.push(cur.trim()); cur = ''; } else cur += ch;
  }
  cols.push(cur.trim());
  return cols;
}

function resolveLedgerMetric(metricRaw, accountRaw) {
  const m = String(metricRaw ?? '').trim(), lower = m.toLowerCase();
  if (m && Object.hasOwn(METRICS, m)) return m;
  if (lower) {
    const hit = Object.keys(METRICS).find(k => k.toLowerCase() === lower) ?? Object.entries(METRICS).find(([, spec]) => spec.label.toLowerCase() === lower)?.[0];
    if (hit) return hit;
  }
  return /rev|sales|sub|settle|receipt|income|bill|^4\d{3}\b/i.test(`${accountRaw ?? ''} ${m}`) ? 'receipts' : 'opex';
}

export function parseLedgerImport(rawText, currency = 'USD') {
  if (currency && !/^[A-Z]{3}$/.test(currency)) throw Error('Invalid currency code');
  const text = String(rawText ?? '').trim();
  if (!text) throw Error('Provide CSV or JSON ledger rows to import');
  let rawRows;
  if (text.startsWith('[') || text.startsWith('{')) {
    const parsed = JSON.parse(text);
    rawRows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.entries) ? parsed.entries : null);
    if (!rawRows) throw Error('Expected a JSON array of ledger objects');
  } else {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw Error('No ledger rows found');
    const firstCols = splitCsvRow(lines[0]), hasHeader = !/^\d{4}-\d{2}-\d{2}$/.test(firstCols[0] ?? '') && /^(?:date|posted|day)$/i.test(firstCols[0] ?? '');
    const header = hasHeader ? firstCols.map(h => h.toLowerCase()) : ['date', 'account', 'metric', 'description', 'amount', 'segmentid'];
    rawRows = (hasHeader ? lines.slice(1) : lines).map(line => {
      const cols = splitCsvRow(line), get = (name, pos) => { const idx = header.indexOf(name); return idx !== -1 ? cols[idx] : cols[pos]; };
      return { date: get('date', 0), account: get('account', 1), metric: get('metric', 2), description: get('description', 3), amount: get('amount', 4), segmentId: get('segmentid', 5) ?? cols[5] };
    });
  }
  if (!rawRows.length || rawRows.length > 250) throw Error('Ledger import requires 1 to 250 rows');
  const usedIds = new Set();
  return rawRows.map((row, idx) => {
    const date = String(row?.date ?? '').trim(), ms = Date.parse(date + 'T00:00:00Z');
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) || Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) throw Error(`Invalid YYYY-MM-DD ledger date at row ${idx + 1}: ${date}`);
    const amount = typeof row?.amount === 'number' ? row.amount : Number(String(row?.amount ?? '').replace(/[^0-9eE.+-]/g, ''));
    if (!Number.isFinite(amount)) throw Error(`Invalid ledger amount at row ${idx + 1}`);
    const account = String(row?.account ?? 'General').trim().slice(0, 120) || 'General';
    let id = typeof row?.id === 'string' && row.id.trim() ? row.id.trim() : crypto.randomUUID();
    if (usedIds.has(id)) id = `${id}-${idx + 1}`;
    usedIds.add(id);
    const segmentId = typeof row?.segmentId === 'string' && row.segmentId.trim() ? row.segmentId.trim() : null;
    return { id, date, period: date.slice(0, 7), account, metric: resolveLedgerMetric(row?.metric, account), segmentId, description: String(row?.description ?? '').trim().slice(0, 240), amount };
  });
}

export function matchesPeriodBucket(monthPeriod, periodLabel) {
  if (!periodLabel) return true;
  const label = String(periodLabel).trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(label)) return monthPeriod === label;
  const qMatch = /^(\d{4})[- ]Q([1-4])$/i.exec(label);
  if (qMatch) return monthPeriod.slice(0, 4) === qMatch[1] && Math.ceil(Number(monthPeriod.slice(5, 7)) / 3) === Number(qMatch[2]);
  return /^\d{4}$/.test(label) ? monthPeriod.slice(0, 4) === label : monthPeriod === label;
}
