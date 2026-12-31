import { calculate, compileFormula, inspectFormulaDraft, listFunctions } from './formula.mjs';
import { addressOf, CURRENCIES } from './schema.mjs';
import { createRecordRelation } from './record-links.js';
import {
  METRICS, OFFER_INPUTS, COMPANY_INPUTS, CHANNELS, REGIONS,
  PLANNING_TOOLS, linkedPagesForMetric, formatValue,
  buildDriverDag, parseLedgerImport, mergeLedgerRows, matchesPeriodBucket,
} from './planning-catalog.js';
export { buildDriverDag, parseLedgerImport, mergeLedgerRows };

export const SUM_KEYS = Object.freeze(['opening', 'leads', 'added', 'lost', 'active', 'recurring', 'runRate', 'service', 'acquisition', 'margin', 'original']);
export const RATIOS = Object.freeze({
  arpu: 'recurring / active', churnRate: 'lost / opening * 100', marginRate: 'margin / recurring * 100',
  cac: 'acquisition / added', lifetime: 'margin / active / (lost / opening)', multiple: 'lifetime / cac', conversion: 'added / leads * 100',
});
export const SEGMENT_RULES = Object.freeze({
  added: 'leads * convert / 100', lost: 'opening * churn / 100', active: 'opening + added - lost',
  recurring: 'active * price', runRate: 'recurring * 12', service: 'active * cost',
  acquisition: 'added * unitAcquisition', margin: 'recurring - service', original: 'priorCohort * (1 - churn / 100)', ...RATIOS,
});
export const COMPANY_RULES = Object.freeze({
  payroll: 'staff * wages', opex: 'payroll + tools + overhead + acquisition', result: 'margin - opex',
  ar: 'recurring * receivable / 100', ap: 'service * payable / 100', receipts: 'recurring - ar + priorAr',
  paid: 'service - ap + priorAp', burn: 'paid + opex - receipts', cashFlow: 'funding - capex - burn',
  cash: 'priorCash + cashFlow', equipment: 'priorEquipment + capex', equity: 'priorEquity + funding + result',
  assets: 'cash + ar + equipment', liabilitiesEquity: 'ap + equity', check: 'assets - liabilitiesEquity', ...RATIOS,
});

export const FORMULA_SYNTAX_GUIDE = 'Supports scalar metrics/drivers, PERIOD_INDEX (1..24), <metric>_ROW / @<metric>_SERIES / A<row>:L<row>, and SUM, LAG, LEAD, YTD, ROLLING_SUM, ROLLING_AVG, NPV, IRR.';

export function installedWorkbookFunctions() {
  return listFunctions();
}

function gridCatalog() {
  const extra = [...Object.keys(OFFER_INPUTS), ...Object.keys(COMPANY_INPUTS),
    'priorCohort', 'unitAcquisition', 'priorAr', 'priorAp', 'priorCash', 'priorEquity', 'priorEquipment'].filter(k => !Object.hasOwn(METRICS, k));
  const allKeys = [...new Set([...Object.keys(METRICS), ...extra])];
  const rowByKey = new Map(allKeys.map((k, idx) => [k, idx])), periodRow = allKeys.length;
  return { rowByKey, periodRow, evalRow: periodRow + 1, scratchStart: periodRow + 2 };
}

function planningFormulaContext(layout, horizon = 24) {
  const namedRanges = {}, keyByName = new Map();
  for (const [key, row] of layout.rowByKey) {
    const range = `${addressOf(row, 0)}:${addressOf(row, horizon - 1)}`;
    for (const name of [key, `${key}_ROW`, `${key}_SERIES`]) {
      namedRanges[name] = range;
      keyByName.set(name.toLowerCase(), key);
    }
  }
  return { bounds: { rows: layout.evalRow + 1, columns: horizon }, namedRanges, keyByName };
}

function sheet(inputs, rules, extraCells = {}, boundsCols = 1) {
  const cells = { ...extraCells }, addresses = {}, formulas = {}, names = Object.keys({ ...inputs, ...rules });
  names.forEach((key, i) => { addresses[key] = 'A' + (i + 1); });
  for (const [key, num] of Object.entries(inputs)) cells[addresses[key]] = { type: 'number', value: num };
  const bounds = { rows: Math.max(names.length, 1), columns: Math.max(boundsCols, 1) };
  const namedRanges = Object.fromEntries(names.map(key => [key, addresses[key]]));
  for (const [key, spec] of Object.entries(rules)) {
    const raw = typeof spec === 'string' ? { expression: spec } : spec;
    const source = raw.source ?? ('=' + raw.expression);
    cells[addresses[key]] = { type: 'formula', value: source };
    const compiled = compileFormula(source, bounds, namedRanges);
    formulas[key] = { ...raw, source, dependencies: [...compiled.dependencies] };
  }
  const values = calculate({ ...bounds, cells, namedRanges }, undefined, { namedRanges }), data = {};
  for (const key of names) {
    const value = values[addresses[key]];
    if (value.error && !['DIV_ZERO', 'NUMBER'].includes(value.error)) throw Error('Planning calculation failed for ' + key + ' (' + value.error + ')');
    data[key] = value.value;
    if (data[key] !== null && (!Number.isFinite(data[key]) || Math.abs(data[key]) > 9e13)) throw RangeError('Plan exceeds the supported numeric range');
  }
  const reverse = Object.fromEntries(Object.entries(addresses).map(([k, addr]) => [addr, k]));
  for (const info of Object.values(formulas)) {
    info.references = info.dependencies.map(addr => ({ key: reverse[addr] ?? addr, address: addr, value: values[addr]?.value ?? cells[addr]?.value ?? null }));
    delete info.dependencies;
  }
  return { data, formulas, addresses };
}

