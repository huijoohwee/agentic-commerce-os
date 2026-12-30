import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('the released payload holds every file the registry page loads', () => {
  const released = new Set(JSON.parse(read('config/design-system-static-release.json')).files.map(file => file.path));
  const list = /const CORE_FILES = (\[[\s\S]*?\]);/u.exec(read('public/agentic-design-system/sw.js'))[1];
  const loaded = [...list.matchAll(/"\.\/([^"]+)"/gu)].map(([, path]) => path);
  assert.ok(loaded.length > 0);
  assert.deepEqual(loaded.filter(path => !released.has(path)), []);
});

/** Read back the committed payload from a stand-in origin whose first `stale` repeat requests still hit the prior version. */
function readbackWithStaleServers(stale) {
  const root = mkdtempSync(join(tmpdir(), 'design-system-readback-')), payload = join(root, 'payload'), candidate = 'a'.repeat(40);
  const origin = `
    import { existsSync, readFileSync } from 'node:fs';
    const release = JSON.parse(readFileSync('config/design-system-static-release.json'));
    const { DESIGN_SYSTEM_CSP } = await import(${JSON.stringify(new URL('../../src/design-system-edge/content-security-policy.mjs', import.meta.url).href)});
    let stale = ${stale};
    globalThis.setTimeout = (run) => { queueMicrotask(run); return 0; };
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(input), path = url.pathname.replace('/agentic-design-system', '');
      if (!path) return new Response(null, { status: 308, headers: { location: url.origin + '/agentic-design-system/' + url.search } });
      const file = ${JSON.stringify(payload)} + (path === '/' ? '/index.html' : path);
      if (!existsSync(file)) return new Response('', { status: 404 });
      if (init.headers?.['if-none-match']) return stale-- > 0 ? new Response('refused', { status: 502 }) : new Response(null, { status: 304 });
      return new Response(init.method === 'HEAD' ? null : readFileSync(file), { headers: { etag: '"x"', 'content-security-policy': DESIGN_SYSTEM_CSP,
        'x-design-system-source': release.source.revision, 'x-design-system-release': '${candidate}', 'x-design-system-payload': release.payloadDigest } });
    };`;
  try {
    const run = (...args) => spawnSync(process.execPath, args, { encoding: 'utf8', cwd: new URL('../../', import.meta.url) });
    const built = run('scripts/design-system-release.mjs', 'build', payload);
    assert.equal(built.status, 0, built.stderr);
    return run('--import', 'data:text/javascript,' + encodeURIComponent(origin), 'scripts/design-system-release.mjs', 'readback',
      'https://example.test', payload, candidate, join(root, 'proof.json'));
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('the readback waits for a deploy to reach every server', () => {
  const result = readbackWithStaleServers(3);
  assert.equal(result.status, 0, result.stderr);
});

test('the readback refuses a route that keeps failing repeat visits', () => {
  const result = readbackWithStaleServers(Number.MAX_SAFE_INTEGER);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /revisit_readback_failed:.*status=502/u);
});

test('the payload follows the files its page names, inside the page folder and with pinned bytes', t => {
  const root = mkdtempSync(join(tmpdir(), 'registry-page-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = command => spawnSync(process.execPath, ['scripts/design-system-release.mjs', command, root],
    { encoding: 'utf8', cwd: new URL('../../', import.meta.url) });
  assert.equal(run('build').status, 0);
  const worker = join(root, 'sw.js'), page = readFileSync(worker, 'utf8');
  const name = path => writeFileSync(worker, page.replace('const CORE_FILES = [', `const CORE_FILES = [${JSON.stringify('./' + path)},`));
  name('part.js');
  assert.match(run('verify').stderr, /file_allowlist_mismatch/u);
  writeFileSync(join(root, 'part.js'), 'unverified');
  assert.match(run('verify').stderr, /payload_hash_mismatch/u);
  for (const path of ['../outside.js', 'registry/owner-ledger.json', 'review-inventory.json', 'vendor/deep/part.css']) {
    name(path);
    assert.match(run('verify').stderr, /page_files_unadmitted/u, path);
  }
});

test('a component the page gains is copied and registered without an edit here', t => {
  const root = mkdtempSync(join(tmpdir(), 'registry-sync-')), consumer = join(root, 'consumer'), owner = join(root, 'owner'), site = join(owner, 'site');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = new URL('../../', import.meta.url), git = (...args) => execFileSync('git', ['-C', owner, '-c', 'user.name=fixture',
    '-c', 'user.email=fixture@example.invalid', ...args], { encoding: 'utf8' }).trim();
  for (const path of ['.agentic-os/owner-projections.json', 'config', 'public', 'scripts/design-system-release.mjs', 'src/design-system-edge', 'src/generated'])
    cpSync(new URL(path, project), join(consumer, path), { recursive: true });
  const run = (...args) => spawnSync(process.execPath, ['scripts/design-system-release.mjs', ...args], { encoding: 'utf8', cwd: consumer });
  // The current payload is the owner's own site, so it can stand in for the owner.
  assert.equal(run('build', site).status, 0);
  renameSync(join(site, 'LICENSE'), join(owner, 'LICENSE'));
  const worker = readFileSync(join(site, 'sw.js'), 'utf8');
  writeFileSync(join(site, 'sw.js'), worker.replace('const CORE_FILES = [', 'const CORE_FILES = ["./part.js", "./part.css", "./part.svg",'));
  for (const type of ['js', 'css', 'svg']) writeFileSync(join(site, 'part.' + type), 'new ' + type);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'owner');
  const revision = git('rev-parse', 'HEAD'), json = path => JSON.parse(readFileSync(join(consumer, path), 'utf8'));
  const before = json('.agentic-os/owner-projections.json'), result = run('sync-source', owner, revision);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(consumer, 'public/agentic-design-system/part.js'), 'utf8'), 'new js');
  assert.equal(json('config/design-system-static-release.json').files.length, JSON.parse(read('config/design-system-static-release.json')).files.length + 3);
  // The ownership gate tracks code and styles. Files the page already had keep the entry they have.
  assert.deepEqual(json('.agentic-os/owner-projections.json'), { ...before, ...Object.fromEntries(['js', 'css'].map(type =>
    [`public/agentic-design-system/part.${type}`, { owner: 'agentic-design-system', source: `site/part.${type}`, pin: revision }])) });
});
