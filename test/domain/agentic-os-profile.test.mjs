import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRepositoryProfile } from 'agentic-os';

const root = new URL('../../', import.meta.url);

test('repository profile pins protected ADLC and exact clean-worktree removal', async () => {
  const profile = JSON.parse(await readFile(new URL('.agentic-os.json', root), 'utf8'));
  const validated = validateRepositoryProfile(profile);

  assert.deepEqual(validated, profile);
  assert.equal(profile.repository, 'github.com/huijoohwee/agentic-commerce-os');
  assert.deepEqual(profile.canonical, {
    localRef: 'refs/heads/main',
    remoteRef: 'refs/remotes/origin/main',
  });
  assert.deepEqual(profile.requiredChecks, ['Integration Gate']);
  assert.deepEqual(profile.authority, { runtime: 'consumer', release: 'consumer' });
  assert.deepEqual(profile.cleanup, {
    worktreeProjection: 'remove-clean',
    worktreeRegistration: 'remove-clean',
    remoteTrackingRef: 'retain',
    localBranch: 'retain',
    remoteBranch: 'retain',
    unreachableObjects: 'retain',
  });
  assert.ok(profile.capabilities.includes('protected-integration:pull-request'));
  assert.ok(profile.capabilities.includes('integration-method:squash'));
  assert.ok(profile.capabilities.includes('remove-clean-worktree-cleanup-opt-in'));
  assert.ok(!profile.capabilities.includes('retain-all-cleanup'));
});

test('package scripts and dependency pin the exact governing runtime', async () => {
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));

  const owner = pkg.devDependencies['agentic-os'];
  assert.match(owner, /^https:\/\/codeload\.github\.com\/huijoohwee\/agentic-os\/tar\.gz\/[0-9a-f]{40}$/);
  const ci = await readFile(new URL('.github/workflows/ci.yml', root), 'utf8');
  for (const action of ['owner-reuse', 'fleet-reuse'])
    assert.ok(ci.includes('huijoohwee/agentic-os/.github/actions/' + action + '@' + owner.split('/').at(-1)));
  const lock = JSON.parse(await readFile(new URL('package-lock.json', root), 'utf8'));
  assert.equal(lock.packages[''].devDependencies['agentic-os'], pkg.devDependencies['agentic-os']);
  assert.equal(lock.packages['node_modules/agentic-os'].resolved, pkg.devDependencies['agentic-os']);
  assert.equal(lock.packages['node_modules/agentic-os'].license, 'MIT');
  assert.deepEqual({
    setup: pkg.scripts.setup,
    doctor: pkg.scripts.doctor,
    lane: pkg.scripts.lane,
    land: pkg.scripts.land,
    end: pkg.scripts.end,
    release: pkg.scripts['release:common'],
    status: pkg.scripts.status,
    reap: pkg.scripts.reap,
    sync: pkg.scripts['sync:canonical'],
    queue: pkg.scripts['queue:show'],
  }, {
    setup: 'agentic-os setup',
    doctor: 'agentic-os doctor',
    lane: 'agentic-os start',
    land: 'agentic-os land',
    end: 'agentic-os release-common complete-adlc --apply',
    release: 'agentic-os release-common',
    status: 'agentic-os status',
    reap: 'agentic-os reap',
    sync: 'agentic-os canonical-sync',
    queue: 'agentic-os queue show',
  });
});

test('protected integration runs shared ADLC evaluations before product checks', async () => {
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  const workflow = await readFile(new URL('.github/workflows/ci.yml', root), 'utf8');

  assert.equal(pkg.scripts['check:adlc'], 'npm --prefix node_modules/agentic-os run evals');
  assert.equal(pkg.scripts['check:integration'],
    'node node_modules/agentic-os/bin/agentic-os-validation.mjs run');
  assert.equal(pkg.scripts['check:integration:source'],
    'npm run check:adlc && npm run check:evidence-contract && npm run check:implementation');
  const policy = JSON.parse(await readFile(new URL('.agentic-os-validation.json', root), 'utf8'));
  assert.deepEqual(policy.always, ['adlc', 'evidence-contract']);
  assert.deepEqual(policy.fallback, ['implementation']);
  assert.ok(!policy.checks.some(check => check.command.includes('check:evidence')));
  assert.match(workflow, /^\s+run: npm run check:integration$/m);
  assert.equal(pkg.scripts.check, 'npm run check:integration && npm run check:evidence');
});