export function previewFormulaOverride(metricKey, expression, samplePlan) {
  const text = String(expression ?? '').trim().replace(/^=/, '');
  if (!text || text.length > 180) return { ok: false, reason: 'Enter a formula expression up to 180 characters.' };
  const scopeRules = Object.hasOwn(COMPANY_RULES, metricKey) ? COMPANY_RULES : SEGMENT_RULES;
  if (!Object.hasOwn(scopeRules, metricKey) && !SUM_KEYS.includes(metricKey)) return { ok: false, reason: 'Only calculated metrics support formula overrides.' };
  const layout = gridCatalog(), cells = {};
  for (let c = 0; c < 24; c++) {
    cells[addressOf(layout.periodRow, c)] = { type: 'number', value: c + 1 };
    for (const [, r] of layout.rowByKey) cells[addressOf(r, c)] = { type: 'number', value: c === 0 ? -100 : 25 + c };
  }
  const { bounds, namedRanges, keyByName } = planningFormulaContext(layout);
  const source = '=' + text;
  let compiled;
  try {
    compiled = compileFormula(source, bounds, namedRanges);
    for (const ref of compiled.references) {
      if (ref.kind !== 'name') continue;
      const name = ref.text.replace(/^@/, '').toLowerCase();
      if (name === 'period_index') continue;
      const key = keyByName.get(name);
      if (!key) throw Error('Unknown metric or driver identifier: ' + ref.text);
      if (key === metricKey) throw Error('Formula cannot reference itself (' + metricKey + ').');
    }
    const resultAddress = addressOf(layout.evalRow, 1);
    cells[resultAddress] = { type: 'formula', value: source };
    const sample = calculate({ ...bounds, cells }, undefined, { namedRanges, currentColumn: 1 })[resultAddress];
    if (sample.error && !['DIV_ZERO', 'NUMBER'].includes(sample.error)) throw Error('Formula could not be evaluated (' + sample.error + ').');
  }
  catch (err) { return { ok: false, reason: err.message }; }
  const draftInfo = inspectFormulaDraft(source, source.length, bounds, { namedRanges });
  if (samplePlan) {
    try { const candidate = structuredClone(samplePlan); candidate.overrides = { ...(candidate.overrides ?? {}), [metricKey]: text }; projectPlan(candidate); }
    catch (err) { return { ok: false, reason: err.message }; }
  }
  const identifiers = compiled.references.filter(ref => ref.kind === 'name').map(ref => ref.text.replace(/^@/, ''));
  return { ok: true, expression: text, compiledSample: source, draftInfo, identifiers: [...new Set(identifiers)], syntaxGuide: FORMULA_SYNTAX_GUIDE };
}

export function monthAt(start, index) {
  const [year, month] = start.split('-').map(Number), n = year * 12 + month - 1 + index;
  return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0');
}
function checkInputs(input, fields) {
  for (const [key, { unit, max, label }] of Object.entries(fields)) {
    const n = input[key];
    if (!Number.isFinite(n) || n < (unit === 'period' ? 1 : 0) || n > max || (['count', 'period'].includes(unit) && !Number.isInteger(n))) throw RangeError('Invalid ' + label);
  }
}
export function effectiveCloseMonth(plan) {
  const explicit = plan?.closeMonth || plan?.closePeriod;
  if (typeof explicit === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(explicit)) return explicit;
  if (!plan?.settlements || !/^\d{4}-(0[1-9]|1[0-2])$/.test(plan?.start ?? '')) return null;
  let lastCovered = null;
  for (let i = 0; i < 24; i++) { const p = monthAt(plan.start, i); if (actualAt(plan.settlements, p) !== null) lastCovered = p; }
  return lastCovered;
}
function applyOverrides(list, { colIdx, historyBooks, inputs, rules, preRules, ruleSeeds, fallbackSeries, layout }) {
  const meta = {}, seeds = ruleSeeds ?? inputs, pre = sheet(seeds, preRules ?? rules), reverseByAddress = new Map([...layout.rowByKey].flatMap(([key, row]) => Array.from({ length: 24 }, (_, col) => [addressOf(row, col), key])));
  for (const [k, expr] of list) {
    const cells = {};
    for (let c = 0; c < 24; c++) {
      cells[addressOf(layout.periodRow, c)] = { type: 'number', value: c + 1 };
      const src = c < colIdx ? historyBooks[c] : fallbackSeries[c];
      for (const [name, row] of layout.rowByKey) {
        const val = c === colIdx && Object.hasOwn(seeds, name) ? seeds[name] : src?.[name];
        cells[addressOf(row, c)] = { type: 'number', value: typeof val === 'number' && Number.isFinite(val) ? val : 0 };
      }
    }
    for (const [name, val] of Object.entries(pre.data)) if (layout.rowByKey.has(name)) cells[addressOf(layout.rowByKey.get(name), colIdx)] = { type: 'number', value: val ?? 0 };
    const { bounds, namedRanges } = planningFormulaContext(layout), source = '=' + expr;
    const compiled = compileFormula(source, bounds, namedRanges), evalAddr = addressOf(layout.evalRow, colIdx);
    cells[evalAddr] = { type: 'formula', value: source };
    const calc = calculate({ ...bounds, cells }, undefined, { namedRanges, currentColumn: colIdx }), res = calc[evalAddr];
    if (res.error && !['DIV_ZERO', 'NUMBER'].includes(res.error)) throw Error('Override calculation failed for ' + k + ' (' + res.error + ')');
    const references = [...compiled.dependencies].slice(0, 4).map(addr => ({ key: reverseByAddress.get(addr) ?? addr, address: addr, value: calc[addr]?.value ?? cells[addr]?.value ?? null }));
    if (res.value === null) rules[k] = { expression: expr, source: '=0 / 0' };
    else { const ovrKey = 'ovr_' + k; inputs[ovrKey] = res.value; rules[k] = { expression: expr, source: '=A' + (Object.keys({ ...inputs, ...rules }).indexOf(ovrKey) + 1) }; }
    meta[k] = { expr, value: res.value, source, references };
  }
  return meta;
}

