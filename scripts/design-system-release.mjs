import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESIGN_SYSTEM_CSP } from '../src/design-system-edge/content-security-policy.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public/agentic-design-system');
const CONFIG = join(ROOT, 'config/design-system-static-release.json');
const PREFIX = '/agentic-design-system';
const LOCAL_CONTROLS = ['calendar.mjs', 'calendar.css', 'popover-surface.css', 'map-panel.css', 'graph-theme.css'];
// Commerce already keeps one registered copy of these owner files. The release packages that copy, so there is no second one.
const SHARED = new Set(['calendar.mjs', 'calendar.css', 'popover-surface.css']);
const BASE_FILES = Object.freeze([
  ['LICENSE', 'LICENSE'],
  ...['THIRD-PARTY-NOTICES.txt', 'app.js', 'map-panel.js', 'map-panel.css', 'catalog.json', 'catalog.schema.json', 'dashboard-columns.js', 'favicon.svg', 'graph-theme.css', 'floating-panel.js', 'inline-editor.js', 'skills-commands.js', 'skills-commands.css', 'collection-layout.js', 'collection-layout.css', 'panels.css', 'floating-panel.css', 'icons.json', 'index.html', 'registry-query.js', 'registry.css', 'sw.js', 'tokens/base-profile.json', 'tokens/commerce-profile.json', 'tokens/graph-profile.json', 'tokens/shared-ui-profile.json', 'toolbar-icons.js', 'toolbar.css', 'key-type-value.js', 'markdown.js', 'markdown-parser.js', 'color.js', 'rich-text.css', 'viewer-surface.js', 'viewer-surface.css', 'panel-section.js', 'panel-section.css', 'hover.js', 'hover-text.js', 'hover.css', 'vendor/base-profile.css', 'vendor/commerce-theme.css', 'vendor/graph-profile.css', 'vendor/shared-ui-profile.css', 'vendor/typography.css',
    'theme.js', 'registry-previews.js', 'token-catalog.js', 'source-explorer.js', 'source-explorer.css', 'dialog-shell.css', 'popover-surface.css', 'calendar.mjs', 'calendar.css', 'transit-control.mjs', 'transit-control.css', 'dashboard-range.mjs', 'dashboard-range.css', 'dashboard.mjs', 'dropdown-menu.js', 'native-select.js', 'bottom-sheet.js', 'inline-chip.css'].map(path => ['site/' + path, path]),
]);

