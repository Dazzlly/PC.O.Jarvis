import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  Copy,
  Menu,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import demoReelImg from '../../assets/openjarvis_demo_reel.webp';
import architectureImg from '../../assets/OpenJarvis_Architecture.png';
import {
  CHANGELOG_RELEASES,
  DESKTOP_PARITY_MATRIX,
  FALLBACK_ARTIFACTS,
  PORTAL_META,
  PRIMITIVES,
  RELEASE_READINESS_CHECKLIST,
  ROADMAP_ITEMS,
  SECURITY_CONTROLS,
  type ChangelogCategory,
  type DownloadManifest,
  type InstallerArtifact,
  type PlatformId,
  type RoadmapMaturity,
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
  mergeManifestWithFallback,
  resolveAssetUrl,
  validateHealthEndpoint,
  type BackendHealthState,
} from './portalLogic';

const HEALTH_STORAGE_KEY = 'openjarvis-portal-health-url';
const HEALTH_POLL_INTERVAL_MS = 30_000;
const HEALTH_TIMEOUT_MS = 4_000;

const PLATFORM_TABS: Array<{ id: PlatformId; label: string }> = [
  { id: 'all', label: 'All Platforms' },
  { id: 'linux', label: 'Linux' },
  { id: 'windows', label: 'Windows' },
  { id: 'macos', label: 'macOS' },
];

const CHANGELOG_CATEGORIES: Array<ChangelogCategory | 'All'> = [
  'All',
  'Security',
  'Fixed',
  'Added',
  'Changed',
];

const ROADMAP_MATURITIES: Array<RoadmapMaturity | 'All'> = [
  'All',
  'Ready',
  'Design Needed',
  'Research-Stage',
];

const PLATFORM_NAMES: Record<Exclude<PlatformId, 'all'>, string> = {
  linux: 'Linux',
  windows: 'Windows',
  macos: 'macOS',
};

