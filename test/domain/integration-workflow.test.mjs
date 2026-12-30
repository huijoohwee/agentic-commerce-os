import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const steps = workflow.slice(workflow.indexOf('\n    steps:\n')).split(/\n      - /u).slice(1);
const field = (step, name) => new RegExp(`(?:^|\\n +)${name}: (.+)`, 'u').exec(step)?.[1];

test('main skips only the gate and its runtime, and only when the merged pull request proved the same content', () => {
  const gated = steps.filter(step => step.includes("if: steps.tested.outputs.reused != 'true'"));
  assert.deepEqual(gated.map(step => field(step, 'uses') ?? field(step, 'run')),
    ['./.github/actions/setup-commerce-runtime', 'npm run check:integration']);
  const lookup = steps.find(step => step.includes('id: tested')) ?? '';
  assert.equal(field(lookup, 'if'), "github.event_name == 'push'");
  assert.equal(/--job=([^"]+)"/u.exec(lookup)?.[1], /\n    name: (.+)/u.exec(workflow)?.[1]);
  assert.equal(/--step=([^"]+)"/u.exec(lookup)?.[1], field(gated[1], 'name'));
  assert.ok(steps.findIndex(step => step.includes('npm ci')) < steps.indexOf(lookup) && steps.indexOf(lookup) < steps.indexOf(gated[0]));
  assert.doesNotMatch(workflow, /: write|continue-on-error/u);
});

test('the pinned Agentic OS has the lookup, and an unusable answer runs the gate', t => {
  const folder = mkdtempSync(join(tmpdir(), 'commerce-tested-tree-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const output = join(folder, 'tree.json');
  const run = spawnSync(process.execPath, ['node_modules/agentic-os/bin/agentic-os-ci-evidence.mjs', 'tree',
    '--workflow=.github/workflows/ci.yml', '--job=Integration Gate', '--step=Run protected source Integration Gate',
    `--output=${output}`], { cwd: root, encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: 'false', GITHUB_EVENT_PATH: join(folder, 'missing.json'), GITHUB_OUTPUT: '' } });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(readFileSync(output, 'utf8')).reused, false);
});