function fail(code) { throw new Error(`design_system_release:${code}`); }
function hash(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function read(file) { return readFileSync(file); }
function json(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { fail('json_invalid'); }
}
function gitHead(path) {
  return execFileSync('git', ['-C', path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
}
function gitPathRevision(path, file, revision) {
  return execFileSync('git', ['-C', path, 'log', '-1', '--format=%H', revision, '--', file], { encoding: 'utf8' }).trim();
}
function digestEntries(entries) {
  return hash(Buffer.from(`${JSON.stringify(entries)}\n`, 'utf8'));
}
function pathsUnder(root) {
  if (!existsSync(root)) return [];
  const found = [];
  const visit = (directory) => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name), stat = lstatSync(path);
      if (stat.isSymbolicLink()) fail('symlink_refused');
      if (stat.isDirectory()) visit(path);
      else if (stat.isFile()) found.push(relative(root, path).split(sep).join('/'));
      else fail('special_file_refused');
    }
  };
  visit(root);
  return found.sort();
}
const stored = (root, path) => join(root === PUBLIC && SHARED.has(path) ? join(ROOT, 'public/local-first') : root, path);
// Older pinned payloads omit the component. New payloads must carry both owner assets.
function registryFiles(worker) {
  const offline = /const CORE_FILES = (\[[\s\S]*?\]);/u.exec(worker)?.[1];
  const loaded = offline ? [...offline.matchAll(/"\.\/([^"]+)"/gu)].map(([, path]) => path) : [];
  const notes = ['usage-notes.js', 'usage-notes.css'];
  const included = notes.filter(path => loaded.includes(path));
  if (included.length && included.length !== notes.length) fail('usage_notes_incomplete');
  const files = [...BASE_FILES, ...included.map(path => ['site/' + path, path])];
  const missing = loaded.filter(path => !files.some(([, target]) => target === path));
  if (!loaded.length || missing.length) fail(`page_files_unadmitted:${missing.join(',')}`);
  return files;
}
function entriesAt(root) {
  const paths = registryFiles(read(join(root, 'sw.js')).toString('utf8')).map(([, target]) => target).sort();
  const expected = root === PUBLIC ? paths.filter(path => !SHARED.has(path)) : paths;
  if (JSON.stringify(pathsUnder(root)) !== JSON.stringify(expected)) fail('file_allowlist_mismatch');
  return paths.map((path) => {
    const bytes = read(stored(root, path));
    return { path, bytes: bytes.length, sha256: hash(bytes) };
  }).sort((a, b) => a.path.localeCompare(b.path));
}
function loadConfig() {
  const value = json(CONFIG);
  if (value.schema !== 'agentic-commerce-design-system-static-release/v1'
    || value.source?.repository !== 'github.com/huijoohwee/agentic-design-system'
    || !/^[0-9a-f]{40}$/u.test(value.source.revision ?? '')
    || !Array.isArray(value.files) || !/^[0-9a-f]{64}$/u.test(value.payloadDigest ?? '')) fail('manifest_invalid');
  return value;
}
function compareEntries(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail('payload_hash_mismatch');
}
function verifyStaticCsp(indexHtml) {
  const match = indexHtml.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"\s*>/iu);
  if (match?.[1] !== DESIGN_SYSTEM_CSP) fail('csp_policy_mismatch');
  if (/<[^>]+\sstyle\s*=/iu.test(indexHtml)) fail('inline_style_attribute_not_allowed');
  const styleSources = new Set((DESIGN_SYSTEM_CSP.match(/(?:^|;)\s*style-src\s+([^;]+)/iu)?.[1] ?? '').split(/\s+/u));
  const inlineStyleHashes = [...indexHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/giu)]
    .map(([, css]) => `'sha256-${createHash('sha256').update(css).digest('base64')}'`);
  if (inlineStyleHashes.some((source) => !styleSources.has(source))) fail('inline_style_hash_missing');
}
function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { flag: 'w', mode: 0o644 });
}