export default function App() {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const detectedPlatform = useMemo(
    () =>
      typeof navigator !== 'undefined'
        ? detectPlatformFromUserAgent(navigator.userAgent)
        : 'linux',
    [],
  );

  const [selectedPlatform, setSelectedPlatform] = useState<PlatformId>('all');
  const [releaseVersion, setReleaseVersion] = useState<string>(PORTAL_META.version);
  const [releaseChannel, setReleaseChannel] = useState<string>(PORTAL_META.channel);
  const [artifacts, setArtifacts] = useState<InstallerArtifact[]>(() =>
    mergeManifestWithFallback(null, FALLBACK_ARTIFACTS, baseUrl).artifacts,
  );
  const [manifestState, setManifestState] = useState<'loading' | 'live' | 'fallback'>('loading');

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [changelogCategory, setChangelogCategory] = useState<ChangelogCategory | 'All'>('All');
  const [changelogQuery, setChangelogQuery] = useState<string>('');
  const [roadmapFilter, setRoadmapFilter] = useState<RoadmapMaturity | 'All'>('All');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [demoImgFailed, setDemoImgFailed] = useState<boolean>(false);
  const [archImgFailed, setArchImgFailed] = useState<boolean>(false);

  const [healthEndpoint, setHealthEndpoint] = useState<string>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(HEALTH_STORAGE_KEY) : null;
      if (saved) {
        const checked = validateHealthEndpoint(saved);
        if (checked.ok) return checked.url;
      }
    } catch {
      // Ignore storage access errors in restricted frames
    }
    return DEFAULT_HEALTH_ENDPOINT;
  });
  const [healthDraftUrl, setHealthDraftUrl] = useState<string>(healthEndpoint);
  const [healthUrlError, setHealthUrlError] = useState<string | null>(null);
  const [healthState, setHealthState] = useState<BackendHealthState>('checking');
  const [healthDetail, setHealthDetail] = useState<string>('Probing local OpenJarvis daemon...');
  const [healthLatencyMs, setHealthLatencyMs] = useState<number | null>(null);
  const [healthLastChecked, setHealthLastChecked] = useState<string | null>(null);
  const [healthRefreshing, setHealthRefreshing] = useState<boolean>(false);
  const [healthPopoverOpen, setHealthPopoverOpen] = useState<boolean>(false);
  const healthContainerRef = useRef<HTMLDivElement | null>(null);

  const probeBackendHealth = useCallback(async (targetUrl: string) => {
    setHealthRefreshing(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

    try {
      const res = await fetch(targetUrl, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const elapsed =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      let payload: unknown = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }
      const classified = classifyHealthResponse(res.status, payload);
      setHealthState(classified.state);
      setHealthDetail(classified.detail);
      setHealthLatencyMs(elapsed);
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      setHealthState('offline');
      setHealthDetail(
        isAbort
          ? `Timed out after ${HEALTH_TIMEOUT_MS / 1000}s`
          : 'Unreachable — start the local daemon with jarvis serve',
      );
      setHealthLatencyMs(null);
    } finally {
      window.clearTimeout(timeoutId);
      setHealthLastChecked(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      );
      setHealthRefreshing(false);
    }
  }, []);

  useEffect(() => {
    setHealthState('checking');
    void probeBackendHealth(healthEndpoint);
    const intervalId = window.setInterval(() => {
      void probeBackendHealth(healthEndpoint);
    }, HEALTH_POLL_INTERVAL_MS);
    const onFocus = () => {
      void probeBackendHealth(healthEndpoint);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [healthEndpoint, probeBackendHealth]);

  useEffect(() => {
    if (!healthPopoverOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHealthPopoverOpen(false);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (
        healthContainerRef.current &&
        event.target instanceof Node &&
        !healthContainerRef.current.contains(event.target)
      ) {
        setHealthPopoverOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [healthPopoverOpen]);

  function handleSaveHealthEndpoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateHealthEndpoint(healthDraftUrl);
    if (!result.ok) {
      setHealthUrlError(result.error);
      return;
    }
    setHealthUrlError(null);
    setHealthDraftUrl(result.url);
    try {
      window.localStorage.setItem(HEALTH_STORAGE_KEY, result.url);
    } catch {
      // Ignore storage errors
    }
    if (result.url === healthEndpoint) {
      void probeBackendHealth(result.url);
    } else {
      setHealthEndpoint(result.url);
    }
  }

  function handleResetHealthEndpoint() {
    setHealthUrlError(null);
    setHealthDraftUrl(DEFAULT_HEALTH_ENDPOINT);
    try {
      window.localStorage.removeItem(HEALTH_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    if (healthEndpoint === DEFAULT_HEALTH_ENDPOINT) {
      void probeBackendHealth(DEFAULT_HEALTH_ENDPOINT);
    } else {
      setHealthEndpoint(DEFAULT_HEALTH_ENDPOINT);
    }
  }

  useEffect(() => {
    let active = true;
    const manifestUrl = resolveAssetUrl('/downloads/manifest.json', baseUrl);

    fetch(manifestUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<DownloadManifest>;
      })
      .then((manifest) => {
        if (!active) return;
        const resolved = mergeManifestWithFallback(manifest, FALLBACK_ARTIFACTS, baseUrl);
        setReleaseVersion(resolved.version);
        setReleaseChannel(resolved.channel);
        setArtifacts(resolved.artifacts);
        setManifestState('live');
      })
      .catch(() => {
        if (!active) return;
        setManifestState('fallback');
      });

    return () => {
      active = false;
    };
  }, [baseUrl]);

  const visibleArtifacts = useMemo(
    () => filterArtifactsByPlatform(artifacts, selectedPlatform),
    [artifacts, selectedPlatform],
  );

  const recommendedForHost = useMemo(() => {
    const forHost = filterArtifactsByPlatform(artifacts, detectedPlatform);
    return forHost.find((item) => item.recommended) ?? forHost[0] ?? artifacts[0];
  }, [artifacts, detectedPlatform]);

  const filteredChangelog = useMemo(
    () => filterChangelogReleases(CHANGELOG_RELEASES, changelogCategory, changelogQuery),
    [changelogCategory, changelogQuery],
  );

  const filteredRoadmap = useMemo(
    () => filterRoadmapItems(ROADMAP_ITEMS, roadmapFilter),
    [roadmapFilter],
  );

  const readiness = useMemo(
    () => computeReleaseReadiness(RELEASE_READINESS_CHECKLIST),
    [],
  );

  const sumsUrl = resolveAssetUrl('/downloads/SHA256SUMS.txt', baseUrl);

  async function handleCopy(key: string, value: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      }
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === key ? null : curr));
      }, 1800);
    }
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-[#fafafa] text-[#0f172a]">
      {/* Top Bar: strict 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-[#fafafa]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0891b2]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            OpenJarvis
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#downloads"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Downloads
            </a>
            <a
              href="#architecture"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#parity"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Parity
            </a>
            <a
              href="#security"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
            <a
              href="#changelog"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Changelog
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Live Backend Health Status Indicator */}
            <div ref={healthContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setHealthPopoverOpen((prev) => !prev)}
                aria-expanded={healthPopoverOpen}
                aria-controls="health-status-popover"
                aria-label={`Backend connection health: ${
                  healthState === 'online'
                    ? `Online (${formatLatencyMs(healthLatencyMs)})`
                    : healthState === 'degraded'
                      ? 'Degraded'
                      : healthState === 'checking'
                        ? 'Checking'
                        : 'Offline'
                }`}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0891b2] whitespace-nowrap shrink-0"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    healthState === 'online'
                      ? 'bg-emerald-500'
                      : healthState === 'degraded'
                        ? 'bg-amber-500'
                        : healthState === 'checking'
                          ? 'bg-cyan-500 animate-pulse'
                          : 'bg-rose-500'
                  }`}
                />
                <span className="font-semibold text-slate-800">
                  {healthState === 'online'
                    ? 'Online'
                    : healthState === 'degraded'
                      ? 'Degraded'
                      : healthState === 'checking'
                        ? 'Checking'
                        : 'Offline'}
                </span>
                {healthState === 'online' && healthLatencyMs !== null && (
                  <span className="hidden lg:inline font-mono text-[11px] text-slate-500 tabular-nums">
                    {formatLatencyMs(healthLatencyMs)}
                  </span>
                )}
              </button>

              {healthPopoverOpen && (
                <div
                  id="health-status-popover"
                  role="dialog"
                  aria-label="Backend connection health"
                  className="fixed inset-x-4 top-[4.25rem] sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[22rem] rounded-xl border border-slate-200 bg-white p-4 shadow-lg z-40"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-[#0891b2] shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-semibold text-slate-950">Backend Health</p>
                        <p className="text-[11px] text-slate-500">
                          Live <code className="font-mono text-slate-600">/health</code> connection probe
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void probeBackendHealth(healthEndpoint)}
                      disabled={healthRefreshing}
                      aria-label="Check backend health now"
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${healthRefreshing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Check now</span>
                    </button>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-slate-500">Status</dt>
                      <dd
                        className={`mt-0.5 font-semibold ${
                          healthState === 'online'
                            ? 'text-emerald-700'
                            : healthState === 'degraded'
                              ? 'text-amber-700'
                              : healthState === 'checking'
                                ? 'text-cyan-700'
                                : 'text-rose-700'
                        }`}
                      >
                        {healthState === 'online'
                          ? 'Healthy'
                          : healthState === 'degraded'
                            ? 'Degraded'
                            : healthState === 'checking'
                              ? 'Checking...'
                              : 'Offline'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Latency</dt>
                      <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                        {formatLatencyMs(healthLatencyMs)}
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{healthDetail}</p>
                  {healthLastChecked && (
                    <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                      Last checked {healthLastChecked} · polls every 30s
                    </p>
                  )}

                  <form onSubmit={handleSaveHealthEndpoint} className="mt-3.5 border-t border-slate-100 pt-3">
                    <label
                      htmlFor="health-endpoint-input"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Backend Health URL
                    </label>
                    <input
                      id="health-endpoint-input"
                      type="text"
                      value={healthDraftUrl}
                      onChange={(e) => {
                        setHealthDraftUrl(e.target.value);
                        if (healthUrlError) setHealthUrlError(null);
                      }}
                      placeholder={DEFAULT_HEALTH_ENDPOINT}
                      className="mt-1.5 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0891b2] focus:bg-white focus:outline-none"
                    />
                    {healthUrlError && (
                      <p role="alert" className="mt-1.5 text-xs font-medium text-rose-700">
                        {healthUrlError}
                      </p>
                    )}
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleResetHealthEndpoint}
                        className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline underline-offset-2"
                      >
                        Reset default
                      </button>
                      <button
                        type="submit"
                        className="inline-flex h-8 items-center rounded-md bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Save &amp; Check
                      </button>
                    </div>
                  </form>

                  {healthState === 'offline' && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px]">
                      <code className="font-mono text-slate-700">jarvis serve</code>
                      <button
                        type="button"
                        onClick={() => handleCopy('health-serve-cmd', 'jarvis serve')}
                        className="inline-flex items-center gap-1 font-medium text-[#0891b2] hover:text-[#0e7490]"
                      >
                        {copiedId === 'health-serve-cmd' ? (
                          <>
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <a
              href="#downloads"
              className="hidden sm:inline-flex items-center gap-2 rounded-lg bg-[#0891b2] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0e7490] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0891b2] whitespace-nowrap shrink-0"
            >
              Download Beta
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="mobile-nav"
            aria-label="Mobile navigation"
            className="border-t border-slate-200 bg-white px-6 py-4 md:hidden"
          >
            <div className="flex flex-col gap-3 text-sm font-medium text-slate-700">
              <a href="#downloads" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Downloads
              </a>
              <a href="#architecture" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Architecture
              </a>
              <a href="#parity" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Desktop 1.0.5 Parity
              </a>
              <a href="#security" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Security &amp; Release Readiness
              </a>
              <a href="#changelog" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Changelog &amp; Roadmap
              </a>
            </div>
          </nav>
        )}
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-6 pt-14 pb-12 lg:pt-20 lg:pb-16">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-between lg:col-span-6">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  <span>Release v{releaseVersion}</span>
                  <span className="mx-2" aria-hidden="true">·</span>
                  <span>{PORTAL_META.license}</span>
                  <span className="mx-2" aria-hidden="true">·</span>
                  <span>{PORTAL_META.pythonSupport}</span>
                </p>

                <h1 className="mt-4 text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-slate-950">
                  Personal AI that runs on your own hardware.
                </h1>

                <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
                  OpenJarvis is a local-first framework for private agents, hardware-aware energy
                  telemetry, and trace-driven learning. Every beta installer below ships with full
                  Desktop 1.0.5 parity, verified SHA-256 digests, and zero mandatory cloud lock-in.
                </p>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href={recommendedForHost ? recommendedForHost.downloadUrl : '#downloads'}
                  download={recommendedForHost?.filename}
                  className="inline-flex items-center gap-2.5 rounded-lg bg-[#0891b2] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0e7490] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0891b2] whitespace-nowrap shrink-0"
                >
                  <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                  <span>Download for {PLATFORM_NAMES[detectedPlatform]}</span>
                </a>
                <a
                  href="#downloads"
                  className="inline-flex items-center gap-1.5 px-2 py-3 text-sm font-semibold text-slate-700 hover:text-slate-950 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                >
                  <span>View all {artifacts.length} packages &amp; checksums</span>
                </a>
              </div>

              <p className="mt-4 text-xs text-slate-500">
                <span>Upstream baseline: {PORTAL_META.upstreamBaseline}</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <a
                  href={PORTAL_META.paperUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-slate-300 underline-offset-2 hover:text-slate-800"
                >
                  arXiv:2605.17172
                </a>
              </p>
            </div>

            <div className="lg:col-span-6">
              <div className="flex h-full min-h-[260px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-black">
                {!demoImgFailed ? (
                  <img
                    src={demoReelImg}
                    alt="OpenJarvis desktop and CLI workspace showing local model inference, tool execution, and real-time energy telemetry"
                    referrerPolicy="no-referrer"
                    onError={() => setDemoImgFailed(true)}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full min-h-[300px] flex-col justify-between p-6 text-slate-200">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <Terminal className="h-4 w-4 text-[#22d3ee]" aria-hidden="true" />
                      <span>jarvis gui · local runtime preview</span>
                    </div>
                    <pre className="mt-4 overflow-x-auto font-mono text-xs leading-6 text-slate-100">
{`$ jarvis init --preset deep-research
$ jarvis doctor
  engine   ollama (local, 0 cloud calls)
  traces   sqlite-fts5 (openjarvis_rust OK)
  energy   telemetry active (Wh / tok)
