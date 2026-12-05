import { calculate, extractFormulaReferences, inspectFormulaDraft, listFunctions } from './formula.mjs';
import { addressOf } from './schema.mjs';
import { METRICS, OFFER_INPUTS, COMPANY_INPUTS } from './planning-catalog.js';

export const SUM_KEYS = Object.freeze(['opening', 'leads', 'added', 'lost', 'active', 'recurring', 'runRate', 'service', 'acquisition', 'margin', 'original']);
export const RATIOS = Object.freeze({
  arpu: 'recurring / active',
  churnRate: 'lost / opening * 100',
  marginRate: 'margin / recurring * 100',
  cac: 'acquisition / added',
  lifetime: 'margin / active / (lost / opening)',
  multiple: 'lifetime / cac',
  conversion: 'added / leads * 100',
});
export const SEGMENT_RULES = Object.freeze({
  added: 'leads * convert / 100',
  lost: 'opening * churn / 100',
  active: 'opening + added - lost',
  recurring: 'active * price',
  runRate: 'recurring * 12',
  service: 'active * cost',
  acquisition: 'added * unitAcquisition',
  margin: 'recurring - service',
  original: 'priorCohort * (1 - churn / 100)',
  ...RATIOS,
});
export const COMPANY_RULES = Object.freeze({
  payroll: 'staff * wages',
  opex: 'payroll + tools + overhead + acquisition',
  result: 'margin - opex',
  ar: 'recurring * receivable / 100',
  ap: 'service * payable / 100',
  receipts: 'recurring - ar + priorAr',
  paid: 'service - ap + priorAp',
  burn: 'paid + opex - receipts',
  cashFlow: 'funding - capex - burn',
  cash: 'priorCash + cashFlow',
  equipment: 'priorEquipment + capex',
  equity: 'priorEquity + funding + result',
  assets: 'cash + ar + equipment',
  liabilitiesEquity: 'ap + equity',
  check: 'assets - liabilitiesEquity',
  ...RATIOS,
});

export function installedWorkbookFunctions() {
  return listFunctions();
}

// Each bounded worksheet evaluates one segment or consolidated book for one month via agentic-sheets.
function sheet(inputs, rules, extraCells = {}, boundsCols = 1) {
  const cells = { ...extraCells }, addresses = {}, formulas = {}, names = Object.keys({ ...inputs, ...rules });
  names.forEach((key, i) => { addresses[key] = 'A' + (i + 1); });
  for (const [key, num] of Object.entries(inputs)) cells[addresses[key]] = { type: 'number', value: num };
  const bounds = { rows: Math.max(names.length, 1), columns: Math.max(boundsCols, 1) };
  for (const [key, spec] of Object.entries(rules)) {
    const raw = typeof spec === 'string' ? { expression: spec } : spec;
    const source = raw.source ?? ('=' + raw.expression.replace(/[a-zA-Z][a-zA-Z0-9]*/g, name => {
      if (name.toUpperCase() === 'SUM') return 'SUM';
      if (!addresses[name]) throw Error('Unknown planning input ' + name);
      return addresses[name];
    }));
    cells[addresses[key]] = { type: 'formula', value: source };
    const extracted = extractFormulaReferences(source, bounds);
    formulas[key] = { ...raw, source, spans: extracted };
  }
  const values = calculate({ ...bounds, cells });
  const data = {};
  for (const key of names) {
    const value = values[addresses[key]];
    if (value.error && value.error !== 'DIV_ZERO') throw Error('Planning calculation failed for ' + key + ' (' + value.error + ')');
    data[key] = value.value;
    if (data[key] !== null && (!Number.isFinite(data[key]) || Math.abs(data[key]) > 9e13)) throw RangeError('Plan exceeds the supported numeric range');
  }
  const reverse = Object.fromEntries(Object.entries(addresses).map(([k, addr]) => [addr, k]));
  for (const info of Object.values(formulas)) {
    const named = [...new Set((info.expression.match(/[a-zA-Z][a-zA-Z0-9]*/g) ?? []).filter(k => addresses[k]))];
    if (named.length) {
      info.references = named.map(key => ({ key, address: addresses[key], value: data[key] }));
    } else {
      info.references = info.spans.flatMap(ref => ref.addresses.map(addr => ({
        key: reverse[addr] ?? addr,
        address: addr,
        value: values[addr]?.value ?? cells[addr]?.value ?? null,
      })));
    }
  }
  return { data, formulas, addresses };
}