function syncSource(sourceRoot, expectedRevision) {
  const source = resolve(sourceRoot);
  if (!/^[0-9a-f]{40}$/u.test(expectedRevision ?? '') || gitHead(source) !== expectedRevision) fail('source_revision_mismatch');
  // Read only immutable Git blobs. Untracked plans and another writer's working
  // bytes cannot enter the projection or force a second checkout.
  const localControls = LOCAL_CONTROLS.map(file => ['site/' + file, file]);
  const readSource = file => {
    const mode = execFileSync('git', ['-C', source, 'ls-tree', expectedRevision, '--', file], { encoding: 'utf8' });
    if (!mode.startsWith('100644 blob ')) fail('source_file_invalid');
    return execFileSync('git', ['-C', source, 'show', `${expectedRevision}:${file}`], { maxBuffer: 500000 });
  };
  const worker = readSource('site/sw.js');
  const files = registryFiles(worker.toString('utf8'));
  const blobs = new Map([...files, ...localControls, ['site/dashboard.mjs', 'dashboard.js']].map(([file]) =>
    [file, file === 'site/sw.js' ? worker : readSource(file)]));
  const sourceBytes = file => { const bytes = blobs.get(file); if (!bytes) fail('source_file_unadmitted'); return bytes; };
  const records = files.map(([from, to]) => {
    const bytes = sourceBytes(from);
    return { path: to, bytes: bytes.length, sha256: hash(bytes) };
  }).sort((a, b) => a.path.localeCompare(b.path));
  verifyStaticCsp(sourceBytes('site/index.html').toString('utf8'));
  const license = sourceBytes('LICENSE').toString('utf8');
  if (!license.startsWith('MIT License\n')) fail('source_license_unverified');
  const catalog = JSON.parse(sourceBytes('site/catalog.json').toString('utf8'));
  const sharedUi = catalog.registry?.profiles?.find(profile => profile.id === 'shared-ui');
  if (!sharedUi || sharedUi.owner !== 'github.com/huijoohwee/agentic-design-system'
    || !/^[0-9a-f]{40}$/u.test(sharedUi.revision ?? '')
    || sharedUi.source !== './tokens/shared-ui-profile.json'
    || sharedUi.projection?.path !== './vendor/shared-ui-profile.css') fail('shared_ui_profile_invalid');
  const sharedUiSource = sourceBytes('site/' + sharedUi.source.slice(2));
  const sharedUiProjection = sourceBytes('site/' + sharedUi.projection.path.slice(2));
  if (sharedUi.digest !== `sha256:${hash(sharedUiSource)}`
    || sharedUi.projection.digest !== `sha256:${hash(sharedUiProjection)}`) fail('shared_ui_profile_digest_mismatch');
  const sharedUiPin = {
    id: sharedUi.id,
    owner: sharedUi.owner,
    sourceRevision: sharedUi.revision,
    registryRevision: gitPathRevision(source, 'site/catalog.json', expectedRevision),
    sourcePath: 'site/tokens/shared-ui-profile.json',
    sourceSha256: sharedUi.digest,
    projectionPath: 'site/vendor/shared-ui-profile.css',
    projectionSha256: sharedUi.projection.digest,
  };
  if (!/^[0-9a-f]{40}$/u.test(sharedUiPin.registryRevision)) fail('shared_ui_registry_revision_invalid');
  const current = pathsUnder(PUBLIC);
  if (current.some((path) => !files.some(([, target]) => target === path))) fail('destination_has_unapproved_files');
  for (const [from, to] of files) {
    const target = stored(PUBLIC, to);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, sourceBytes(from));
  }
  const localFirst = join(ROOT, 'public/local-first');
  for (const [from, to] of localControls) writeFileSync(join(localFirst, to), sourceBytes(from));
  for (const file of ['floating-panel.js', 'collection-layout.css', 'skills-commands.css', 'floating-panel.css', 'icons.json', 'toolbar-icons.js', 'toolbar.css', 'key-type-value.js', 'markdown.js', 'markdown-parser.js', 'color.js', 'rich-text.css', 'viewer-surface.js', 'viewer-surface.css', 'panel-section.js', 'panel-section.css', 'hover.js', 'hover-text.js', 'hover.css']) {
    writeFileSync(join(localFirst, file), sourceBytes('site/' + file));
  }
  for (const name of ['commerce-theme.css', 'shared-ui-profile.css']) {
    writeFileSync(join(localFirst, name), sourceBytes('site/vendor/' + name));
  }
  // The edge HTML and standalone guide each serve their styles in one offline response.
  const typography = sourceBytes('site/vendor/typography.css').toString('utf8');
  writeJson(join(ROOT, 'src/generated/design-typography.json'), typography);
  const guideStyle = join(localFirst, 'agentic-commerce-os/storage-management/style.css');
  const marker = '/* Storage guide layout */';
  const guideParts = read(guideStyle).toString('utf8').split(marker);
  if (guideParts.length !== 2) fail('storage_guide_layout_boundary_invalid');
  writeFileSync(guideStyle, typography + marker + guideParts[1]);
  const sharedUiConsumerPin = json(join(ROOT, 'config/shared-ui-profile.pin.json'));
  sharedUiConsumerPin.profile = sharedUiPin;
  writeJson(join(ROOT, 'config/shared-ui-profile.pin.json'), sharedUiConsumerPin);
  const floatingPanelPin = json(join(ROOT, 'config/floating-panel.pin.json'));
  floatingPanelPin.revision = expectedRevision;
  floatingPanelPin.sha256 = hash(sourceBytes('site/floating-panel.css'));
  writeJson(join(ROOT, 'config/floating-panel.pin.json'), floatingPanelPin);
  const collectionPin = json(join(ROOT, 'config/collection-layout.pin.json'));
  collectionPin.revision = expectedRevision;
  collectionPin.sha256 = hash(sourceBytes(collectionPin.path));
  writeJson(join(ROOT, 'config/collection-layout.pin.json'), collectionPin);
  const rendererPin = json(join(ROOT, 'config/dashboard-renderer.pin.json'));
  const rendererBytes = sourceBytes(rendererPin.path);
  writeFileSync(join(localFirst, 'dashboard.js'), rendererBytes);
  rendererPin.revision = expectedRevision;
  rendererPin.sha256 = hash(rendererBytes);
  writeJson(join(ROOT, 'config/dashboard-renderer.pin.json'), rendererPin);
  const toolbarPin = json(join(ROOT, 'config/toolbar.pin.json'));
  toolbarPin.revision = expectedRevision;
  toolbarPin.sha256 = hash(sourceBytes('site/toolbar.css'));
  toolbarPin.iconsSha256 = hash(sourceBytes('site/toolbar-icons.js'));
  writeJson(join(ROOT, 'config/toolbar.pin.json'), toolbarPin);
  const payloadDigest = digestEntries(records.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })));
  const manifest = {
    schema: 'agentic-commerce-design-system-static-release/v1',
    source: { repository: 'github.com/huijoohwee/agentic-design-system', revision: expectedRevision },
    route: 'https://airvio.co/agentic-design-system/',
    files: records,
    profilePins: { sharedUi: sharedUiPin },
    localControls: localControls.map(([from, to]) => ({ path: to, sha256: hash(sourceBytes(from)) })),
    totalBytes: records.reduce((sum, item) => sum + item.bytes, 0),
    payloadDigest,
    excluded: ['registry/', 'site/review-inventory.json', 'site/vendor/agentic-base-browser-data-view.manifest.json'],
  };
  writeJson(CONFIG, manifest);
  compareEntries(entriesAt(PUBLIC), manifest.files);
  process.stdout.write(`${JSON.stringify({ sourceRevision: expectedRevision, payloadDigest, files: records.length, totalBytes: manifest.totalBytes })}\n`);
}

