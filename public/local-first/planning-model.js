import { calculate, extractFormulaReferences, inspectFormulaDraft, listFunctions } from './formula.mjs';
import { addressOf, coordinate } from './schema.mjs';
import { createRecordRelation } from './record-links.js';
import {
  METRICS, OFFER_INPUTS, COMPANY_INPUTS, CHANNELS, REGIONS,
  PLANNING_TOOLS, linkedPagesForMetric, formatValue, EXTRA_WORKBOOK_FNS,
  buildDriverDag, parseLedgerImport, matchesPeriodBucket,
} from './planning-catalog.js';
export { buildDriverDag, parseLedgerImport };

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

const FN_NAMES = new Set(['SUM', 'LAG', 'LEAD', 'YTD', 'ROLLING_SUM', 'ROLLING_AVG', 'NPV', 'IRR']);
export const FORMULA_SYNTAX_GUIDE = 'Supports scalar metrics/drivers, PERIOD_INDEX (1..24), <metric>_ROW / @<metric>_SERIES / A<row>:L<row>, and SUM, LAG, LEAD, YTD, ROLLING_SUM, ROLLING_AVG, NPV, IRR.';

export function installedWorkbookFunctions() {
  const byName = new Map(listFunctions().map(fn => [fn.name, fn]));
  for (const fn of EXTRA_WORKBOOK_FNS) if (!byName.has(fn.name)) byName.set(fn.name, fn);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function gridCatalog() {
  const extra = [...Object.keys(OFFER_INPUTS), ...Object.keys(COMPANY_INPUTS),
    'priorCohort', 'unitAcquisition', 'priorAr', 'priorAp', 'priorCash', 'priorEquity', 'priorEquipment'].filter(k => !Object.hasOwn(METRICS, k));
  const allKeys = [...new Set([...Object.keys(METRICS), ...extra])];
  const rowByKey = new Map(allKeys.map((k, idx) => [k, idx])), periodRow = allKeys.length;
  return { rowByKey, periodRow, evalRow: periodRow + 1, scratchStart: periodRow + 2 };
}

function solveIrr(values) {
  if (!values.some(v => v > 0) || !values.some(v => v < 0)) return null;
  const f = r => values.reduce((acc, cf, t) => acc + cf / ((1 + r) ** (t + 1)), 0);
  const pts = [-0.99, -0.9, -0.75, -0.5, -0.25, -0.1, 0, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10];
  for (let i = 0; i <= 200; i++) pts.push(-0.99 + (10.99 * i) / 200);
  pts.sort((a, b) => a - b);
  let lo = null, hi = null, fLo = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], fa = f(a), fb = f(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (Math.abs(fa) <= 1e-12) return a;
    if (Math.abs(fb) <= 1e-12) return b;
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { lo = a; hi = b; fLo = fa; break; }
  }
  if (lo === null) return null;
  for (let iter = 0; iter < 64; iter++) {
    const mid = (lo + hi) / 2, fMid = f(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) <= 1e-9 || (hi - lo) / 2 <= 1e-9) return mid;
    if ((fLo < 0 && fMid < 0) || (fLo > 0 && fMid > 0)) { lo = mid; fLo = fMid; } else hi = mid;
  }
  return (lo + hi) / 2;
}
function splitCallArgs(inner) {
  const args = []; let depth = 0, start = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '(') depth++; else if (ch === ')' && --depth < 0) throw Error('Unbalanced parentheses');
    else if (ch === ',' && depth === 0) { args.push(inner.slice(start, i).trim()); start = i + 1; }
  }
  if (depth !== 0) throw Error('Unbalanced parentheses');
  const tail = inner.slice(start).trim(); if (tail || args.length) args.push(tail);
  return args;
}
function contiguousChunks(addrs, bounds) {
  if (!addrs.length) return [];
  const coords = addrs.map(a => ({ addr: a, ...coordinate(a, bounds) })), spans = [];
  let start = coords[0], prev = coords[0];
  for (let i = 1; i < coords.length; i++) {
    const cur = coords[i];
    if (cur.row === prev.row && cur.column === prev.column + 1) { prev = cur; continue; }
    spans.push(`SUM(${start.addr}:${prev.addr})`); start = prev = cur;
  }
  spans.push(`SUM(${start.addr}:${prev.addr})`);
  return spans;
}