export function previewFormulaOverride(metricKey, expression, samplePlan) {
  const text = String(expression ?? '').trim().replace(/^=/, '');
  if (!text || text.length > 180) return { ok: false, reason: 'Enter a formula expression up to 180 characters.' };
  const scopeRules = Object.hasOwn(COMPANY_RULES, metricKey) ? COMPANY_RULES : SEGMENT_RULES;
  if (!Object.hasOwn(scopeRules, metricKey) && !SUM_KEYS.includes(metricKey)) {
    return { ok: false, reason: 'Only calculated metrics support formula overrides.' };
  }
  const known = new Set([...Object.keys(OFFER_INPUTS), ...Object.keys(COMPANY_INPUTS), ...Object.keys(METRICS),
    'priorCohort', 'unitAcquisition', 'priorAr', 'priorAp', 'priorCash', 'priorEquity', 'priorEquipment']);
  const identifiers = (text.match(/[a-zA-Z][a-zA-Z0-9]*/g) ?? []).filter(t => t.toUpperCase() !== 'SUM');
  const unknown = identifiers.find(id => !known.has(id));
  if (unknown) return { ok: false, reason: 'Unknown metric or driver identifier: ' + unknown };
  if (identifiers.includes(metricKey)) return { ok: false, reason: 'Formula cannot reference itself (' + metricKey + ').' };
  const addrMap = {};
  identifiers.forEach((id, idx) => { addrMap[id] = 'A' + (idx + 1); });
  const draftSource = '=' + text.replace(/[a-zA-Z][a-zA-Z0-9]*/g, t => t.toUpperCase() === 'SUM' ? 'SUM' : addrMap[t]);
  const draftInfo = inspectFormulaDraft(draftSource, draftSource.length, { rows: Math.max(identifiers.length + 4, 32), columns: 16 });
  if (samplePlan) {
    try {
      const candidate = structuredClone(samplePlan);
      candidate.overrides = { ...(candidate.overrides ?? {}), [metricKey]: text };
      projectPlan(candidate);
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  }
  return { ok: true, expression: text, compiledSample: draftSource, draftInfo, identifiers };
}

export function monthAt(start, index) {
  const [year, month] = start.split('-').map(Number), n = year * 12 + month - 1 + index;
  return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0');
}

function checkInputs(input, fields) {
  for (const [key, { unit, max, label }] of Object.entries(fields)) {
    const n = input[key];
    if (!Number.isFinite(n) || n < (unit === 'period' ? 1 : 0) || n > max ||
      (['count', 'period'].includes(unit) && !Number.isInteger(n))) throw RangeError('Invalid ' + label);
  }
}

export function effectiveCloseMonth(plan) {
  if (typeof plan?.closeMonth === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(plan.closeMonth)) return plan.closeMonth;
  if (!plan?.settlements || !/^\d{4}-(0[1-9]|1[0-2])$/.test(plan?.start ?? '')) return null;
  let lastCovered = null;
  for (let i = 0; i < 24; i++) {
    const p = monthAt(plan.start, i);
    if (actualAt(plan.settlements, p) !== null) lastCovered = p;
  }
  return lastCovered;
}

export function projectPlan(plan) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(plan.start) || Number(plan.start.slice(0, 4)) < 1000 || Number(plan.start.slice(0, 4)) > 9997 ||
    !/^[A-Z]{3}$/.test(plan.currency) || !Array.isArray(plan.segments) || !plan.segments.length || plan.segments.length > 8 ||
    new Set(plan.segments.map(s => s.id)).size !== plan.segments.length) throw Error('Invalid planning horizon, currency or offers');
  if (plan.closeMonth != null && plan.closeMonth !== '' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(plan.closeMonth)) throw Error('Invalid close month');
  checkInputs(plan.company, COMPANY_INPUTS);
  for (const s of plan.segments) checkInputs(s, OFFER_INPUTS);
  const overrides = plan.overrides && typeof plan.overrides === 'object' ? plan.overrides : {};
  const closeMonth = effectiveCloseMonth(plan);
  const months = [], c = plan.company;
  for (let i = 0; i < 24; i++) {
    const period = monthAt(plan.start, i);
    const isActual = Boolean(closeMonth && period <= closeMonth);
    const last = months.at(-1);
    const segRules = { ...SEGMENT_RULES };
    for (const [k, expr] of Object.entries(overrides)) {
      if (Object.hasOwn(SEGMENT_RULES, k) && !Object.hasOwn(COMPANY_RULES, k)) segRules[k] = String(expr);
    }
    const segments = plan.segments.map((s, j) => {
      const prior = last?.segments[j].data;
      const { data, formulas } = sheet({
        opening: prior?.active ?? s.opening,
        priorCohort: prior?.original ?? s.opening,
        leads: i ? prior.leads * (1 + s.growth / 100) : s.leads,
        price: s.price,
        cost: s.cost,
        convert: s.convert,
        churn: s.churn,
        unitAcquisition: s.cac,
      }, segRules);
      for (const [k, f] of Object.entries(formulas)) {
        f.actualsFormula = isActual ? 'Closed period segment ledger (' + f.expression + ')' : 'Prior to Last Close: driver roll-forward';
        f.forecastFormula = f.expression;
      }
      return { id: s.id, label: s.name, data, formulas };
    });

    // Build 2D multi-column rollup cells in columns B..(B + segments.length - 1) and evaluate SUM(B<r>:<end><r>) in column A!
    const extraCells = {};
    const rollupRules = {};
    SUM_KEYS.forEach((k, idx) => {
      segments.forEach((seg, j) => {
        extraCells[addressOf(idx, j + 1)] = { type: 'number', value: seg.data[k] };
      });
      const startAddr = addressOf(idx, 1), endAddr = addressOf(idx, segments.length);
      rollupRules[k] = {
        expression: 'Sum across offers · ' + METRICS[k].label,
        source: `=SUM(${startAddr}:${endAddr})`,
        actualsFormula: isActual ? `Closed rollup SUM(${startAddr}:${endAddr})` : 'Sum across offers · ' + METRICS[k].label,
        forecastFormula: `SUM(${startAddr}:${endAddr})`,
      };
    });

    const prior = last?.data;
    const compRules = { ...rollupRules, ...COMPANY_RULES };
    for (const [k, expr] of Object.entries(overrides)) {
      if (Object.hasOwn(COMPANY_RULES, k)) compRules[k] = String(expr);
    }
    const settled = isActual ? actualAt(plan.settlements, period) : null;
    const companyInputs = {
      staff: c.staff + (i + 1 >= c.hiring ? c.hires : 0),
      wages: c.wages,
      tools: c.tools,
      overhead: c.overhead,
      receivable: c.receivable,
      payable: c.payable,
      funding: i + 1 === c.funding ? c.finance : 0,
      capex: c.capex,
      priorAr: prior?.ar ?? 0,
      priorAp: prior?.ap ?? 0,
      priorCash: prior?.cash ?? c.openingCash,
      priorEquity: prior?.equity ?? c.openingCash,
      priorEquipment: prior?.equipment ?? 0,
    };
    const { data, formulas } = sheet(companyInputs, compRules, extraCells, segments.length + 1);
    data.settledActual = settled;
    data.runway = data.burn > 0 ? Math.max(0, data.cash) / data.burn : null;
    if (Math.abs(data.check) < 1e-7) data.check = 0;
    for (const [k, f] of Object.entries(formulas)) {
      f.actualsFormula ??= k === 'receipts' && settled !== null
        ? 'Reported settlement ledger (' + period + ')'
        : isActual ? 'Closed period (' + f.expression + ')' : 'Actuals through Last Close';
      f.forecastFormula ??= f.expression;
    }
    formulas.runway = {
      expression: 'Positive closing cash divided by positive operating burn',
      actualsFormula: 'Closing cash / positive burn',
      forecastFormula: 'cash / burn (when burn > 0)',
    };
    months.push({ period, isActual, isLastClose: period === closeMonth, data, segments, formulas });
  }
  return months;
}

