import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { generateFile } from 'agentic-os/generation';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = fileURLToPath(import.meta.resolve('agentic-geo/core'));
const output = path.join(root, 'public/local-first/agentic-geo-core.mjs');
const svgSource = fileURLToPath(import.meta.resolve('agentic-geo/svg-view'));
const svgOutput = path.join(root, 'public/local-first/geo-svg-view.mjs');
const stopsSource = fileURLToPath(import.meta.resolve('agentic-geo/transit-stops'));
const stopsOutput = path.join(root, 'public/local-first/geo-transit-stops.mjs');
const pinPath = path.join(root, 'config/agentic-geo-core.pin.json');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function installedSource() {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const spec = manifest.dependencies?.['agentic-geo'];
  const match = /^github:huijoohwee\/agentic-geo#([a-f0-9]{40})$/u.exec(spec ?? '');
  const dependency = lock.packages?.['node_modules/agentic-geo'];
  if (!match || lock.packages?.[''].dependencies?.['agentic-geo'] !== spec
    || !dependency?.resolved?.endsWith('#' + match[1])) throw Error('geo_source_pin_invalid');
  const bytes = fs.readFileSync(source), stopsBytes = fs.readFileSync(stopsSource);
  if ([bytes, stopsBytes].some(file => file.length > 30000 || /\b(?:import|require|fetch|window|document|process)\b/u.test(file.toString('utf8')))) {
    throw Error('geo_core_closure_invalid');
  }
  const svg = fs.readFileSync(svgSource, 'utf8');
  const relativeImport = "from './core.mjs'";
  if (svg.split(relativeImport).length !== 2) throw Error('geo_svg_core_import_invalid');
  // Relocate only the relative specifier to the one already-served core module.
  const svgBytes = Buffer.from(svg.replace(relativeImport, "from './agentic-geo-core.mjs'"));
  return { bytes, svgBytes, stopsBytes, pin: { schema: 'commerce/agentic-geo-core-projection/v1',
    owner: 'github.com/huijoohwee/agentic-geo', revision: match[1], export: 'agentic-geo/core',
    path: 'src/core.mjs', bytes: bytes.length, sha256: digest(bytes),
    svg: { export:'agentic-geo/svg-view', path:'src/svg-view.mjs', sourceSha256:digest(svg), sha256:digest(svgBytes) },
    transitStops: { export:'agentic-geo/transit-stops', path:'src/transit-stops.mjs', sha256:digest(stopsBytes) } } };
}

export function verifyGeoProjection() {
  const expected = installedSource();
  const pin = JSON.parse(fs.readFileSync(pinPath, 'utf8'));
  if (JSON.stringify(pin) !== JSON.stringify(expected.pin) || !fs.readFileSync(output).equals(expected.bytes) || !fs.readFileSync(svgOutput).equals(expected.svgBytes)
    || !fs.readFileSync(stopsOutput).equals(expected.stopsBytes)) {
    throw Error('geo_projection_drift');
  }
  return pin;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) {
    await generateFile({ destination: output,
      receipt: path.join(root, 'node_modules/.cache/agentic-geo-projection.json'),
      maxOutputBytes: 30000, timeoutMs: 5000,
      inputs: () => installedSource().pin,
      produce: async () => installedSource().bytes });
    fs.mkdirSync(path.dirname(svgOutput), {recursive:true});
    await generateFile({ destination: svgOutput, receipt: path.join(root,'node_modules/.cache/agentic-geo-svg.json'),
      maxOutputBytes: 30000, timeoutMs: 5000, inputs: () => installedSource().pin.svg,
      produce: async () => installedSource().svgBytes });
    await generateFile({ destination: stopsOutput, receipt: path.join(root,'node_modules/.cache/agentic-geo-transit-stops.json'),
      maxOutputBytes: 30000, timeoutMs: 5000, inputs: () => installedSource().pin.transitStops,
      produce: async () => installedSource().stopsBytes });
    fs.writeFileSync(pinPath, JSON.stringify(installedSource().pin, null, 2) + '\n');
  }
  console.log(JSON.stringify(verifyGeoProjection()));
}
