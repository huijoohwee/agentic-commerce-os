import test, { after } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import * as installed from 'agentic-geo/core';
import { readLocalFirstAsset } from '../../scripts/local-first-release/artifact.mjs';
import { longitudeCases, observeLongitudeCase } from 'agentic-geo/testing/longitude-cases';
import { verifyGeoProjection } from '../../scripts/agentic-geo-projection.mjs';

const directory = mkdtempSync(join(tmpdir(), 'commerce-listing-geo-'));
after(() => rmSync(directory, { recursive: true, force: true }));
for (const file of ['agentic-geo-core.mjs', 'listing-geo.js']) {
  writeFileSync(join(directory, file), readLocalFirstAsset(file));
}
const projected = await import(pathToFileURL(join(directory, 'agentic-geo-core.mjs')));
const { previewListingLongitudes, LISTING_GEO_LIMITS } = await import(pathToFileURL(join(directory, 'listing-geo.js')));

for (const [label, name, args, expected] of longitudeCases) {
  test(`installed and browser geo core: ${label}`, () => {
    for (const core of [installed, projected]) {
      const input = args(), before = structuredClone(input);
      assert.deepEqual(observeLongitudeCase(core, name, input), expected?.error ? expected : { value: expected });
      assert.deepEqual(input, before);
    }
  });
}

test('the offline browser projection matches its exact installed owner export and lock', () => {
  assert.equal(verifyGeoProjection().export, 'agentic-geo/core');
});

test('listing preview bounds text and finite decimal values before invoking the core', () => {
  assert.deepEqual(previewListingLongitudes('179, -179'), installed.deriveRegionalPoiLongitudeSpan([179, -179]));
  assert.deepEqual(previewListingLongitudes(' 1e2, +.5 -0\n540 '), installed.deriveRegionalPoiLongitudeSpan([100, .5, 0, 540]));
  assert.equal(previewListingLongitudes(Array(LISTING_GEO_LIMITS.longitudes).fill('45').join(' ')).center, 45);
  for (const value of ['', ' ', 'NaN', 'Infinity', '0x20', '1e309', '1,', '12 degrees']) {
    assert.throws(() => previewListingLongitudes(value));
  }
  assert.throws(() => previewListingLongitudes(Array(1025).fill('0').join(' ')), /1,024/u);
  assert.throws(() => previewListingLongitudes('0'.repeat(24001)), /24,000/u);
});