export function bucketPeriods(months, first, last, frequency) {
  const groups = [];
  for (const m of months.filter(m => m.period >= first && m.period <= last)) {
    const [y, n] = m.period.split('-');
    const label = frequency === 'year' ? y : frequency === 'quarter' ? y + ' Q' + Math.ceil(Number(n) / 3) : m.period;
    if (groups.at(-1)?.label !== label) groups.push({ label, months: [] });
    groups.at(-1).months.push(m);
  }
  for (const g of groups) {
    g.isActual = g.months.every(m => m.isActual);
    g.isLastClose = g.months.some(m => m.isLastClose);
  }
  return groups;
}

export function periodValue(group, key, segmentId) {
  const rows = group.months.map(m => segmentId ? m.segments.find(s => s.id === segmentId)?.data : m.data);
  if (rows.some(r => r?.[key] === undefined)) return null;
  const aggregation = METRICS[key].aggregation;
  if (rows.length === 1 || aggregation === 'last') return rows.at(-1)[key];
  if (aggregation === 'first') return rows[0][key];
  if (aggregation === 'sum') {
    const cells = Object.fromEntries(rows.map((r, idx) => ['A' + (idx + 1), { type: 'number', value: r[key] ?? 0 }]));
    const totalAddr = 'A' + (rows.length + 1);
    cells[totalAddr] = { type: 'formula', value: `=SUM(A1:A${rows.length})` };
    return calculate({ rows: rows.length + 1, columns: 1, cells })[totalAddr].value;
  }
  // Exposure-weighted period ratios use raw numerators and denominators evaluated via agentic-sheets.
  const totals = Object.fromEntries(SUM_KEYS.map(k => [k, rows.reduce((n, r) => n + r[k], 0)]));
  return sheet(totals, RATIOS).data[key];
}

