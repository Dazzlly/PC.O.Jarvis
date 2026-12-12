import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  CHANGELOG_RELEASES,
  FALLBACK_ARTIFACTS,
  RELEASE_READINESS_CHECKLIST,
  ROADMAP_ITEMS,
  type DownloadManifest,
} from './data';
import {
  buildVerifyCommand,
  classifyHealthResponse,
  computeReleaseReadiness,
  DEFAULT_HEALTH_ENDPOINT,
  detectPlatformFromUserAgent,
  filterArtifactsByPlatform,
  filterChangelogReleases,
  filterRoadmapItems,
  formatBytes,
  formatLatencyMs,
  isValidSha256,
  mergeManifestWithFallback,
  resolveAssetUrl,
  validateHealthEndpoint,
} from './portalLogic';

test('formatBytes formats sizes across byte, KB, and MB ranges', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(148880), '145.4 KB');
  assert.equal(formatBytes(2585906), '2.47 MB');
  assert.equal(formatBytes(-5), '0 B');
});

test('isValidSha256 validates 64-character hex digests strictly', () => {
  assert.equal(
    isValidSha256('d2032b2e5546cfeb7095e84b116f28e4534dad75471079ee681ae68e3fa94c72'),
    true,
  );
  assert.equal(isValidSha256('not-a-hash'), false);
  assert.equal(isValidSha256('d2032b2e5546cfeb'), false);
});

test('detectPlatformFromUserAgent identifies Windows, macOS, and Linux hosts', () => {
  assert.equal(
    detectPlatformFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'),
    'windows',
  );
  assert.equal(
    detectPlatformFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)'),
    'macos',
  );
  assert.equal(
    detectPlatformFromUserAgent('Mozilla/5.0 (X11; Ubuntu; Linux x86_64)'),
    'linux',
  );
});

test('mergeManifestWithFallback merges live manifest entries and rejects invalid hashes', () => {
  const sampleManifest: DownloadManifest = {
    version: '1.1.1-beta',
    channel: 'beta',
    artifacts: [
      {
        id: 'linux-deb',
        label: 'Linux (Debian / Ubuntu)',
        filename: 'openjarvis_1.1.1-beta_amd64.deb',
        format: '.deb',
        arch: 'x86_64',
        sizeBytes: 150000,
        sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        downloadUrl: '/downloads/openjarvis_1.1.1-beta_amd64.deb',
      },
      {
        id: 'bad-entry',
        label: 'Corrupt',
        filename: 'corrupt.bin',
        format: '.bin',
        arch: 'x86_64',
        sizeBytes: 100,
        sha256: 'invalid',
        downloadUrl: '/downloads/corrupt.bin',
      },
    ],
  };

  const merged = mergeManifestWithFallback(sampleManifest, FALLBACK_ARTIFACTS, '/OpenJarvis/');
  assert.equal(merged.artifacts.length, 1);
  assert.equal(merged.artifacts[0].platform, 'linux');
  assert.equal(
    merged.artifacts[0].downloadUrl,
    '/OpenJarvis/downloads/openjarvis_1.1.1-beta_amd64.deb',
  );
});

test('public/downloads/manifest.json has valid structure and valid SHA-256 digests', () => {
  const manifestPath = resolve(process.cwd(), 'public/downloads/manifest.json');
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as DownloadManifest;
  assert.ok(raw.version.length > 0);
  assert.ok(Array.isArray(raw.artifacts) && raw.artifacts.length >= 5);
  for (const artifact of raw.artifacts) {
    assert.equal(isValidSha256(artifact.sha256), true, `Invalid SHA-256 for ${artifact.id}`);
    assert.ok(artifact.sizeBytes > 0, `Expected positive size for ${artifact.id}`);
  }
});

test('filterArtifactsByPlatform and buildVerifyCommand produce platform-appropriate output', () => {
  const win = filterArtifactsByPlatform(FALLBACK_ARTIFACTS, 'windows');
  assert.equal(win.length, 1);
  assert.match(buildVerifyCommand(win[0]), /Get-FileHash -Algorithm SHA256/);

  const mac = filterArtifactsByPlatform(FALLBACK_ARTIFACTS, 'macos');
  assert.equal(mac.length, 1);
  assert.match(buildVerifyCommand(mac[0]), /shasum -a 256 -c -/);

  const linux = filterArtifactsByPlatform(FALLBACK_ARTIFACTS, 'linux');
  assert.equal(linux.length, 3);
  assert.match(buildVerifyCommand(linux[0]), /sha256sum -c -/);
});

test('filterChangelogReleases, filterRoadmapItems, and computeReleaseReadiness behave deterministically', () => {
  const ftsResults = filterChangelogReleases(CHANGELOG_RELEASES, 'All', 'FTS5');
  assert.equal(ftsResults.length, 1);
  assert.equal(ftsResults[0].version, '1.1.0-beta.1');

  const emptyResults = filterChangelogReleases(CHANGELOG_RELEASES, 'Security', 'nonexistent-xyz');
  assert.equal(emptyResults.length, 0);

  const readyRoadmap = filterRoadmapItems(ROADMAP_ITEMS, 'Ready');
  assert.ok(readyRoadmap.length >= 3);
  assert.ok(readyRoadmap.every((item) => item.maturity === 'Ready'));

  const readiness = computeReleaseReadiness(RELEASE_READINESS_CHECKLIST);
  assert.equal(readiness.completed + readiness.remaining, readiness.total);
  assert.equal(resolveAssetUrl('/downloads/SHA256SUMS.txt', '/OpenJarvis/'), '/OpenJarvis/downloads/SHA256SUMS.txt');
});

test('validateHealthEndpoint enforces http/https schemes and appends /health to bare origins', () => {
  assert.deepEqual(validateHealthEndpoint('http://127.0.0.1:8000'), {
    ok: true,
    url: DEFAULT_HEALTH_ENDPOINT,
  });
  assert.deepEqual(validateHealthEndpoint('https://jarvis.local/custom/health'), {
    ok: true,
    url: 'https://jarvis.local/custom/health',
  });
  assert.equal(validateHealthEndpoint('').ok, false);
  assert.equal(validateHealthEndpoint('javascript:alert(1)').ok, false);
  assert.equal(validateHealthEndpoint('file:///etc/passwd').ok, false);
  assert.equal(validateHealthEndpoint('not-a-url').ok, false);
});

test('classifyHealthResponse and formatLatencyMs handle healthy, degraded, and edge states', () => {
  assert.deepEqual(classifyHealthResponse(200, { status: 'ok' }), {
    state: 'online',
    detail: 'Engine healthy (HTTP 200)',
  });
  assert.deepEqual(classifyHealthResponse(503, { detail: 'Engine unhealthy' }), {
    state: 'degraded',
    detail: 'Engine unhealthy',
  });
  assert.deepEqual(classifyHealthResponse(200, { status: 'degraded' }), {
    state: 'degraded',
    detail: 'Backend reported status "degraded"',
  });
  assert.equal(formatLatencyMs(null), '—');
  assert.equal(formatLatencyMs(0.4), '<1 ms');
  assert.equal(formatLatencyMs(24.6), '25 ms');
});