export function projectPlan(plan) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(plan.start) || Number(plan.start.slice(0, 4)) < 1000 || Number(plan.start.slice(0, 4)) > 9997 ||
    !/^[A-Z]{3}$/.test(plan.currency) || !Array.isArray(plan.segments) || !plan.segments.length || plan.segments.length > 8 ||
    new Set(plan.segments.map(s => s.id)).size !== plan.segments.length) throw Error('Invalid planning horizon, currency or offers');
  const rawClose = plan.closeMonth ?? plan.closePeriod;
  if (rawClose != null && rawClose !== '' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(rawClose)) throw Error('Invalid close month');
  checkInputs(plan.company, COMPANY_INPUTS);
  for (const s of plan.segments) checkInputs(s, OFFER_INPUTS);
  const overrideEntries = Object.entries(plan.overrides && typeof plan.overrides === 'object' ? plan.overrides : {}).filter(([, v]) => String(v ?? '').trim());
  const baselineMonths = overrideEntries.length ? projectPlan({ ...plan, overrides: {} }) : null;
  const layout = overrideEntries.length ? gridCatalog() : null;
  const closeMonth = effectiveCloseMonth(plan), ledgerList = Array.isArray(plan.ledger) ? plan.ledger : [];
  const months = [], c = plan.company, segOverrides = [], compOverrides = [];
  for (const [k, raw] of overrideEntries) {
    const expr = String(raw).trim().replace(/^=/, '');
    const companyOnly = /\b(?:payroll|opex|result|ar|ap|receipts|paid|burn|cashFlow|cash|equipment|equity|assets|liabilitiesEquity|check|runway|IRR)\b/i.test(expr);
    (Object.hasOwn(SEGMENT_RULES, k) && !Object.hasOwn(COMPANY_RULES, k) && !companyOnly ? segOverrides : compOverrides).push([k, expr]);
  }
  for (let i = 0; i < 24; i++) {
    const period = monthAt(plan.start, i), isActual = Boolean(closeMonth && period <= closeMonth), last = months.at(-1);
    const segments = plan.segments.map((s, j) => {
      const prior = last?.segments[j].data;
      const segInputs = {
        opening: prior?.active ?? s.opening, priorCohort: prior?.original ?? s.opening,
        leads: i ? prior.leads * (1 + s.growth / 100) : s.leads, price: s.price, cost: s.cost, convert: s.convert, churn: s.churn, unitAcquisition: s.cac,
      };
      const activeSegRules = { ...SEGMENT_RULES };
      const metaMap = segOverrides.length ? applyOverrides(segOverrides, {
        colIdx: i, historyBooks: months.map(m => m.segments[j].data), inputs: segInputs, rules: activeSegRules, fallbackSeries: baselineMonths.map(m => m.segments[j].data), layout,
      }) : {};
      const { data, formulas } = sheet(segInputs, activeSegRules);
      for (const [k, m] of Object.entries(metaMap)) { data[k] = m.value; formulas[k] = { expression: m.expr, source: m.source, references: m.references, forecastFormula: m.expr }; }
      for (const f of Object.values(formulas)) {
        f.actualsFormula ??= isActual ? 'Closed period segment ledger (' + f.expression + ')' : 'Prior to Last Close: driver roll-forward';
        f.forecastFormula ??= f.expression;
      }
      const channel = CHANNELS.includes(s.channel) ? s.channel : (j % 2 === 0 ? 'Direct' : 'Partner');
      const region = REGIONS.includes(s.region) ? s.region : (j % 2 === 0 ? 'Domestic' : 'International');
      return { id: s.id, name: s.name, label: s.name, channel, region, data, formulas };
    });
    const extraCells = {}, rollupRules = {};
    SUM_KEYS.forEach((k, idx) => {
      segments.forEach((seg, j) => { extraCells[addressOf(idx, j + 1)] = { type: 'number', value: seg.data[k] }; });
      const startAddr = addressOf(idx, 1), endAddr = addressOf(idx, segments.length);
      rollupRules[k] = { expression: 'Sum across offers · ' + METRICS[k].label, source: `=SUM(${startAddr}:${endAddr})`, actualsFormula: isActual ? `Closed rollup SUM(${startAddr}:${endAddr})` : 'Sum across offers · ' + METRICS[k].label, forecastFormula: `SUM(${startAddr}:${endAddr})` };
    });
    const prior = last?.data, compRules = { ...rollupRules, ...COMPANY_RULES }, settled = isActual ? actualAt(plan.settlements, period) : null;
    const companyInputs = {
      staff: c.staff + (i + 1 >= c.hiring ? c.hires : 0), wages: c.wages, tools: c.tools, overhead: c.overhead, receivable: c.receivable, payable: c.payable,
      funding: i + 1 === c.funding ? c.finance : 0, capex: c.capex, priorAr: prior?.ar ?? 0, priorAp: prior?.ap ?? 0,
      priorCash: prior?.cash ?? c.openingCash, priorEquity: prior?.equity ?? c.openingCash, priorEquipment: prior?.equipment ?? 0,
    };
    let compMeta = {};
    if (compOverrides.length) {
      const prelim = sheet(companyInputs, compRules, extraCells, segments.length + 1);
      compMeta = applyOverrides(compOverrides, {
        colIdx: i, historyBooks: months.map(m => m.data), inputs: companyInputs, rules: compRules, preRules: COMPANY_RULES,
        ruleSeeds: { ...companyInputs, ...Object.fromEntries(SUM_KEYS.map(sk => [sk, prelim.data[sk]])) }, fallbackSeries: baselineMonths.map(m => m.data), layout,
      });
    }
    const { data, formulas } = sheet(companyInputs, compRules, extraCells, segments.length + 1);
    for (const [k, m] of Object.entries(compMeta)) { data[k] = m.value; formulas[k] = { expression: m.expr, source: m.source, references: m.references, forecastFormula: m.expr }; }
    data.settledActual = settled;
    const spending = data.burn + data.capex;
    data.runway = spending > 0 ? Math.max(0, data.cash) / spending : null;
    if (Math.abs(data.check) < 1e-7) data.check = 0;
    for (const [k, f] of Object.entries(formulas)) {
      f.actualsFormula ??= k === 'receipts' && settled !== null ? 'Reported settlement ledger (' + period + ')' : isActual ? 'Closed period (' + f.expression + ')' : 'Actuals through Last Close';
      f.forecastFormula ??= f.expression;
    }
    formulas.runway = { expression: 'Closing cash divided by operating burn plus equipment purchases, before any funding', actualsFormula: 'Closing cash / (burn + equipment purchases)', forecastFormula: 'cash / (burn + capex) (when above 0)' };
    const ledgerCount = ledgerList.filter(e => (e.period || String(e.date ?? '').slice(0, 7)) === period).length + (settled !== null ? 1 : 0);
    months.push({ period, isActual, isLastClose: period === closeMonth, ledgerCount, data, segments, formulas });
  }
  return months;
}

