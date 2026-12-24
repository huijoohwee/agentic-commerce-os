import fs from 'node:fs';
import { createHash } from 'node:crypto';

const EXPECTED = Object.freeze({
  'dropdown-menu.js': ['agentic-design-system', 'site/dropdown-menu.js'],
  'source-explorer.js': ['agentic-design-system', 'site/source-explorer.js'],
  'planning-explorer.css': ['agentic-design-system', 'site/source-explorer.css'],
  'schema.mjs': ['agentic-sheets', 'sheets/schema.mjs'],
  'formula.mjs': ['agentic-sheets', 'sheets/formula.mjs'],
  'formula-v1.mjs': ['agentic-sheets', 'sheets/formula-v1.mjs'],
  'formula-engine.mjs': ['agentic-sheets', 'sheets/formula-engine.mjs'],
  'formula-catalog.mjs': ['agentic-sheets', 'sheets/formula-catalog.mjs'],
  'formula-parser.mjs': ['agentic-sheets', 'sheets/formula-parser.mjs'],
  'formula-stats.mjs': ['agentic-sheets', 'sheets/formula-stats.mjs'],
  'workbook-model.mjs': ['agentic-sheets', 'sheets/workbook-model.mjs'],
  'facade.mjs': ['agentic-sheets', 'sheets/facade.mjs'],
  'csv.mjs': ['agentic-sheets', 'sheets/csv.mjs'],
  'exchange.mjs': ['agentic-sheets', 'sheets/exchange.mjs'],
});

export function verifyPlanningPins() {
  const snapshot = JSON.parse(fs.readFileSync('config/planning-sources.pin.json'));
  const pins = snapshot.pins;
  if (!Array.isArray(pins) || pins.length !== Object.keys(EXPECTED).length ||
    new Set(pins.map(pin => pin.asset)).size !== pins.length) throw Error('Planning source inventory invalid');
  for (const { asset, path, owner, revision, sha256 } of pins) {
    const expected = EXPECTED[asset];
    const digest = createHash('sha256').update(fs.readFileSync('public/local-first/' + asset)).digest('hex');
    if (!expected || expected[0] !== owner || expected[1] !== path ||
      !/^[0-9a-f]{40}$/.test(revision) || digest !== sha256) {
      throw Error('Planning source differs from pin: ' + asset);
    }
  }
  const staticRelease = JSON.parse(fs.readFileSync('config/design-system-static-release.json'));
  if (staticRelease.source.revision !== snapshot['agentic-design-system'])
    throw Error('Planning tree and shared icons must use the same design-system revision');
  for (const asset of ['toolbar-icons.js', 'icons.json']) {
    const entry = staticRelease.files.find(file => file.path === asset);
    const digest = createHash('sha256').update(fs.readFileSync('public/local-first/' + asset)).digest('hex');
    if (!entry || entry.sha256 !== digest) throw Error('Planning shared icon projection differs: ' + asset);
  }
  const sheets = pins.filter(pin => pin.owner === 'agentic-sheets');
  if (new Set(sheets.map(pin => pin.revision)).size !== 1 ||
    snapshot['agentic-sheets'] !== sheets[0]?.revision) throw Error('Sheets modules must share one owner revision');
  for (const owner of new Set(pins.map(pin => pin.owner))) {
    if (!/^[0-9a-f]{40}$/.test(snapshot[owner])) throw Error('Missing exact source revision: ' + owner);
    if (pins.filter(pin => pin.owner === owner).some(pin => pin.revision !== snapshot[owner])) {
      throw Error('Pinned assets must share one owner revision: ' + owner);
    }
  }
}