export function summarizePeriodSeries(groups, key, segmentId) {
  const values = groups.map(g => periodValue(g, key, segmentId));
  const finite = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!finite.length) return { total: null, average: null, changePct: null };
  const allMonths = { label: 'Total', months: groups.flatMap(g => g.months) };
  const total = periodValue(allMonths, key, segmentId);
  const cells = Object.fromEntries(finite.map((v, idx) => ['A' + (idx + 1), { type: 'number', value: v }]));
  const sumAddr = 'A' + (finite.length + 1), avgAddr = 'A' + (finite.length + 2);
  cells[sumAddr] = { type: 'formula', value: `=SUM(A1:A${finite.length})` };
  cells[avgAddr] = { type: 'formula', value: `=${sumAddr} / ${finite.length}` };
  const calc = calculate({ rows: finite.length + 2, columns: 1, cells });
  const first = values.find(v => typeof v === 'number' && Number.isFinite(v));
  const last = [...values].reverse().find(v => typeof v === 'number' && Number.isFinite(v));
  const changePct = first != null && last != null && Math.abs(first) > 1e-9 ? ((last - first) / Math.abs(first)) * 100 : null;
  return { total, average: calc[avgAddr].value, changePct };
}

export function selectionStats(values) {
  const finite = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!finite.length) return { count: 0, sum: null, avg: null, min: null, max: null };
  const cells = Object.fromEntries(finite.slice(0, 500).map((v, idx) => ['A' + (idx + 1), { type: 'number', value: v }]));
  const n = Math.min(finite.length, 500), sumAddr = 'A' + (n + 1);
  cells[sumAddr] = { type: 'formula', value: `=SUM(A1:A${n})` };
  const sum = finite.length <= 500
    ? calculate({ rows: n + 1, columns: 1, cells })[sumAddr].value
    : finite.reduce((a, b) => a + b, 0);
  return {
    count: finite.length,
    sum,
    avg: sum / finite.length,
    min: Math.min(...finite),
    max: Math.max(...finite),
  };
}