export function bucketPeriods(months, first, last, frequency) {
  const groups = [];
  for (const m of months.filter(m => m.period >= first && m.period <= last)) {
    const [y, n] = m.period.split('-'), label = frequency === 'year' ? y : frequency === 'quarter' ? y + ' Q' + Math.ceil(Number(n) / 3) : m.period;
    if (groups.at(-1)?.label !== label) groups.push({ label, months: [] });
    groups.at(-1).months.push(m);
  }
  for (const g of groups) { g.isActual = g.months.every(m => m.isActual); g.isLastClose = g.months.some(m => m.isLastClose); }
  return groups;
}
export function periodValue(group, key, segmentId) {
  if (!group?.months?.length || !METRICS[key]) return null;
  const rows = group.months.map(m => segmentId ? m.segments.find(s => s.id === segmentId)?.data : m.data);
  if (rows.some(r => r?.[key] === undefined)) return null;
  const agg = METRICS[key].aggregation;
  if (rows.length === 1 || agg === 'last') return rows.at(-1)[key];
  if (agg === 'first') return rows[0][key];
  if (agg === 'sum') {
    const cells = Object.fromEntries(rows.map((r, idx) => ['A' + (idx + 1), { type: 'number', value: r[key] ?? 0 }])), totalAddr = 'A' + (rows.length + 1);
    cells[totalAddr] = { type: 'formula', value: `=SUM(A1:A${rows.length})` };
    return calculate({ rows: rows.length + 1, columns: 1, cells })[totalAddr].value;
  }
  return sheet(Object.fromEntries(SUM_KEYS.map(k => [k, rows.reduce((n, r) => n + r[k], 0)])), RATIOS).data[key];
}
export function summarizePeriodSeries(groups, key, segmentId) {
  const values = groups.map(g => periodValue(g, key, segmentId)), finite = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!finite.length) return { total: null, average: null, changePct: null };
  const total = periodValue({ label: 'Total', months: groups.flatMap(g => g.months) }, key, segmentId);
  const cells = Object.fromEntries(finite.map((v, idx) => ['A' + (idx + 1), { type: 'number', value: v }])), sumAddr = 'A' + (finite.length + 1), avgAddr = 'A' + (finite.length + 2);
  cells[sumAddr] = { type: 'formula', value: `=SUM(A1:A${finite.length})` };
  cells[avgAddr] = { type: 'formula', value: `=${sumAddr} / ${finite.length}` };
  const calc = calculate({ rows: finite.length + 2, columns: 1, cells });
  const first = values.find(v => typeof v === 'number' && Number.isFinite(v)), last = [...values].reverse().find(v => typeof v === 'number' && Number.isFinite(v));
  return { total, average: calc[avgAddr].value, changePct: first != null && last != null && Math.abs(first) > 1e-9 ? ((last - first) / Math.abs(first)) * 100 : null };
}
/** Present value at a monthly rate, discounted to the end of each period however many months it covers. */
export const MONTHLY_DISCOUNT_RATE = 0.01;
export function computeSeriesFinance(groups, metricKey, discountRate = MONTHLY_DISCOUNT_RATE) {
  if (!Array.isArray(groups) || !groups.length || !METRICS[metricKey] || !Number.isFinite(discountRate)) return { npv: null, irr: null };
  const raw = groups.map(g => periodValue(g, metricKey));
  if (raw.every(v => v == null || !Number.isFinite(v))) return { npv: null, irr: null };
  const series = raw.map(v => (typeof v === 'number' && Number.isFinite(v) ? v : 0));
  const range = `${addressOf(0, 0)}:${addressOf(0, series.length - 1)}`;
  const irrAddr = addressOf(2, 0), cells = {};
  let elapsed = 0;
  const npv = series.reduce((sum, value, column) => { elapsed += groups[column].months?.length ?? 1; return sum + value / (1 + discountRate) ** elapsed; }, 0);
  series.forEach((value, column) => { cells[addressOf(0, column)] = { type: 'number', value }; });
  cells[irrAddr] = { type: 'formula', value: `=IRR(${range})` };
  const calc = calculate({ rows: 3, columns: Math.max(series.length, 1), cells });
  return {
    npv: Number.isFinite(npv) ? npv : null,
    irr: calc[irrAddr]?.error ? null : (calc[irrAddr]?.value ?? null),
  };
}