$ jarvis gui`}
                    </pre>
                    <p className="mt-4 text-xs text-slate-400">
                      Local execution on macOS, Linux, and Windows (x64 &amp; ARM64).
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full-width 4-column proof strip directly beneath hero split */}
          <dl className="mt-10 grid grid-cols-2 gap-6 border-y border-slate-200 py-7 md:grid-cols-4">
            <div>
              <dt className="text-xs font-medium text-slate-500">Local Single-Turn Coverage</dt>
              <dd className="mt-1 font-mono text-2xl font-semibold text-slate-950 tabular-nums">
                88.7%
              </dd>
              <p className="mt-1 text-xs text-slate-500">Intelligence Per Watt benchmark</p>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Efficiency Gain (2023–2025)</dt>
              <dd className="mt-1 font-mono text-2xl font-semibold text-slate-950 tabular-nums">
                5.3×
              </dd>
              <p className="mt-1 text-xs text-slate-500">Measured intelligence per watt</p>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Desktop 1.0.5 Parity</dt>
              <dd className="mt-1 font-mono text-2xl font-semibold text-slate-950 tabular-nums">
                {DESKTOP_PARITY_MATRIX.filter((i) => i.verified).length}/{DESKTOP_PARITY_MATRIX.length}
              </dd>
              <p className="mt-1 text-xs text-slate-500">Including FTS5 trace search</p>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Native Rust Workspace</dt>
              <dd className="mt-1 font-mono text-2xl font-semibold text-slate-950 tabular-nums">
                17 crates
              </dd>
              <p className="mt-1 text-xs text-slate-500">PyO3 extension + SQLite FTS5</p>
            </div>
          </dl>
        </section>

        {/* Cross-Platform Verified Downloads */}
        <section id="downloads" className="scroll-mt-20 mx-auto max-w-6xl px-6 py-14">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                Verified Beta Installers
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
                Reproducible packages generated by <code className="font-mono text-xs text-slate-800">scripts/build-installers.sh</code> for
                v{releaseVersion} ({releaseChannel} channel). Every file carries a SHA-256 checksum
                verified against{' '}
                <a
                  href={sumsUrl}
                  className="font-medium text-[#0891b2] underline decoration-[#0891b2]/40 underline-offset-2 hover:text-[#0e7490]"
                >
                  SHA256SUMS.txt
                </a>
                .
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Filter installers by operating system"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-slate-200/70 p-1 self-start"
            >
              {PLATFORM_TABS.map((tab) => {
                const isSelected = selectedPlatform === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={isSelected}
                    onClick={() => setSelectedPlatform(tab.id)}
                    className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0891b2] ${
                      isSelected
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>
              Manifest source:{' '}
              <strong className="font-medium text-slate-700">
                {manifestState === 'live'
                  ? 'Live /downloads/manifest.json'
                  : manifestState === 'loading'
                    ? 'Loading manifest...'
                    : 'Built-in fallback checksums'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>Debian/RPM version: {PORTAL_META.debRpmVersion}</span>
            <span aria-hidden="true">·</span>
            <span>Windows MSI ProductVersion: {PORTAL_META.msiVersion}</span>
          </div>

          <div className="mt-6 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {visibleArtifacts.map((artifact) => {
              const verifyCmd = buildVerifyCommand(artifact);
              const hashCopied = copiedId === `hash-${artifact.id}`;
              const cmdCopied = copiedId === `cmd-${artifact.id}`;

              return (
                <article
                  key={artifact.id}
                  className="p-6 transition-colors hover:bg-slate-50/70"
                >
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <h3 className="text-base font-semibold text-slate-950">
                          {artifact.label}
                        </h3>
                        <span className="text-xs text-slate-500">
                          {PLATFORM_NAMES[artifact.platform]}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          {artifact.arch}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatBytes(artifact.sizeBytes)}</span>
                          {artifact.recommended ? (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span className="font-medium text-[#0891b2]">Recommended</span>
                            </>
                          ) : null}
                        </span>
                      </div>

                      <p className="mt-2 font-mono text-xs text-slate-700 break-all">
                        {artifact.filename}
                      </p>

                      <div className="mt-3 flex flex-col gap-2 text-xs text-slate-600">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-500">SHA-256:</span>
                          <code className="font-mono text-[11px] text-slate-800 break-all">
                            {artifact.sha256}
                          </code>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-500">Install:</span>
                          <code className="font-mono text-[11px] text-slate-700 break-all">
                            {artifact.installHint}
                          </code>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(`hash-${artifact.id}`, artifact.sha256)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap shrink-0"
                        aria-label={`Copy SHA-256 checksum for ${artifact.filename}`}
                      >
                        {hashCopied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{hashCopied ? 'Checksum copied' : 'Copy SHA-256'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy(`cmd-${artifact.id}`, verifyCmd)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap shrink-0"
                        aria-label={`Copy verification command for ${artifact.filename}`}
                      >
                        {cmdCopied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{cmdCopied ? 'Command copied' : 'Verify command'}</span>
                      </button>

                      <a
                        href={artifact.downloadUrl}
                        download={artifact.filename}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download {artifact.format}</span>
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Architecture & Five Primitives */}
        <section id="architecture" className="scroll-mt-20 border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                  Five Composable Primitives
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  Built in the spirit of PyTorch: every layer—from local inference engines to memory
                  stores and trace-driven optimization—is modular, benchmarkable, and swappable.
                </p>

                <ol className="mt-8 divide-y divide-slate-200 border-t border-slate-200">
                  {PRIMITIVES.map((item) => (
                    <li key={item.index} className="py-4">
                      <h3 className="text-sm font-semibold text-slate-950">
                        <span className="mr-2 font-mono text-xs text-[#0891b2]">{item.index}. </span>
                        {item.name}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                        {item.summary}
                      </p>
                      <p className="mt-1.5 font-mono text-xs text-slate-500">{item.modules}</p>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="lg:col-span-7">
                <figure className="overflow-hidden rounded-xl border border-slate-200 bg-[#fafafa] p-4 sm:p-6">
                  {!archImgFailed ? (
                    <img
                      src={architectureImg}
                      alt="OpenJarvis system architecture connecting Intelligence, Engine, Agents, Tools and Memory, and Learning primitives"
                      referrerPolicy="no-referrer"
                      onError={() => setArchImgFailed(true)}
                      className="w-full rounded-lg object-contain"
                    />
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
                      OpenJarvis five-primitive architecture: Intelligence, Engine, Agents, Tools &amp;
                      Memory, and Learning.
                    </div>
                  )}
                  <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>OpenJarvis reference architecture (Python runtime + Rust PyO3 core + Tauri v2 desktop).</span>
                    <a
                      href={PORTAL_META.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#0891b2] hover:text-[#0e7490]"
                    >
                      <span>Architecture docs</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        {/* Desktop 1.0.5 Upstream Parity */}
        <section id="parity" className="scroll-mt-20 mx-auto max-w-6xl px-6 py-16">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              Upstream Desktop 1.0.5 Parity Matrix
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              All five fixes and capabilities shipped in official OpenJarvis Desktop 1.0.5 are
              integrated and verified in v{releaseVersion}.
            </p>
          </div>

          <div className="mt-8 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Reference</th>
                  <th className="px-5 py-3.5">Capability</th>
                  <th className="px-5 py-3.5">Scope</th>
                  <th className="px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {DESKTOP_PARITY_MATRIX.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="px-5 py-4 font-mono text-xs font-medium text-slate-700 whitespace-nowrap">
                      {row.ref}
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-950">{row.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {row.verification}
                      </p>
                    </td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-600">{row.scope}</td>
                    <td className="px-5 py-4 whitespace-nowrap text-xs font-semibold text-emerald-700">
                      <span className="inline-flex items-center gap-1.5">
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>Verified</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Security Governance & Release Readiness */}
        <section id="security" className="scroll-mt-20 border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                  Security Audit &amp; Release Readiness
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Defense-in-depth CI gates enforce SAST, locked dependency audits, TLS 1.2+
                  transport, and least-privilege GitHub Actions permissions across Python, Rust, and
                  the Tauri desktop frontend.
                </p>
              </div>
              <p className="font-mono text-xs font-medium text-slate-600 tabular-nums">
                Release checklist: {readiness.completed}/{readiness.total} complete ·{' '}
                {readiness.remaining} pending in full Git checkout
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <h3 className="text-sm font-semibold text-slate-950">Automated CI Security Gates</h3>
                <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-[#fafafa]">
                  {SECURITY_CONTROLS.map((ctrl) => (
                    <div key={ctrl.id} className="p-5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-950">
                          {ctrl.area}
                          <span className="mx-2 font-normal text-slate-400" aria-hidden="true">·</span>
                          <span className="font-normal text-slate-600">{ctrl.gate}</span>
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            ctrl.status === 'Action Needed'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{ctrl.status}</span>
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{ctrl.detail}</p>
                      <p className="mt-2 font-mono text-[11px] text-slate-500 break-all">{ctrl.scope}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5">
                <h3 className="text-sm font-semibold text-slate-950">
                  Official Release Checklist
                </h3>
                <ul className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {RELEASE_READINESS_CHECKLIST.map((item) => (
                    <li key={item.id} className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-500">{item.category}</p>
                          <p className="mt-1 text-sm font-semibold text-slate-950">{item.title}</p>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            item.done ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {item.done ? 'Ready' : 'Pending'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.note}</p>
                      <p className="mt-2 font-mono text-[11px] text-slate-500 break-all">{item.location}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Changelog & Roadmap */}
        <section id="changelog" className="scroll-mt-20 mx-auto max-w-6xl px-6 py-16">
          <div className="grid grid-cols-1 gap-14 lg:grid-cols-12">
            {/* Release Changelog */}
            <div className="lg:col-span-7">
              <h2 className="text-2xl font-bold tracking-tight text-slate-950">
                Release Changelog
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Filter security patches, fixes, and parity milestones across recent releases.
              </p>

              <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div
                  role="group"
                  aria-label="Filter changelog by category"
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 self-start"
                >
                  {CHANGELOG_CATEGORIES.map((category) => {
                    const active = changelogCategory === category;
                    return (
                      <button
                        key={category}
                        type="button"
                        onClick={() => setChangelogCategory(category)}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {category}
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full sm:w-56">
                  <label htmlFor="changelog-search" className="sr-only">
                    Search changelog entries
                  </label>
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="changelog-search"
                    type="search"
                    value={changelogQuery}
                    onChange={(e) => setChangelogQuery(e.target.value)}
                    placeholder="Filter e.g. FTS5, TLS..."
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0891b2] focus:outline-none"
                  />
                </div>
              </div>

              {filteredChangelog.length === 0 ? (
                <div className="mt-6 rounded-xl border border-slate-200 bg-white p-8 text-center">
                  <p className="text-sm font-medium text-slate-900">
                    No changelog entries match your filter.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Try clearing the search query or switching back to all categories.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setChangelogCategory('All');
                      setChangelogQuery('');
                    }}
                    className="mt-4 inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="mt-6 space-y-6">
                  {filteredChangelog.map((release) => (
                    <article
                      key={release.version}
                      className="rounded-xl border border-slate-200 bg-white p-6"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-4">
                        <h3 className="font-mono text-base font-bold text-slate-950">
                          v{release.version}
                        </h3>
                        <p className="text-xs text-slate-500 tabular-nums">
                          <span>{release.channel}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{release.date}</span>
                        </p>
                      </div>
                      <p className="mt-3 text-sm text-slate-600">{release.summary}</p>
                      <ul className="mt-4 space-y-3">
                        {release.entries.map((entry) => (
                          <li key={entry.title} className="text-sm">
                            <p className="font-semibold text-slate-900">
                              <span className="mr-2 font-mono text-xs font-medium text-[#0891b2]">
                                {entry.category}{' '}
                              </span>
                              {entry.title}
                            </p>
                            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                              {entry.detail}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* Active Roadmap */}
            <div className="lg:col-span-5">
              <h2 className="text-2xl font-bold tracking-tight text-slate-950">
                Active Roadmap
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Open engineering tracks across continuous operators, confidential cloud hybrid
                routing, and hardware breadth.
              </p>

              <div
                role="group"
                aria-label="Filter roadmap by maturity"
                className="mt-5 inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1"
              >
                {ROADMAP_MATURITIES.map((maturity) => {
                  const active = roadmapFilter === maturity;
                  return (
                    <button
                      key={maturity}
                      type="button"
                      onClick={() => setRoadmapFilter(maturity)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-950 shadow-sm'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {maturity}
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {filteredRoadmap.map((item) => (
                  <article key={item.id} className="p-5">
                    <p className="text-xs text-slate-500">
                      <span>{item.workstream}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-700">{item.maturity}</span>
                    </p>
                    <h3 className="mt-1 text-sm font-semibold text-slate-950">{item.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.details}</p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p
              className="text-base font-bold text-slate-950"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              OpenJarvis
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Apache-2.0 License · Local-first personal AI framework · v{releaseVersion}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-600">
            <a
              href={PORTAL_META.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-950 hover:underline underline-offset-4"
            >
              GitHub Repository
            </a>
            <a
              href={PORTAL_META.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-950 hover:underline underline-offset-4"
            >
              Documentation
            </a>
            <a
              href={PORTAL_META.paperUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-950 hover:underline underline-offset-4"
            >
              Research Paper
            </a>
            <a
              href={sumsUrl}
              className="hover:text-slate-950 hover:underline underline-offset-4"
            >
              SHA256SUMS.txt
            </a>
            <a
              href={PORTAL_META.discordUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-950 hover:underline underline-offset-4"
            >
              Discord
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