function compile2DOverride(rawExpr, { colIdx, horizon = 24, cells, layout, metricKey }) {
  const bounds = { rows: layout.scratchStart + 16, columns: horizon }, scalarRefs = [];
  let scratchRow = layout.scratchStart;
  const resolveRange = rawRange => {
    const token = rawRange.trim(), alias = /^@?([A-Za-z][A-Za-z0-9]*)_(?:SERIES|ROW)$/i.exec(token);
    if (alias) {
      const k = [...layout.rowByKey.keys()].find(x => x.toLowerCase() === alias[1].toLowerCase());
      if (!k) throw Error('Unknown metric or driver identifier: ' + token);
      return Array.from({ length: horizon }, (_, c) => addressOf(layout.rowByKey.get(k), c));
    }
    const rect = /^(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2}):(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2})$/.exec(token);
    if (rect) {
      const a = coordinate(rect[1].replaceAll('$', '').toUpperCase(), bounds), b = coordinate(rect[2].replaceAll('$', '').toUpperCase(), bounds), out = [];
      if (b.row < a.row || b.column < a.column) throw Error('Invalid range: ' + token);
      for (let r = a.row; r <= b.row; r++) for (let c = a.column; c <= b.column; c++) out.push(addressOf(r, c));
      return out;
    }
    const bare = token.replace(/^@/, '');
    if (layout.rowByKey.has(bare)) return Array.from({ length: horizon }, (_, c) => addressOf(layout.rowByKey.get(bare), c));
    throw Error('Expected series range: ' + token);
  };
  const evalScalarArg = argText => {
    const t = argText.trim();
    if (/^PERIOD_INDEX$/i.test(t)) return colIdx + 1;
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) return Number(t);
    const probeAddr = addressOf(scratchRow++, 0);
    const out = calculate({ rows: Math.max(bounds.rows, scratchRow + 1), columns: horizon, cells: { ...cells, [probeAddr]: { type: 'formula', value: '=' + lowerExpr(t) } } })[probeAddr];
    if (out?.error || typeof out?.value !== 'number') throw Error('Invalid numeric argument: ' + t);
    return out.value;
  };
  function lowerCalls(input) {
    let s = input.replace(/\bSUM\s*\(\s*(@?[A-Za-z][A-Za-z0-9]*_(?:SERIES|ROW))\s*\)/gi, (_, tok) => `(${contiguousChunks(resolveRange(tok), bounds).join(' + ') || '0'})`);
    for (let guard = 0; guard < 32; guard++) {
      const match = /\b(LAG|LEAD|YTD|ROLLING_SUM|ROLLING_AVG|NPV|IRR)\s*\(/i.exec(s);
      if (!match) break;
      const fn = match[1].toUpperCase(), openIdx = match.index + match[0].length - 1;
      let depth = 1, closeIdx = openIdx + 1;
      while (closeIdx < s.length && depth > 0) { depth += s[closeIdx] === '(' ? 1 : s[closeIdx] === ')' ? -1 : 0; closeIdx++; }
      if (depth !== 0) throw Error('Unbalanced parentheses in ' + fn);
      const args = splitCallArgs(s.slice(openIdx + 1, closeIdx - 1));
      let rep;
      if (fn === 'LAG' || fn === 'LEAD') {
        if (args.length < 2 || args.length > 4) throw Error(fn + ' expects (range, index, offset[, fallback])');
        const addrs = resolveRange(args[0]), hasIdx = args.length >= 3, idx = Math.round(hasIdx ? evalScalarArg(args[1]) : colIdx + 1);
        const offset = Math.round(evalScalarArg(hasIdx ? args[2] : args[1])), fallback = args.length === 4 ? lowerExpr(args[3]) : '0';
        const target = fn === 'LAG' ? idx - 1 - offset : idx - 1 + offset;
        rep = target >= 0 && target < addrs.length ? `(${addrs[target]})` : `(${fallback})`;
      } else if (fn === 'YTD') {
        if (args.length < 1 || args.length > 2) throw Error('YTD expects (range[, index])');
        const addrs = resolveRange(args[0]), slice = addrs.slice(0, Math.min(addrs.length, Math.max(0, args.length === 2 ? Math.round(evalScalarArg(args[1])) : colIdx + 1)));
        rep = slice.length ? `(${contiguousChunks(slice, bounds).join(' + ')})` : '0';
      } else if (fn === 'ROLLING_SUM' || fn === 'ROLLING_AVG') {
        if (args.length < 2 || args.length > 3) throw Error(fn + ' expects (range, index, window)');
        const addrs = resolveRange(args[0]), idx = args.length === 3 ? Math.round(evalScalarArg(args[1])) : colIdx + 1;
        const win = Math.max(1, Math.round(evalScalarArg(args.length === 3 ? args[2] : args[1]))), end = Math.min(addrs.length - 1, idx - 1), start = Math.max(0, idx - win);
        const slice = idx >= 1 && start <= end ? addrs.slice(start, end + 1) : [], sumExpr = slice.length ? contiguousChunks(slice, bounds).join(' + ') : '0';
        rep = fn === 'ROLLING_SUM' ? `(${sumExpr})` : (slice.length ? `((${sumExpr}) / ${slice.length})` : '0');
      } else if (fn === 'NPV') {
        if (args.length !== 2) throw Error('NPV expects (rate, range)');
        const rate = evalScalarArg(args[0]), addrs = resolveRange(args[1]);
        if (rate <= -1) rep = '(1 / 0)'; else if (!addrs.length) rep = '0';
        else { const rRow = scratchRow++; addrs.forEach((addr, t) => { cells[addressOf(rRow, t)] = { type: 'formula', value: `=${addr} / ${(1 + rate) ** (t + 1)}` }; }); rep = `SUM(${addressOf(rRow, 0)}:${addressOf(rRow, addrs.length - 1)})`; }
      } else {
        if (args.length !== 1) throw Error('IRR expects (range)');
        const irr = solveIrr(resolveRange(args[0]).map(addr => Number(cells[addr]?.value ?? 0)));
        if (irr === null) rep = '(0 / 0)'; else { const rRow = scratchRow++; cells[addressOf(rRow, 0)] = { type: 'number', value: irr }; rep = `(${addressOf(rRow, 0)})`; }
      }
      s = s.slice(0, match.index) + ' ' + rep + ' ' + s.slice(closeIdx);
    }
    return s;
  }
  function lowerExpr(exprText) {
    return lowerCalls(exprText).replace(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2}\b|@?[A-Za-z_][A-Za-z0-9_]*/g, token => {
      if (/^(?:\d|\.)/.test(token)) return token;
      const upper = token.toUpperCase();
      if (FN_NAMES.has(upper)) return upper;
      if (upper === 'PERIOD_INDEX') return addressOf(layout.periodRow, colIdx);
      if (/^\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2}$/.test(token)) { coordinate(upper.replaceAll('$', ''), bounds); return upper; }
      if (/^@?[A-Za-z][A-Za-z0-9]*_(?:SERIES|ROW)$/i.test(token)) throw Error('Series range ' + token + ' must be inside a range function.');
      const clean = token.replace(/^@/, '');
      if (!layout.rowByKey.has(clean)) throw Error('Unknown metric or driver identifier: ' + token);
      if (clean === metricKey) throw Error('Formula cannot reference itself (' + metricKey + ').');
      scalarRefs.push(clean);
      return addressOf(layout.rowByKey.get(clean), colIdx);
    });
  }
  const lowered = '=' + lowerExpr(rawExpr).trim(), finalBounds = { rows: Math.max(bounds.rows, scratchRow + 2), columns: horizon };
  return { source: lowered, bounds: finalBounds, spans: extractFormulaReferences(lowered, finalBounds), scalarRefs };
}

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
    formulas[key] = { ...raw, source, spans: extractFormulaReferences(source, bounds) };
  }
  const values = calculate({ ...bounds, cells }), data = {};
  for (const key of names) {
    const value = values[addresses[key]];
    if (value.error && !['DIV_ZERO', 'NUMBER'].includes(value.error)) throw Error('Planning calculation failed for ' + key + ' (' + value.error + ')');
    data[key] = value.value;
    if (data[key] !== null && (!Number.isFinite(data[key]) || Math.abs(data[key]) > 9e13)) throw RangeError('Plan exceeds the supported numeric range');
  }
  const reverse = Object.fromEntries(Object.entries(addresses).map(([k, addr]) => [addr, k]));
  for (const info of Object.values(formulas)) {
    const named = [...new Set((info.expression.match(/[a-zA-Z][a-zA-Z0-9]*/g) ?? []).filter(k => addresses[k]))];
    info.references = named.length
      ? named.map(key => ({ key, address: addresses[key], value: data[key] }))
      : info.spans.flatMap(ref => ref.addresses.map(addr => ({ key: reverse[addr] ?? addr, address: addr, value: values[addr]?.value ?? cells[addr]?.value ?? null })));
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
  let compiled;
  try { compiled = compile2DOverride(text, { colIdx: 1, horizon: 24, cells, layout, metricKey }); }
  catch (err) { return { ok: false, reason: err.message }; }
  const draftInfo = inspectFormulaDraft(compiled.source, compiled.source.length, compiled.bounds);
  if (samplePlan) {
    try { const candidate = structuredClone(samplePlan); candidate.overrides = { ...(candidate.overrides ?? {}), [metricKey]: text }; projectPlan(candidate); }
    catch (err) { return { ok: false, reason: err.message }; }
  }
  return { ok: true, expression: text, compiledSample: compiled.source, draftInfo, identifiers: [...new Set(compiled.scalarRefs)], syntaxGuide: FORMULA_SYNTAX_GUIDE };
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
  const meta = {}, seeds = ruleSeeds ?? inputs, pre = sheet(seeds, preRules ?? rules), reverseByRow = new Map([...layout.rowByKey.entries()].map(([k, r]) => [r, k]));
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
    const compiled = compile2DOverride(expr, { colIdx, horizon: 24, cells, layout, metricKey: k }), evalAddr = addressOf(layout.evalRow, colIdx);
    cells[evalAddr] = { type: 'formula', value: compiled.source };
    const calc = calculate({ ...compiled.bounds, cells }), res = calc[evalAddr];
    if (res.error && !['DIV_ZERO', 'NUMBER'].includes(res.error)) throw Error('Override calculation failed for ' + k + ' (' + res.error + ')');
    const references = compiled.spans.flatMap(ref => ref.addresses.slice(0, 4).map(addr => ({ key: reverseByRow.get(coordinate(addr, compiled.bounds).row) ?? addr, address: addr, value: calc[addr]?.value ?? cells[addr]?.value ?? null })));
    if (res.value === null) rules[k] = { expression: expr, source: '=0 / 0' };
    else { const ovrKey = 'ovr_' + k; inputs[ovrKey] = res.value; rules[k] = { expression: expr, source: '=A' + (Object.keys({ ...inputs, ...rules }).indexOf(ovrKey) + 1) }; }
    meta[k] = { expr, value: res.value, source: compiled.source, spans: compiled.spans, references };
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
      for (const [k, m] of Object.entries(metaMap)) { data[k] = m.value; formulas[k] = { expression: m.expr, source: m.source, spans: m.spans, references: m.references, forecastFormula: m.expr }; }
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
    for (const [k, m] of Object.entries(compMeta)) { data[k] = m.value; formulas[k] = { expression: m.expr, source: m.source, spans: m.spans, references: m.references, forecastFormula: m.expr }; }
    data.settledActual = settled;
    data.runway = data.burn > 0 ? Math.max(0, data.cash) / data.burn : null;
    if (Math.abs(data.check) < 1e-7) data.check = 0;
    for (const [k, f] of Object.entries(formulas)) {
      f.actualsFormula ??= k === 'receipts' && settled !== null ? 'Reported settlement ledger (' + period + ')' : isActual ? 'Closed period (' + f.expression + ')' : 'Actuals through Last Close';
      f.forecastFormula ??= f.expression;
    }
    formulas.runway = { expression: 'Positive closing cash divided by positive operating burn', actualsFormula: 'Closing cash / positive burn', forecastFormula: 'cash / burn (when burn > 0)' };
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
export function computeSeriesFinance(groups, metricKey, discountRate = 0.01) {
  if (!Array.isArray(groups) || !groups.length || !METRICS[metricKey] || !Number.isFinite(discountRate)) return { npv: null, irr: null };
  const raw = groups.map(g => periodValue(g, metricKey));
  if (raw.every(v => v == null || !Number.isFinite(v))) return { npv: null, irr: null };
  const series = raw.map(v => (typeof v === 'number' && Number.isFinite(v) ? v : 0));
  if (discountRate <= -1) return { npv: null, irr: solveIrr(series) };
  const cells = {}, npvAddr = addressOf(2, 0);
  series.forEach((val, t) => { cells[addressOf(0, t)] = { type: 'number', value: val }; cells[addressOf(1, t)] = { type: 'formula', value: `=${addressOf(0, t)} / ${(1 + discountRate) ** (t + 1)}` }; });
  cells[npvAddr] = { type: 'formula', value: `=SUM(${addressOf(1, 0)}:${addressOf(1, series.length - 1)})` };
  const calc = calculate({ rows: 3, columns: Math.max(series.length, 1), cells });
  return { npv: calc[npvAddr]?.error ? null : (calc[npvAddr]?.value ?? null), irr: solveIrr(series) };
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
  const effectiveKey = metricKey === 'revenue' ? 'recurring' : metricKey, candidates = [], seen = new Set();
  (Array.isArray(plan?.ledger) ? plan.ledger : []).forEach((e, idx) => {
    let id = typeof e?.id === 'string' && e.id ? e.id : `ledger-${idx + 1}`; if (seen.has(id)) id = `${id}-${idx + 1}`;
    seen.add(id); candidates.push({ ...e, id, period: e.period || String(e.date ?? '').slice(0, 7) });
  });
  if (plan?.settlements && !segmentId && (effectiveKey === 'receipts' || effectiveKey === 'recurring') && /^\d{4}-(0[1-9]|1[0-2])$/.test(plan?.start ?? '')) {
    for (let i = 0; i < 24; i++) {
      const p = monthAt(plan.start, i), settled = matchesPeriodBucket(p, periodLabel) ? actualAt(plan.settlements, p) : null, sid = `settlement:${p}`;
      if (settled !== null && !seen.has(sid)) { seen.add(sid); candidates.push({ id: sid, date: `${p}-01`, period: p, account: 'Commerce settlements', metric: effectiveKey, segmentId: null, description: `Settled revenue period (${p})`, amount: settled }); }
    }
  }
  const cellTarget = `${effectiveKey}@${periodLabel || 'all'}${segmentId ? '#' + segmentId : ''}`;
  if (!candidates.length) return { entries: [], total: 0, modeled: null, variance: null, reconciled: false };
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
  return { entries, total, modeled, variance: modeled != null ? total - modeled : null, reconciled: entries.length > 0 && modeled != null && Math.abs(total - modeled) <= 0.01 };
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
    const summary = summarizePeriodSeries(groups, metric), finance = computeSeriesFinance(groups, metric), slices = groupDimensionSlices(groups, metric, axis).map(s => ({ id: s.id, label: s.label, axisLabel: s.axisLabel, values: s.values }));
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
export function selectionStats(values) {
  const finite = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!finite.length) return { count: 0, sum: null, avg: null, min: null, max: null };
  const n = Math.min(finite.length, 500), sumAddr = 'A' + (n + 1), cells = Object.fromEntries(finite.slice(0, n).map((v, idx) => ['A' + (idx + 1), { type: 'number', value: v }]));
  cells[sumAddr] = { type: 'formula', value: `=SUM(A1:A${n})` };
  const sum = finite.length <= 500 ? calculate({ rows: n + 1, columns: 1, cells })[sumAddr].value : finite.reduce((a, b) => a + b, 0);
  return { count: finite.length, sum, avg: sum / finite.length, min: Math.min(...finite), max: Math.max(...finite) };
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
  const ids = new Set(), amounts = {}, byMonth = {};
  let markup = 0;
  for (const line of lines) {
    if (!line || typeof line.settlementId !== 'string' || !line.settlementId || ids.has(line.settlementId) ||
      !/^[A-Z]{3}$/.test(line.currency) || !Number.isSafeInteger(line.recordedAtMs) || line.recordedAtMs < start || line.recordedAtMs >= end ||
      new Date(line.recordedAtMs).toISOString() !== line.recordedAt || !Number.isSafeInteger(line.settledAmountMinor) || line.settledAmountMinor < 0 ||
      !Number.isSafeInteger(line.markupMinor) || line.markupMinor < 0 || line.markupMinor > line.settledAmountMinor) {
      throw Error('Invalid or duplicate settlement line');
    }
    ids.add(line.settlementId); markup += line.markupMinor;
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
  if (!snapshot || Date.parse(period + '-01T00:00:00Z') < snapshot.start || Date.parse(monthAt(period, 1) + '-01T00:00:00Z') > snapshot.end) return null;
  return snapshot.byMonth[period] ?? 0;
}

export function cohortCount(months, cohort, at, segmentId) {
  if (at < cohort) return null;
  return months[cohort].segments.filter(s => !segmentId || s.id === segmentId).reduce((sum, s) => {
    let active = s.data.added;
    for (let i = cohort + 1; i <= at; i++) active *= 1 - months[i].segments.find(row => row.id === s.id).data.churn / 100;
    return sum + active;
  }, 0);
}