export function sensitivity(plan, index, band) {
  if (!Number.isInteger(index) || index < 0 || index >= 24 || !Number.isFinite(band) || band < 1 || band > 50) throw RangeError('Invalid sensitivity window');
  const baseline = projectPlan(plan)[index].data.result;
  return ['price', 'cost', 'cac', 'leads', 'churn', 'convert'].map(key => {
    const shift = factor => {
      const changed = structuredClone(plan);
      for (const s of changed.segments) {
        const v = Math.min(OFFER_INPUTS[key].max, s[key] * factor);
        s[key] = OFFER_INPUTS[key].unit === 'count' ? Math.round(v) : v;
      }
      return projectPlan(changed)[index].data.result - baseline;
    };
    const lower = shift(1 - band / 100), upper = shift(1 + band / 100);
    return { key, lower, upper, swing: Math.abs(upper - lower) };
  }).sort((a, b) => b.swing - a.swing);
}

// Only complete UTC months from a supplied period report are comparable to a plan month.
export function readSettlementPeriod(report, currency, minorDigits) {
  const { startInclusiveMs: start, endExclusiveMs: end, lines } = report ?? {};
  if (report?.ok !== true || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end ||
    end > 8640000000000000 || !Array.isArray(lines) || lines.length > 500 || report.lineCount !== lines.length) {
    throw Error('Expected a complete Commerce revenue period report with up to 500 lines');
  }
  const ids = new Set(), amounts = {}, byMonth = {};
  let markup = 0;
  for (const line of lines) {
    if (!line || typeof line.settlementId !== 'string' || !line.settlementId || ids.has(line.settlementId) ||
      !/^[A-Z]{3}$/.test(line.currency) || !Number.isSafeInteger(line.recordedAtMs) || line.recordedAtMs < start || line.recordedAtMs >= end ||
      new Date(line.recordedAtMs).toISOString() !== line.recordedAt || !Number.isSafeInteger(line.settledAmountMinor) || line.settledAmountMinor < 0 ||
      !Number.isSafeInteger(line.markupMinor) || line.markupMinor < 0 || line.markupMinor > line.settledAmountMinor) {
      throw Error('Invalid or duplicate settlement line');
    }
    ids.add(line.settlementId);
    markup += line.markupMinor;
    if (line.currency !== currency) continue;
    const month = line.recordedAt.slice(0, 7);
    amounts[month] = (amounts[month] ?? 0) + line.settledAmountMinor;
    if (!Number.isSafeInteger(amounts[month])) throw Error('Settlement total exceeds precision');
    byMonth[month] = amounts[month] / 10 ** minorDigits;
  }
  if (!Number.isSafeInteger(markup) || report.summedMarkupMinor !== markup) throw Error('Settlement report total mismatch');
  return { start, end, byMonth, lineCount: lines.length, currency };
}

export function actualAt(snapshot, period) {
  if (!snapshot || Date.parse(period + '-01T00:00:00Z') < snapshot.start ||
    Date.parse(monthAt(period, 1) + '-01T00:00:00Z') > snapshot.end) return null;
  return snapshot.byMonth[period] ?? 0;
}

export function cohortCount(months, cohort, at, segmentId) {
  if (at < cohort) return null;
  const origin = months[cohort].segments.filter(s => !segmentId || s.id === segmentId);
  return origin.reduce((sum, s) => {
    let active = s.data.added;
    for (let i = cohort + 1; i <= at; i++) {
      const m = months[i].segments.find(row => row.id === s.id);
      active *= 1 - m.data.churn / 100;
    }
    return sum + active;
  }, 0);
}