function verifyDirectory(directory) {
  const config = loadConfig(), entries = entriesAt(resolve(directory));
  compareEntries(entries, config.files);
  if (digestEntries(entries) !== config.payloadDigest) fail('payload_digest_mismatch');
  verifyStaticCsp(read(join(resolve(directory), 'index.html')).toString('utf8'));
  return { config, entries };
}

function build(directory) {
  const output = resolve(directory);
  mkdirSync(output, { recursive: true });
  if (pathsUnder(output).length !== 0) fail('output_not_empty');
  const { config } = verifyDirectory(PUBLIC);
  for (const { path } of config.files) {
    const target = join(output, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(stored(PUBLIC, path), target);
  }
  const { entries } = verifyDirectory(output);
  process.stdout.write(`${JSON.stringify({ schema: 'agentic-commerce-design-system-payload/v1', sourceRevision: config.source.revision, payloadDigest: config.payloadDigest, files: entries.length, totalBytes: config.totalBytes })}\n`);
}

function identity(directory, candidateSha, preflightPath, outputPath) {
  if (!/^[0-9a-f]{40}$/u.test(candidateSha ?? '')) fail('candidate_sha_invalid');
  const { config, entries } = verifyDirectory(directory), report = json(preflightPath);
  if (report.schema !== 'agentic-os/source-control-preflight/v1' || report.ready !== true
    || report.authorizesEffects !== false || report.upstream?.expectedRevision !== report.upstream?.observedRevision
    || report.consumer?.revision !== candidateSha || report.consumer?.canonical?.remoteRevision !== candidateSha) fail('source_control_preflight_not_ready');
  const preflightDigest = hash(read(preflightPath));
  const value = {
    schema: 'agentic-commerce-design-system-candidate/v1',
    candidateRevision: candidateSha,
    sourceRevision: config.source.revision,
    sourceControlPreflightDigest: preflightDigest,
    payloadDigest: config.payloadDigest,
    files: entries,
    totalBytes: config.totalBytes,
  };
  writeJson(outputPath, value);
  process.stdout.write(`${JSON.stringify({ candidateRevision: candidateSha, sourceRevision: config.source.revision, sourceControlPreflightDigest: preflightDigest, payloadDigest: config.payloadDigest, totalBytes: config.totalBytes })}\n`);
}

async function fetchBounded(url, init = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 1_000_000) fail('readback_body_too_large');
  return { response, bytes };
}

