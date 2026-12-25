import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('the released payload holds every file the registry page loads', () => {
  const released = new Set(JSON.parse(read('config/design-system-static-release.json')).files.map(file => file.path));
  const list = /const CORE_FILES = (\[[\s\S]*?\]);/u.exec(read('public/agentic-design-system/sw.js'))[1];
  const loaded = [...list.matchAll(/"\.\/([^"]+)"/gu)].map(([, path]) => path);
  assert.ok(loaded.length > 0);
  assert.deepEqual(loaded.filter(path => !released.has(path)), []);
});
