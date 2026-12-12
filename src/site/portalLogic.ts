import type {
  ArtifactPlatform,
  ChangelogCategory,
  ChangelogRelease,
  DownloadManifest,
  InstallerArtifact,
  PlatformId,
  ReleaseReadinessItem,
  RoadmapItem,
  RoadmapMaturity,
} from './data';

const SHA256_RE = /^[a-f0-9]{64}$/i;

export function isValidSha256(hash: string): boolean {
  return SHA256_RE.test(hash.trim());
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function detectPlatformFromUserAgent(userAgent: string): ArtifactPlatform {
  const ua = userAgent.toLowerCase();
  if (ua.includes('windows') || ua.includes('win64') || ua.includes('win32')) {
    return 'windows';
  }
  if (ua.includes('mac os') || ua.includes('macintosh') || ua.includes('darwin')) {
    return 'macos';
  }
  return 'linux';
}

export function inferPlatformFromId(id: string): ArtifactPlatform {
  const lower = id.toLowerCase();
  if (lower.startsWith('win')) return 'windows';
  if (lower.startsWith('mac') || lower.includes('darwin')) return 'macos';
  return 'linux';
}

export function resolveAssetUrl(path: string, baseUrl = '/'): string {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const cleanPath = path.replace(/^\/+/, '');
  return `${cleanBase}${cleanPath}`;
}

export function mergeManifestWithFallback(
  manifest: DownloadManifest | null | undefined,
  fallback: InstallerArtifact[],
  baseUrl = '/',
): { version: string; channel: string; artifacts: InstallerArtifact[] } {
  const fallbackById = new Map(fallback.map((item) => [item.id, item]));

  if (!manifest || !Array.isArray(manifest.artifacts) || manifest.artifacts.length === 0) {
    return {
      version: '1.1.1-beta',
      channel: 'beta',
      artifacts: fallback.map((item) => ({
        ...item,
        downloadUrl: resolveAssetUrl(item.downloadUrl, baseUrl),
      })),
    };
  }

  const merged: InstallerArtifact[] = manifest.artifacts
    .filter((entry) => Boolean(entry && entry.id && entry.filename && isValidSha256(entry.sha256)))
    .map((entry) => {
      const existing = fallbackById.get(entry.id);
      return {
        id: entry.id,
        platform: existing?.platform ?? inferPlatformFromId(entry.id),
        label: entry.label || existing?.label || entry.filename,
        filename: entry.filename,
        format: entry.format || existing?.format || '',
        arch: entry.arch || existing?.arch || 'x86_64',
        sizeBytes: typeof entry.sizeBytes === 'number' && entry.sizeBytes > 0
          ? entry.sizeBytes
          : (existing?.sizeBytes ?? 0),
        sha256: entry.sha256.toLowerCase(),
        downloadUrl: resolveAssetUrl(entry.downloadUrl || existing?.downloadUrl || `/downloads/${entry.filename}`, baseUrl),
        installHint: existing?.installHint ?? `Verify checksum and install ${entry.filename}`,
        recommended: existing?.recommended,
      };
    });

  if (merged.length === 0) {
    return {
      version: manifest.version || '1.1.1-beta',
      channel: manifest.channel || 'beta',
      artifacts: fallback.map((item) => ({
        ...item,
        downloadUrl: resolveAssetUrl(item.downloadUrl, baseUrl),
      })),
    };
  }

  return {
    version: manifest.version || '1.1.1-beta',
    channel: manifest.channel || 'beta',
    artifacts: merged,
  };
}

export function filterArtifactsByPlatform(
  artifacts: InstallerArtifact[],
  platform: PlatformId,
): InstallerArtifact[] {
  if (platform === 'all') return artifacts;
  return artifacts.filter((item) => item.platform === platform);
}

export function buildVerifyCommand(artifact: InstallerArtifact): string {
  if (artifact.platform === 'windows') {
    return `(Get-FileHash -Algorithm SHA256 .\\${artifact.filename}).Hash -eq "${artifact.sha256.toUpperCase()}"`;
  }
  if (artifact.platform === 'macos') {
    return `echo "${artifact.sha256}  ${artifact.filename}" | shasum -a 256 -c -`;
  }
  return `echo "${artifact.sha256}  ${artifact.filename}" | sha256sum -c -`;
}

export function filterChangelogReleases(
  releases: ChangelogRelease[],
  category: ChangelogCategory | 'All',
  query: string,
): ChangelogRelease[] {
  const normalized = query.trim().toLowerCase();
  return releases
    .map((release) => {
      const filteredEntries = release.entries.filter((entry) => {
        const matchesCat = category === 'All' || entry.category === category;
        if (!matchesCat) return false;
        if (!normalized) return true;
        return (
          entry.title.toLowerCase().includes(normalized) ||
          entry.detail.toLowerCase().includes(normalized) ||
          release.version.toLowerCase().includes(normalized) ||
          release.summary.toLowerCase().includes(normalized)
        );
      });
      return { ...release, entries: filteredEntries };
    })
    .filter((release) => release.entries.length > 0);
}

export function filterRoadmapItems(
  items: RoadmapItem[],
  maturity: RoadmapMaturity | 'All',
): RoadmapItem[] {
  if (maturity === 'All') return items;
  return items.filter((item) => item.maturity === maturity);
}

export function computeReleaseReadiness(items: ReleaseReadinessItem[]): {
  completed: number;
  total: number;
  remaining: number;
} {
  const total = items.length;
  const completed = items.filter((item) => item.done).length;
  return {
    completed,
    total,
    remaining: total - completed,
  };
}

export type BackendHealthState = 'checking' | 'online' | 'degraded' | 'offline';

export const DEFAULT_HEALTH_ENDPOINT = 'http://127.0.0.1:8000/health';

export function validateHealthEndpoint(
  raw: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a backend URL (e.g. http://127.0.0.1:8000/health).' };
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { ok: false, error: 'URL contains invalid control characters.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid http:// or https:// URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// endpoints are allowed.' };
  }
  if (!parsed.hostname) {
    return { ok: false, error: 'Endpoint must include a valid host.' };
  }
  if (!parsed.pathname || parsed.pathname === '/') {
    parsed.pathname = '/health';
  }
  return { ok: true, url: parsed.toString() };
}

export function classifyHealthResponse(
  httpStatus: number,
  payload: unknown,
): { state: 'online' | 'degraded'; detail: string } {
  const obj =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;

  const statusText = typeof obj?.status === 'string' ? obj.status.toLowerCase() : '';
  const detailText = typeof obj?.detail === 'string' ? obj.detail : '';

  if (httpStatus >= 200 && httpStatus < 300) {
    if (statusText === 'degraded' || statusText === 'unhealthy' || statusText === 'error') {
      return {
        state: 'degraded',
        detail: detailText || `Backend reported status "${statusText}"`,
      };
    }
    return {
      state: 'online',
      detail: statusText === 'ok' ? 'Engine healthy (HTTP 200)' : `Reachable (HTTP ${httpStatus})`,
    };
  }

  return {
    state: 'degraded',
    detail: detailText || `Backend responded with HTTP ${httpStatus}`,
  };
}

export function formatLatencyMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1) return '<1 ms';
  return `${Math.round(ms)} ms`;
}