async function fetchCandidateAsset(url, item, config, candidateSha) {
  const delays = [0, 2_000, 4_000, 8_000, 16_000];
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt] > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, delays[attempt]));
    const { response, bytes } = await fetchBounded(url);
    if (response.status !== 200 || hash(bytes) !== item.sha256) {
      if (attempt === delays.length - 1) fail(`asset_readback_mismatch:${item.path}:status=${response.status}:sha256=${hash(bytes)}`);
      continue;
    }
    const provenanceMatches = response.headers.get('x-design-system-source') === config.source.revision
      && response.headers.get('x-design-system-release') === candidateSha
      && response.headers.get('x-design-system-payload') === config.payloadDigest;
    if (provenanceMatches) {
      if (item.path === 'index.html' && response.headers.get('content-security-policy') !== DESIGN_SYSTEM_CSP) {
        fail('response_csp_policy_mismatch');
      }
      return { response, bytes, attempts: attempt + 1 };
    }
  }
  fail(`asset_provenance_mismatch:${item.path}`);
}

/** A returning browser rechecks its cached copy. For a few seconds after a deploy, some servers still run the prior version. */
async function verifyRevisit(url, item, etag) {
  const delays = [0, 2_000, 4_000, 8_000, 16_000];
  let status;
  for (const delay of delays) {
    if (delay > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, delay));
    ({ response: { status } } = await fetchBounded(url, { headers: { 'if-none-match': etag } }));
    if (status === 200 || status === 304) return;
  }
  fail(`revisit_readback_failed:${item.path}:status=${status}`);
}