export function groupDimensionSlices(groups, metricKey, axis = 'offer') {
  if (!Array.isArray(groups) || !groups.length || !METRICS[metricKey]) return [];
  const axisLabel = { offer: 'OFFER', channel: 'CHANNEL', region: 'REGION', offer_channel: 'OFFER × CHANNEL' }[axis] ?? 'OFFER';
  const syncCount = linkedPagesForMetric(metricKey).length, firstSegs = groups[0]?.months?.[0]?.segments ?? [];
  if (!firstSegs.length || !Object.hasOwn(firstSegs[0].data, metricKey)) return [{ id: 'consolidated', label: 'All offers', axisLabel, values: groups.map(g => periodValue(g, metricKey)), syncCount }];
  const buckets = new Map(), add = (id, label, segId) => { if (!buckets.has(id)) buckets.set(id, { id, label, segIds: [] }); buckets.get(id).segIds.push(segId); };
  if (axis === 'channel' || axis === 'region') {
    const canon = axis === 'channel' ? CHANNELS : REGIONS, prop = axis, def = canon[0];
    for (const c of canon) for (const s of firstSegs.filter(x => x[prop] === c)) add(c, c, s.id);
    for (const s of firstSegs.filter(x => !canon.includes(x[prop]))) add(s[prop] || def, s[prop] || def, s.id);
  } else if (axis === 'offer_channel') {
    for (const s of firstSegs) add(`${s.id}:${s.channel ?? 'Direct'}`, `${s.name ?? s.label} · ${s.channel ?? 'Direct'}`, s.id);
  } else {
    for (const s of firstSegs) add(s.id, s.name ?? s.label, s.id);
  }
  const agg = METRICS[metricKey].aggregation;
  return [...buckets.values()].map(({ id, label, segIds }) => ({
    id, label, axisLabel, syncCount,
    values: groups.map(g => {
      if (segIds.length === 1) return periodValue(g, metricKey, segIds[0]);
      if (agg === 'weighted') return sheet(Object.fromEntries(SUM_KEYS.map(k => [k, g.months.reduce((sum, m) => sum + segIds.reduce((acc, sid) => acc + (m.segments.find(x => x.id === sid)?.data[k] ?? 0), 0), 0)])), RATIOS).data[metricKey];
      const monthSum = m => segIds.reduce((acc, sid) => acc + (m.segments.find(x => x.id === sid)?.data[metricKey] ?? 0), 0);
      if (agg === 'last') return monthSum(g.months.at(-1));
      if (agg === 'first') return monthSum(g.months[0]);
      const monthTotals = g.months.map(monthSum), cells = Object.fromEntries(monthTotals.map((v, idx) => ['A' + (idx + 1), { type: 'number', value: v }])), outAddr = 'A' + (monthTotals.length + 1);
      cells[outAddr] = { type: 'formula', value: `=SUM(A1:A${monthTotals.length})` };
      return calculate({ rows: monthTotals.length + 1, columns: 1, cells })[outAddr].value;
    }),
  }));
}
export function ledgerEntriesForCell(plan, metricKey, periodLabel, segmentId = null) {
  const effectiveKey = metricKey === 'revenue' ? 'recurring' : metricKey, candidates = [], seen = new Set(), overlaps = [];
  (Array.isArray(plan?.ledger) ? plan.ledger : []).forEach((e, idx) => {
    const id = typeof e?.id === 'string' && e.id ? e.id : `ledger-${idx + 1}`;
    if (seen.has(id) || id.startsWith('settlement:')) throw Error('Duplicate or reserved ledger entry ID.');
    const { merchantId, journalRevision, ...publicRow } = e;
    seen.add(id); candidates.push({ ...publicRow, id, period: e.period || String(e.date ?? '').slice(0, 7) });
  });
  if (plan?.settlements && !segmentId && (effectiveKey === 'receipts' || effectiveKey === 'recurring') && /^\d{4}-(0[1-9]|1[0-2])$/.test(plan?.start ?? '')) {
    for (let i = 0; i < 24; i++) {
      const p = monthAt(plan.start, i), settled = matchesPeriodBucket(p, periodLabel) ? actualAt(plan.settlements, p) : null, sid = `settlement:${p}`;
      // Settled sales can also be typed into the journal. Count the settlement once and leave that month's journal sales out.
      const typed = settled > 0 ? candidates.findIndex(c => c.id === `journal:${p}:sale`) : -1;
      if (typed >= 0) {
        const [excluded] = candidates.splice(typed, 1);
        overlaps.push({ period: p, journalAmount: excluded.amount, settlementAmount: settled, status: 'unverified' });
      }
      if (settled !== null && !seen.has(sid)) { seen.add(sid); candidates.push({ id: sid, date: `${p}-01`, period: p, account: 'Commerce settlements', metric: effectiveKey, segmentId: null, description: `Settled revenue period (${p})`, amount: settled }); }
    }
  }
  const cellTarget = `${effectiveKey}@${periodLabel || 'all'}${segmentId ? '#' + segmentId : ''}`;
  if (!candidates.length) return { entries: [], overlaps, total: 0, modeled: null, variance: null, reconciled: false };
  const byId = new Map(candidates.map(c => [c.id, c])), links = candidates.filter(c => c.metric === effectiveKey && matchesPeriodBucket(c.period, periodLabel) && (!segmentId || c.segmentId === segmentId)).map(c => ({ source: c.id, target: cellTarget, label: c.account }));
  const entries = createRecordRelation({ sources: candidates.map(c => c.id), targets: [cellTarget], links }).to(cellTarget).map(e => byId.get(e.source)).filter(Boolean);
  let total = 0, modeled = null;
  if (entries.length) {
    const cells = Object.fromEntries(entries.map((e, idx) => ['A' + (idx + 1), { type: 'number', value: e.amount }])), sumAddr = 'A' + (entries.length + 1);
    cells[sumAddr] = { type: 'formula', value: `=SUM(A1:A${entries.length})` }; total = calculate({ rows: entries.length + 1, columns: 1, cells })[sumAddr].value ?? 0;
  }
  if (METRICS[effectiveKey] && plan?.start && Array.isArray(plan?.segments) && plan.segments.length) {
    try { const months = projectPlan(plan).filter(m => matchesPeriodBucket(m.period, periodLabel)); if (months.length) modeled = periodValue({ label: String(periodLabel || 'All'), months }, effectiveKey, segmentId ?? undefined); } catch { modeled = null; }
  }
  return { entries, overlaps, total, modeled, variance: modeled != null ? total - modeled : null, reconciled: !overlaps.length && entries.length > 0 && modeled != null && Math.abs(total - modeled) <= 0.01 };
}
export function compareScenarioGroups(activeGroups, baselineGroups, keys) {
  const result = new Map();
  if (!Array.isArray(activeGroups) || !Array.isArray(keys)) return result;
  const baseList = Array.isArray(baselineGroups) ? baselineGroups : [];
  for (const key of keys) {
    if (!METRICS[key]) continue;
    const series = activeGroups.map((g, idx) => {
      const baseGroup = baseList.find(b => b.label === g.label) ?? baseList[idx], active = periodValue(g, key), baseline = baseGroup ? periodValue(baseGroup, key) : null, delta = active != null && baseline != null ? active - baseline : null;
      return { period: g.label, active, baseline, delta, deltaPct: delta != null && Math.abs(baseline) > 1e-9 ? (delta / Math.abs(baseline)) * 100 : null };
    });
    const activeTotal = summarizePeriodSeries(activeGroups, key).total, baselineTotal = baseList.length ? summarizePeriodSeries(baseList, key).total : null, deltaTotal = activeTotal != null && baselineTotal != null ? activeTotal - baselineTotal : null;
    Object.assign(series, { activeTotal, baselineTotal, deltaTotal, deltaPctTotal: deltaTotal != null && Math.abs(baselineTotal) > 1e-9 ? (deltaTotal / Math.abs(baselineTotal)) * 100 : null, periods: series });
    result.set(key, series);
  }
  return result;
}
export function executePlanningCommand(input, { plans, currentId } = {}) {
  const planList = plans instanceof Map ? [...plans.values()] : (Array.isArray(plans) ? plans : []), activePlan = planList.find(p => p.id === currentId) ?? planList[0];
  if (!activePlan) return { ok: false, tool: 'unknown', provenance: 'browser-local', summary: 'No local scenario loaded.', data: {} };
  let toolName = '', binding = '@planning', scope = '#workbook', rawArgs = {};
  if (typeof input === 'string') {
    const cmdMatch = /^\/?([a-z0-9._-]+)(.*)$/i.exec(input.trim()), rest = cmdMatch?.[2] ?? '', brace = rest.indexOf('{');
    toolName = cmdMatch?.[1] ?? ''; binding = rest.match(/@[a-z0-9_-]+/i)?.[0] ?? '@planning'; scope = rest.match(/#[a-z0-9_-]+/i)?.[0] ?? '#workbook';
    if (brace !== -1) { try { rawArgs = JSON.parse(rest.slice(brace)); } catch (err) { return { ok: false, tool: toolName, provenance: 'browser-local', summary: 'Invalid JSON command arguments: ' + err.message, data: {} }; } }
  } else if (input && typeof input === 'object') { toolName = String(input.name ?? input.tool ?? '').replace(/^\//, ''); rawArgs = input.arguments ?? input.args ?? {}; }
  const spec = PLANNING_TOOLS.find(t => t.name === toolName);
  if (!spec) return { ok: false, tool: toolName || 'unknown', provenance: 'browser-local', summary: 'Unsupported planning command: ' + (toolName || 'empty'), data: { tools: PLANNING_TOOLS.map(t => t.name) } };
  const args = { ...spec.defaultArgs, ...(rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) }, months = projectPlan(activePlan);
  const fromPeriod = typeof args.from === 'string' && months.some(m => m.period === args.from) ? args.from : months[0].period;
  const throughPeriod = typeof args.through === 'string' && months.some(m => m.period === args.through && m.period >= fromPeriod) ? args.through : months[Math.min(11, months.length - 1)].period;
  if (spec.name === 'planning.query.series') {
    const metric = Object.hasOwn(METRICS, args.metric) ? args.metric : 'recurring', frequency = ['month', 'quarter', 'year'].includes(args.frequency) ? args.frequency : 'month';
    const axis = ['offer', 'channel', 'region', 'offer_channel'].includes(args.axis) ? args.axis : 'offer', groups = bucketPeriods(months, fromPeriod, throughPeriod, frequency);
    const summary = summarizePeriodSeries(groups, metric), finance = { ...computeSeriesFinance(groups, metric), discountRatePerMonth: MONTHLY_DISCOUNT_RATE, irrPeriod: frequency }, slices = groupDimensionSlices(groups, metric, axis).map(s => ({ id: s.id, label: s.label, axisLabel: s.axisLabel, values: s.values }));
    return { ok: true, tool: spec.name, provenance: 'browser-local', summary: `${METRICS[metric].label} (${activePlan.name}) · Total ${formatValue(summary.total, METRICS[metric].unit, activePlan.currency)} across ${groups.length} periods`, data: { scenario: activePlan.name, binding, scope, metric, axis, frequency, summary, finance, series: groups.map(g => ({ period: g.label, value: periodValue(g, metric) })), slices } };
  }
  if (spec.name === 'planning.compare.scenarios') {
    const baselinePlan = planList.find(p => p.id === args.baselineId) ?? planList.find(p => p.id !== activePlan.id && p.currency === activePlan.currency) ?? activePlan;
    const frequency = ['month', 'quarter', 'year'].includes(args.frequency) ? args.frequency : 'quarter', reqKeys = Array.isArray(args.metrics) ? args.metrics.filter(k => Object.hasOwn(METRICS, k)) : [], keys = reqKeys.length ? reqKeys : ['recurring', 'result', 'cash'];
    const baseMonths = projectPlan(baselinePlan), baseFrom = baseMonths[0].period, baseThrough = baseMonths[Math.min(11, baseMonths.length - 1)].period;
    const cmp = compareScenarioGroups(bucketPeriods(months, fromPeriod, throughPeriod, frequency), bucketPeriods(baseMonths, baseFrom, baseThrough, frequency), keys);
    const comparisons = Object.fromEntries([...cmp.entries()].map(([k, arr]) => [k, { activeTotal: arr.activeTotal, baselineTotal: arr.baselineTotal, deltaTotal: arr.deltaTotal, deltaPctTotal: arr.deltaPctTotal, periods: [...arr] }]));
    return { ok: true, tool: spec.name, provenance: 'browser-local', summary: `Compared ${activePlan.name} vs ${baselinePlan.name} across ${keys.length} metrics (${frequency}).`, data: { activeScenario: activePlan.name, baselineScenario: baselinePlan.name, binding, scope, frequency, comparisons } };
  }
  if (spec.name === 'planning.explain.actuals') {
    const metric = Object.hasOwn(METRICS, args.metric) ? args.metric : 'receipts', period = (typeof args.period === 'string' && args.period.trim()) || effectiveCloseMonth(activePlan) || months[0].period, drill = ledgerEntriesForCell(activePlan, metric, period);
    return { ok: true, tool: spec.name, provenance: 'browser-local', summary: `${METRICS[metric].label} (${period}) · ${drill.entries.length} ledger entries (${formatValue(drill.total, METRICS[metric].unit, activePlan.currency)})`, data: { scenario: activePlan.name, binding, scope, metric, period, ...drill, upstream: buildDriverDag(metric).upstream } };
  }
  const driver = Object.hasOwn(OFFER_INPUTS, args.driver) || Object.hasOwn(COMPANY_INPUTS, args.driver) ? args.driver : 'price';
  const deltaPct = Number.isFinite(Number(args.deltaPct)) ? Number(args.deltaPct) : 10, factor = Math.max(0, 1 + deltaPct / 100), candidate = structuredClone(activePlan);
  if (Object.hasOwn(OFFER_INPUTS, driver)) { const f = OFFER_INPUTS[driver]; for (const s of candidate.segments) { const v = Math.min(f.max, s[driver] * factor); s[driver] = f.unit === 'count' ? Math.round(v) : v; } }
  else { const f = COMPANY_INPUTS[driver], v = Math.max(f.unit === 'period' ? 1 : 0, Math.min(f.max, candidate.company[driver] * factor)); candidate.company[driver] = ['count', 'period'].includes(f.unit) ? Math.round(v) : v; }
  const simMonths = projectPlan(candidate), baseEnd = months.at(-1).data, simEnd = simMonths.at(-1).data, cashDelta = simEnd.cash - baseEnd.cash, resultDelta = simEnd.result - baseEnd.result;
  return { ok: true, tool: spec.name, provenance: 'browser-local', summary: `Simulated ${driver} ${deltaPct >= 0 ? '+' : ''}${deltaPct}% · Closing cash delta ${formatValue(cashDelta, 'money', activePlan.currency)}`, data: { scenario: activePlan.name, binding, scope, driver, deltaPct, baselineClosingCash: baseEnd.cash, simulatedClosingCash: simEnd.cash, cashDelta, baselineClosingResult: baseEnd.result, simulatedClosingResult: simEnd.result, resultDelta } };
}
export function sensitivity(plan, index, band) {
  if (!Number.isInteger(index) || index < 0 || index >= 24 || !Number.isFinite(band) || band < 1 || band > 50) throw RangeError('Invalid sensitivity window');
  const baseline = projectPlan(plan)[index].data.result;
  return ['price', 'cost', 'cac', 'leads', 'churn', 'convert'].map(key => {
    const shift = factor => { const changed = structuredClone(plan); for (const s of changed.segments) { const v = Math.min(OFFER_INPUTS[key].max, s[key] * factor); s[key] = OFFER_INPUTS[key].unit === 'count' ? Math.round(v) : v; } return projectPlan(changed)[index].data.result - baseline; };
    const lower = shift(1 - band / 100), upper = shift(1 + band / 100);
    return { key, lower, upper, swing: Math.abs(upper - lower) };
  }).sort((a, b) => b.swing - a.swing);
}

export function readSettlementPeriod(report, currency, minorDigits) {
  const { startInclusiveMs: start, endExclusiveMs: end, lines } = report ?? {};
  if (report?.ok !== true || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end ||
    end > 8640000000000000 || !Array.isArray(lines) || lines.length > 500 || report.lineCount !== lines.length) {
    throw Error('Expected a complete Commerce revenue period report with up to 500 lines');
  }
  if (!Object.hasOwn(CURRENCIES, currency) || minorDigits !== CURRENCIES[currency].decimals)
    throw Error('Unknown settlement currency or scale.');
  const filter = report.currencyFilter;
  if (filter != null && (typeof filter !== 'string' || !/^[A-Z]{3}$/.test(filter))) throw Error('Invalid currency filter.');
  const ids = new Set(), amounts = {}, byMonth = {}, buckets = new Map();
  for (const line of lines) {
    if (!line || typeof line.settlementId !== 'string' || !line.settlementId || ids.has(line.settlementId) ||
      typeof line.currency !== 'string' || !/^[A-Z]{3}$/.test(line.currency) || (filter != null && line.currency !== filter) || !Number.isSafeInteger(line.recordedAtMs) || line.recordedAtMs < start || line.recordedAtMs >= end ||
      new Date(line.recordedAtMs).toISOString() !== line.recordedAt || !Number.isSafeInteger(line.settledAmountMinor) || line.settledAmountMinor < 0 ||
      !Number.isSafeInteger(line.markupMinor) || line.markupMinor < 0 || line.markupMinor > line.settledAmountMinor) {
      throw Error('Invalid or duplicate settlement line');
    }
    ids.add(line.settlementId);
    const bucket = buckets.get(line.currency) ?? { lineCount: 0, settledAmountMinor: 0, summedMarkupMinor: 0 };
    bucket.lineCount++;
    bucket.settledAmountMinor += line.settledAmountMinor;
    bucket.summedMarkupMinor += line.markupMinor;
    if (!Number.isSafeInteger(bucket.settledAmountMinor) || !Number.isSafeInteger(bucket.summedMarkupMinor)) throw Error('Settlement total exceeds precision');
    buckets.set(line.currency, bucket);
    if (line.currency !== currency) continue;
    const month = line.recordedAt.slice(0, 7);
    amounts[month] = (amounts[month] ?? 0) + line.settledAmountMinor;
    if (!Number.isSafeInteger(amounts[month])) throw Error('Settlement total exceeds precision');
    byMonth[month] = amounts[month] / 10 ** minorDigits;
  }
  const expected = buckets.size > 1 ? null : buckets.values().next().value?.summedMarkupMinor ?? 0;
  const reported = report.totalsByCurrency;
  if (report.summedMarkupMinor !== expected || (reported === undefined && buckets.size > 1) ||
      (reported !== undefined && (!reported || typeof reported !== 'object' || Array.isArray(reported) ||
       Object.keys(reported).length !== buckets.size || [...buckets].some(([code, bucket]) =>
         Object.entries(bucket).some(([key, value]) => reported[code]?.[key] !== value)))))
    throw Error('Settlement report total mismatch');
  // Only a selected currency with evidence of coverage can establish a zero in an empty full month.
  const covered = filter === currency || buckets.has(currency);
  return { start, end, byMonth, lineCount: buckets.get(currency)?.lineCount ?? 0, currency, covered };
}

export function actualAt(snapshot, period) {
  if (!snapshot || Date.parse(period + '-01T00:00:00Z') < snapshot.start || Date.parse(monthAt(period, 1) + '-01T00:00:00Z') > snapshot.end) return null;
  return snapshot.byMonth[period] ?? (snapshot.covered === true ? 0 : null);
}

export function cohortCount(months, cohort, at, segmentId) {
  if (at < cohort) return null;
  return months[cohort].segments.filter(s => !segmentId || s.id === segmentId).reduce((sum, s) => {
    let active = s.data.added;
    for (let i = cohort + 1; i <= at; i++) active *= 1 - months[i].segments.find(row => row.id === s.id).data.churn / 100;
    return sum + active;
  }, 0);
}
