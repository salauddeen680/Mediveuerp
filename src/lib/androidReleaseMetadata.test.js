import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReleaseTag } from './androidReleaseMetadata.js';

test('release tags support legacy version formats', () => {
  for (const tag of ['v1.0.38', '38', 'release-38', 'android-build38']) {
    assert.equal(parseReleaseTag(tag)?.latestVersionCode, 38);
  }
  assert.equal(parseReleaseTag('v1.0.38').latestVersionName, '1.0.38');
});

test('clean version tags can carry the upgrade-safe internal code', () => {
  assert.deepEqual(parseReleaseTag('v1.0.38+217824901'), {
    latestVersionCode: 217824901,
    latestVersionName: '1.0.38',
  });
  assert.equal(parseReleaseTag('v1.0.38+2100000001'), null);
});

test('release tags reject missing, invalid or unsafe numeric suffixes', () => {
  for (const tag of ['', 'release', 'v1.0.0', 'release-2100000001', 'release-9999999999999999999999', null]) {
    assert.equal(parseReleaseTag(tag), null);
  }
});