async function readback(base, directory, candidateSha, outputPath) {
  if (!/^[0-9a-f]{40}$/u.test(candidateSha ?? '')) fail('candidate_sha_invalid');
  const { config, entries } = verifyDirectory(directory), origin = new URL(base);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash) fail('readback_origin_invalid');
  const proof = [];
  const urlFor = (path, query = '') => path === 'index.html'
    ? `${origin.origin}${PREFIX}/${query}`
    : `${origin.origin}${PREFIX}/${path}${query}`;
  const redirectUrl = `${origin.origin}${PREFIX}?route-check=slashless`;
  const expectedLocation = `${origin.origin}${PREFIX}/?route-check=slashless`;
  const propagationDelays = [0, 2_000, 4_000, 8_000, 16_000];
  let redirect;
  for (const delay of propagationDelays) {
    if (delay) await new Promise((resolveDelay) => setTimeout(resolveDelay, delay));
    ({ response: redirect } = await fetchBounded(redirectUrl, { redirect: 'manual' }));
    if (redirect.status === 308) {
      if (redirect.headers.get('location') !== expectedLocation) fail('slashless_redirect_mismatch');
      break;
    }
    if (redirect.status !== 404) fail('slashless_redirect_mismatch');
  }
  if (redirect?.status !== 308) fail('slashless_redirect_mismatch');
  proof.push({ path: `${PREFIX}?route-check=slashless`, status: redirect.status, location: expectedLocation });
  for (const item of entries) {
    const { response, bytes, attempts } = await fetchCandidateAsset(urlFor(item.path), item, config, candidateSha);
    // Browsers recheck cached files on every return visit, so prove that request too.
    const etag = response.headers.get('etag');
    if (etag) await verifyRevisit(urlFor(item.path), item, etag);
    proof.push({
      path: item.path === 'index.html' ? `${PREFIX}/` : `${PREFIX}/${item.path}`,
      status: response.status,
      sha256: hash(bytes),
      bytes: bytes.length,
      provenanceAttempts: attempts,
      ...(item.path === 'index.html' ? { contentSecurityPolicy: response.headers.get('content-security-policy') } : {}),
    });
  }
  const head = await fetchBounded(urlFor('index.html'), { method: 'HEAD' });
  if (head.response.status !== 200 || head.bytes.length !== 0) fail('head_readback_mismatch');
  if (head.response.headers.get('content-security-policy') !== DESIGN_SYSTEM_CSP) fail('head_response_csp_policy_mismatch');
  proof.push({ path: `${PREFIX}/`, method: 'HEAD', status: head.response.status, contentSecurityPolicy: head.response.headers.get('content-security-policy') });
  for (const path of ['registry/owner-ledger.json', 'review-inventory.json', 'vendor/agentic-base-browser-data-view.manifest.json']) {
    const { response } = await fetchBounded(urlFor(path));
    if (response.status !== 404) fail(`excluded_file_exposed:${path}`);
    proof.push({ path: `${PREFIX}/${path}`, status: 404 });
  }
  writeJson(outputPath, {
    schema: 'agentic-commerce-design-system-runtime-readback/v2',
    origin: origin.origin,
    candidateRevision: candidateSha,
    sourceRevision: config.source.revision,
    payloadDigest: config.payloadDigest,
    checkedAt: new Date().toISOString(),
    proof,
  });
  process.stdout.write(`${JSON.stringify({ origin: origin.origin, candidateRevision: candidateSha, sourceRevision: config.source.revision, payloadDigest: config.payloadDigest, checks: proof.length })}\n`);
}

