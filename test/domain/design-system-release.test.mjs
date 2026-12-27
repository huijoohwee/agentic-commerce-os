import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('the offline worker admits only the complete UsageNotes pair and still requires pinned bytes', t => {
  const root = mkdtempSync(join(tmpdir(), 'registry-notes-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = command => spawnSync(process.execPath, ['scripts/design-system-release.mjs', command, root],
    { encoding: 'utf8', cwd: new URL('../../', import.meta.url) });
  assert.equal(run('build').status, 0);
  const worker = join(root, 'sw.js');
  const base = readFileSync(worker, 'utf8').replace(/"\.\/usage-notes\.(?:css|js)",?/gu, '');
  const add = assets => writeFileSync(worker, base.replace('const CORE_FILES = [',
    'const CORE_FILES = [' + assets.map(path => JSON.stringify('./' + path) + ',').join('')));
  add(['usage-notes.js']);
  assert.match(run('verify').stderr, /usage_notes_incomplete/u);
  add(['usage-notes.js', 'usage-notes.css']);
  for (const file of ['usage-notes.js', 'usage-notes.css']) writeFileSync(join(root, file), 'unverified');
  assert.match(run('verify').stderr, /payload_hash_mismatch/u);
  add(['usage-notes.js', 'usage-notes.css', 'usage-notes-copy.js']);
  assert.match(run('verify').stderr, /page_files_unadmitted/u);
});