function parsePagesDeployment(path, branch, candidateSha, expectedUrl = null) {
  const parsed = json(path), rows = Array.isArray(parsed) ? parsed : parsed.result ?? parsed.deployments;
  if (!Array.isArray(rows)) fail('pages_deployments_schema_invalid');
  if (expectedUrl !== null) {
    let url;
    try { url = new URL(expectedUrl); } catch { fail('pages_deployment_url_invalid'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/'
      || url.search || url.hash || !/^[a-z0-9-]+\.agentic-design-system\.pages\.dev$/u.test(url.hostname)) {
      fail('pages_deployment_url_invalid');
    }
  }
  const shaOf = (row) => row.commit_hash ?? row.commitHash ?? row.source?.commit_hash
    ?? row.deployment_trigger?.metadata?.commit_hash ?? row.deployment_trigger?.metadata?.commitHash
    ?? row.Source ?? (typeof row.source === 'string' ? row.source : undefined);
  const branchOf = (row) => row.branch ?? row.Branch ?? row.source?.branch ?? row.deployment_trigger?.metadata?.branch;
  const urlOf = (row) => row.url ?? row.Deployment ?? row.aliases?.[0] ?? null;
  const commitMatches = (value) => {
    if (value === candidateSha) return true;
    if (typeof value !== 'string' || !/^[0-9a-f]{7,39}$/u.test(value) || !candidateSha.startsWith(value)) return false;
    try {
      const resolved = execFileSync('git', ['-C', ROOT, 'rev-parse', '--verify', `${value}^{commit}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      return resolved === candidateSha;
    } catch { return false; }
  };
  const matches = rows.filter((row) => commitMatches(shaOf(row)) && branchOf(row) === branch
    && (expectedUrl === null || urlOf(row) === expectedUrl));
  if (matches.length !== 1) fail('pages_candidate_deployment_not_unique');
  const row = matches[0], id = row.id ?? row.deployment_id ?? row.Id;
  if (typeof id !== 'string' || !id) fail('pages_deployment_id_missing');
  process.stdout.write(`${JSON.stringify({ id, url: urlOf(row), branch, commitSha: candidateSha, environment: row.environment ?? row.Environment?.toLowerCase() ?? (branch === 'main' ? 'production' : 'preview') })}\n`);
}

function parsePagesUploadUrl(path) {
  const bytes = read(path);
  if (bytes.length > 64_000) fail('pages_upload_log_too_large');
  const log = bytes.toString('utf8');
  const urls = [...log.matchAll(/https:\/\/[a-z0-9-]+\.agentic-design-system\.pages\.dev\b/gu)].map(([url]) => url);
  if (urls.length !== 1) fail('pages_upload_url_not_unique');
  const url = new URL(urls[0]);
  if (url.pathname !== '/' || url.search || url.hash) fail('pages_deployment_url_invalid');
  process.stdout.write(`${url.origin}\n`);
}

function parsePagesOrigin(path, candidateSha) {
  const deployment = json(path);
  let url;
  try { url = new URL(deployment.url); } catch { fail('pages_deployment_url_invalid'); }
  if (deployment.branch !== 'main' || deployment.commitSha !== candidateSha || deployment.environment !== 'production'
    || url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/'
    || url.search || url.hash || url.hostname === 'agentic-design-system.pages.dev'
    || !/^[a-z0-9-]+\.agentic-design-system\.pages\.dev$/u.test(url.hostname)) {
    fail('pages_production_origin_unbound');
  }
  process.stdout.write(`${url.hostname}\n`);
}

function parseWorkerDeployment(path, expectedName, candidateSha, expectedMessage) {
  const parsed = json(path), rows = Array.isArray(parsed) ? parsed : parsed.deployments ?? parsed.result;
  if (!Array.isArray(rows) || rows.length === 0 || !/^[0-9a-f]{40}$/u.test(candidateSha ?? '')
    || expectedMessage !== `Design System ${expectedName.endsWith('-dev') ? 'Dev' : 'Production'} candidate ${candidateSha} run ${process.env.GITHUB_RUN_ID ?? ''}`) {
    fail('worker_deployment_schema_invalid');
  }
  const matches = rows.filter((row) => {
    const name = row.script_name ?? row.scriptName ?? row.name;
    return (!name || name === expectedName) && row.annotations?.['workers/message'] === expectedMessage;
  });
  if (matches.length !== 1) fail('worker_candidate_deployment_not_unique');
  const deployment = matches[0];
  const versions = deployment.versions ?? [];
  const fullTraffic = versions.filter((item) => item.percentage === 100 || item.percentage === 1);
  if (fullTraffic.length !== 1) fail('worker_full_traffic_version_not_unique');
  const version = fullTraffic[0];
  const versionId = deployment.version_id ?? deployment.versionId ?? version.version_id ?? version.id;
  if (typeof versionId !== 'string' || !/^[0-9a-f-]{36}$/iu.test(versionId)) fail('worker_version_id_missing');
  const deploymentId = deployment.id ?? deployment.deployment_id;
  const createdAt = deployment.created_on ?? deployment.createdAt;
  if (typeof deploymentId !== 'string' || !/^[0-9a-f-]{36}$/iu.test(deploymentId)
    || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) fail('worker_deployment_identity_missing');
  process.stdout.write(`${JSON.stringify({ script: expectedName, candidateSha, message: expectedMessage, versionId, deploymentId, createdAt })}\n`);
}

async function routeStatus(expectedScript, requireActive) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) fail('cloudflare_token_missing');
  const headers = { authorization: `Bearer ${token}`, accept: 'application/json' };
  const api = async (url) => {
    const response = await fetchBounded(url, { headers });
    if (!response.response.ok) fail('cloudflare_readback_http_error');
    const body = JSON.parse(response.bytes.toString('utf8'));
    if (body.success !== true) fail('cloudflare_readback_api_error');
    return body.result;
  };
  const zones = await api('https://api.cloudflare.com/client/v4/zones?name=airvio.co');
  if (!Array.isArray(zones) || zones.length !== 1 || zones[0].name !== 'airvio.co') fail('zone_identity_mismatch');
  const routes = await api(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zones[0].id)}/workers/routes`);
  if (!Array.isArray(routes)) fail('route_list_invalid');
  const matches = routes.filter((route) => route.pattern === 'airvio.co/agentic-design-system*');
  if (matches.length === 0 && !requireActive) {
    process.stdout.write(`${JSON.stringify({ schema: 'agentic-commerce-design-system-route-baseline/v1', zone: 'airvio.co', pattern: 'airvio.co/agentic-design-system*', state: 'absent' })}\n`);
    return;
  }
  if (matches.length !== 1 || matches[0].script !== expectedScript || matches[0].request_limit_fail_open !== false) fail('route_fail_closed_unverified');
  const proof = { schema: requireActive ? 'agentic-commerce-design-system-route-proof/v1' : 'agentic-commerce-design-system-route-baseline/v1', zone: 'airvio.co', pattern: matches[0].pattern, script: matches[0].script, routeId: matches[0].id, requestLimitFailOpen: false, state: 'active' };
  process.stdout.write(`${JSON.stringify(proof)}\n`);
}

function workerUrl(path) {
  const text = readFileSync(path, 'utf8');
  const matches = [...text.matchAll(/https:\/\/[a-z0-9.-]+\.workers\.dev(?:\/[a-z0-9/_-]*)?/giu)].map((match) => match[0]);
  const unique = [...new Set(matches)];
  if (unique.length !== 1) fail('worker_dev_url_not_unique');
  const value = new URL(unique[0]);
  if (!value.hostname.endsWith('.workers.dev') || value.pathname !== '/') fail('worker_dev_url_invalid');
  process.stdout.write(`${value.origin}\n`);
}

async function main(args) {
  const [command, ...rest] = args;
  if (command === 'sync-source' && rest.length === 2) return syncSource(rest[0], rest[1]);
  if (command === 'build' && rest.length === 1) return build(rest[0]);
  if (command === 'verify' && rest.length === 1) {
    const { config, entries } = verifyDirectory(rest[0]);
    process.stdout.write(`${JSON.stringify({ payloadDigest: config.payloadDigest, sourceRevision: config.source.revision, files: entries.length, totalBytes: config.totalBytes })}\n`);
    return;
  }
  if (command === 'identity' && rest.length === 4) return identity(...rest);
  if (command === 'readback' && rest.length === 4) return readback(...rest);
  if (command === 'pages-deployment' && rest.length === 3) return parsePagesDeployment(...rest);
  if (command === 'pages-deployment' && rest.length === 4) return parsePagesDeployment(...rest);
  if (command === 'pages-origin' && rest.length === 2) return parsePagesOrigin(...rest);
  if (command === 'pages-upload-url' && rest.length === 1) return parsePagesUploadUrl(...rest);
  if (command === 'worker-deployment' && rest.length === 4) return parseWorkerDeployment(...rest);
  if (command === 'route-baseline' && rest.length === 1) return routeStatus(rest[0], false);
  if (command === 'route-proof' && rest.length === 1) return routeStatus(rest[0], true);
  if (command === 'worker-url' && rest.length === 1) return workerUrl(rest[0]);
  fail('usage');
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error instanceof Error && error.message.startsWith('design_system_release:') ? error.message : 'design_system_release:failed'}\n`);
  process.exitCode = 1;
});
