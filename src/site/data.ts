export type PlatformId = 'all' | 'linux' | 'windows' | 'macos';
export type ArtifactPlatform = Exclude<PlatformId, 'all'>;

export interface InstallerArtifact {
  id: string;
  platform: ArtifactPlatform;
  label: string;
  filename: string;
  format: string;
  arch: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
  installHint: string;
  recommended?: boolean;
}

export interface DownloadManifest {
  version: string;
  channel: string;
  artifacts: Array<{
    id: string;
    label: string;
    filename: string;
    format: string;
    arch: string;
    sizeBytes: number;
    sha256: string;
    downloadUrl: string;
  }>;
}

export interface ParityItem {
  id: string;
  ref: string;
  title: string;
  scope: string;
  verification: string;
  verified: boolean;
}

export interface PrimitiveItem {
  index: string;
  name: string;
  summary: string;
  modules: string;
}

export interface SecurityControl {
  id: string;
  area: string;
  gate: string;
  scope: string;
  status: 'Active' | 'Renewed' | 'Action Needed';
  detail: string;
}

export interface ReleaseReadinessItem {
  id: string;
  category: 'CI & Security' | 'Fork Metadata' | 'Packaging & Release';
  title: string;
  location: string;
  done: boolean;
  note: string;
}

export type ChangelogCategory = 'Security' | 'Fixed' | 'Added' | 'Changed';

export interface ChangelogRelease {
  version: string;
  date: string;
  channel: 'Beta' | 'Parity Baseline' | 'Stable';
  summary: string;
  entries: Array<{
    category: ChangelogCategory;
    title: string;
    detail: string;
  }>;
}

export type RoadmapMaturity = 'Ready' | 'Design Needed' | 'Research-Stage';

export interface RoadmapItem {
  id: string;
  workstream: string;
  title: string;
  maturity: RoadmapMaturity;
  details: string;
}

export const PORTAL_META = {
  version: '1.1.1-beta',
  debRpmVersion: '1.1.1~beta',
  msiVersion: '1.1.1.0',
  channel: 'beta',
  upstreamBaseline: 'OpenJarvis Desktop 1.0.5 (bb5bd1a)',
  license: 'Apache-2.0',
  pythonSupport: 'Python 3.11 – 3.13',
  rustMinimum: 'Rust 1.89+ (17 crates)',
  repoUrl: 'https://github.com/open-jarvis/OpenJarvis',
  docsUrl: 'https://open-jarvis.github.io/OpenJarvis/',
  paperUrl: 'https://arxiv.org/abs/2605.17172',
  siteUrl: 'https://openjarvis.stanford.edu/',
  discordUrl: 'https://discord.gg/CMVBmDQ5Fj',
} as const;

export const FALLBACK_ARTIFACTS: InstallerArtifact[] = [
  {
    id: 'linux-deb',
    platform: 'linux',
    label: 'Linux (Debian / Ubuntu)',
    filename: 'openjarvis_1.1.1-beta_amd64.deb',
    format: '.deb',
    arch: 'x86_64',
    sizeBytes: 148880,
    sha256: 'd2032b2e5546cfeb7095e84b116f28e4534dad75471079ee681ae68e3fa94c72',
    downloadUrl: '/downloads/openjarvis_1.1.1-beta_amd64.deb',
    installHint: 'sudo dpkg -i openjarvis_1.1.1-beta_amd64.deb && openjarvis --install',
    recommended: true,
  },
  {
    id: 'linux-run',
    platform: 'linux',
    label: 'Linux Self-Extracting Installer',
    filename: 'openjarvis-1.1.1-beta-linux-x86_64.run',
    format: '.run',
    arch: 'x86_64',
    sizeBytes: 209072,
    sha256: '5df89a400bf742e9663dd7a2a8b21c2e8b4b8b5fe0618b863e914ef6c7f3bb92',
    downloadUrl: '/downloads/openjarvis-1.1.1-beta-linux-x86_64.run',
    installHint: 'chmod +x openjarvis-1.1.1-beta-linux-x86_64.run && ./openjarvis-1.1.1-beta-linux-x86_64.run',
  },
  {
    id: 'linux-tar',
    platform: 'linux',
    label: 'Linux Portable Archive',
    filename: 'openjarvis-1.1.1-beta-linux-x86_64.tar.gz',
    format: '.tar.gz',
    arch: 'x86_64',
    sizeBytes: 153967,
    sha256: 'aae15d88ca7cc9cfb53769ac2e17243305ee6d6dfc6c008c1c09a2aea0fe636b',
    downloadUrl: '/downloads/openjarvis-1.1.1-beta-linux-x86_64.tar.gz',
    installHint: 'tar -xzf openjarvis-1.1.1-beta-linux-x86_64.tar.gz && ./openjarvis-1.1.1-beta-linux-x86_64/scripts/install.sh',
  },
  {
    id: 'windows-zip',
    platform: 'windows',
    label: 'Windows Setup Bundle (CMD + PowerShell + NSIS/WiX)',
    filename: 'openjarvis-1.1.1-beta-windows-x64.zip',
    format: '.zip',
    arch: 'x64 / ARM64',
    sizeBytes: 38561,
    sha256: '39d9359691b8b0a62376a1c7269256e9400d36548892d370690786720f429ae1',
    downloadUrl: '/downloads/openjarvis-1.1.1-beta-windows-x64.zip',
    installHint: 'Expand-Archive openjarvis-1.1.1-beta-windows-x64.zip . ; .\\Install-OpenJarvis.cmd',
    recommended: true,
  },
  {
    id: 'macos-tar',
    platform: 'macos',
    label: 'macOS Universal App Bundle (.app + LaunchAgent)',
    filename: 'openjarvis-1.1.1-beta-macos-universal.tar.gz',
    format: '.tar.gz',
    arch: 'Universal (arm64 + x86_64)',
    sizeBytes: 2585906,
    sha256: 'cbad9f9b351d4fc1f9d87a501966d206f27bb7b2d708d8fd4a1cf08cbd2d10e1',
    downloadUrl: '/downloads/openjarvis-1.1.1-beta-macos-universal.tar.gz',
    installHint: 'tar -xzf openjarvis-1.1.1-beta-macos-universal.tar.gz && open OpenJarvis.app',
    recommended: true,
  },
];

export const PRIMITIVES: PrimitiveItem[] = [
  {
    index: '01',
    name: 'Intelligence',
    summary: 'Unified catalog and capability profiles spanning local Ollama, MLX, llama.cpp, vLLM, and optional cloud fallback.',
    modules: 'openjarvis.intelligence · model_catalog',
  },
  {
    index: '02',
    name: 'Engine',
    summary: 'Hardware-aware inference runtime measuring tokens per second, energy in watt-hours, FLOPs, and latency on every call.',
    modules: 'openjarvis-engine · ollama · llamacpp · apple_fm',
  },
  {
    index: '03',
    name: 'Agents',
    summary: 'Eight built-in on-demand, scheduled, and continuous operators including Morning Digest, Deep Research, and CodeAct.',
    modules: 'openjarvis-agents · orchestrator · monitor_operative',
  },
  {
    index: '04',
    name: 'Tools & Memory',
    summary: 'Local hybrid retrieval (SQLite FTS5, BM25, FAISS, Knowledge Graph) with strict file-policy and SSRF confinement.',
    modules: 'openjarvis-tools · openjarvis-traces · connectors',
  },
  {
    index: '05',
    name: 'Learning',
    summary: 'Trace-driven skill optimization, complexity routing, DSPy/GEPA tuning, and LLM-guided spec search over local history.',
    modules: 'openjarvis-learning · spec_search · bandit',
  },
];

export const DESKTOP_PARITY_MATRIX: ParityItem[] = [
  {
    id: 'parity-1197',
    ref: '#1197',
    title: 'Immediate model hydration after first-run setup',
    scope: 'frontend/src/App.tsx',
    verification: 'Loads models immediately on setup completion and retains loaded models if background refresh fails.',
    verified: true,
  },
  {
    id: 'parity-1168',
    ref: '#1168',
    title: 'Windows OAuth URL handling without query truncation',
    scope: 'src/openjarvis/core/utils.py',
    verification: 'Uses os.startfile() on Windows so & query parameters are never split by cmd.exe.',
    verified: true,
  },
  {
    id: 'parity-1136',
    ref: '#1136',
    title: 'Runtime native Rust extension build and verification',
    scope: 'frontend/src-tauri/src/lib.rs · .github/workflows/desktop.yml',
    verification: 'Compiles openjarvis_rust via Maturin and asserts runtime importability in setup and CI.',
    verified: true,
  },
  {
    id: 'parity-1138',
    ref: '#1138',
    title: 'Synchronized SQLite FTS5 trace search index',
    scope: 'rust/crates/openjarvis-traces/src/store.rs · traces_fts triggers',
    verification: 'Atomic AFTER INSERT/UPDATE/DELETE triggers with legacy backfill and safe query quoting.',
    verified: true,
  },
  {
    id: 'parity-multiarch',
    ref: 'Multi-Arch',
    title: 'Cross-platform desktop & ARM64 packaging',
    scope: '.github/workflows/desktop.yml · scripts/build-installers.sh',
    verification: 'macOS Intel & Apple Silicon, Windows x64 & ARM64 PE check, Linux DEB/RPM/AppImage/.run/.tar.gz.',
    verified: true,
  },
];

export const SECURITY_CONTROLS: SecurityControl[] = [
  {
    id: 'sec-sast',
    area: 'Python SAST',
    gate: 'Bandit (-lll -iii) & Semgrep (pinned digest)',
    scope: 'src/openjarvis · scripts/security',
    status: 'Active',
    detail: 'Blocks high-severity/high-confidence Python issues, clear-text credential logging, unsafe eval(), and DTD/XXE XML parsing.',
  },
  {
    id: 'sec-python-deps',
    area: 'Python Dependencies',
    gate: 'OSV Lockfile Audit (audit_dependencies.py)',
    scope: 'uv.lock · .github/security/advisory-exceptions.json',
    status: 'Renewed',
    detail: 'Audits every locked PyPI package across all extras; time-bounded exceptions renewed to 2027-03-01 within the 90-day policy.',
  },
  {
    id: 'sec-rust-deps',
    area: 'Rust Crates',
    gate: 'cargo-deny 0.21.0 (advisories + sources)',
    scope: 'rust/Cargo.lock · frontend/src-tauri/Cargo.lock',
    status: 'Renewed',
    detail: 'Enforces crates.io origin checks, rejects yanked/unsound crates; run cargo update -p quinn-proto in full git clone to clear Dependabot #2/#3.',
  },
  {
    id: 'sec-frontend-audit',
    area: 'Desktop Frontend',
    gate: 'npm audit + check-audit.mjs policy gate',
    scope: 'frontend/package-lock.json',
    status: 'Renewed',
    detail: 'Dev-only low-severity deepmerge chain exception renewed to 2027-03-01 with full node:test coverage and zero runtime bypasses.',
  },
  {
    id: 'sec-codeql',
    area: 'Server Path Confinement',
    gate: 'CodeQL Path Traversal (#40–#44)',
    scope: 'src/openjarvis/server/{api_routes,app,connectors_router}.py',
    status: 'Action Needed',
    detail: 'Apply Path.resolve().is_relative_to(base.resolve()) in full git repository where server/, traces/, and tests/ reside.',
  },
];

export const RELEASE_READINESS_CHECKLIST: ReleaseReadinessItem[] = [
  {
    id: 'rel-pages',
    category: 'CI & Security',
    title: 'GitHub Pages portal workflow isolated from MkDocs push deploy',
    location: '.github/workflows/pages.yml · .github/workflows/docs.yml',
    done: true,
    note: 'docs.yml only deploys on manual workflow_dispatch; pages.yml builds and deploys dist/site on push to main.',
  },
  {
    id: 'rel-exceptions',
    category: 'CI & Security',
    title: 'Security exception expiry windows within 90-day UTC policy',
    location: '.github/security/advisory-exceptions.json · frontend/scripts/check-audit.mjs',
    done: true,
    note: 'Audited expiry dates renewed to 2027-03-01 so CI / security, CI / lint, and Frontend CI remain green.',
  },
  {
    id: 'rel-codeql',
    category: 'CI & Security',
    title: 'Close CodeQL #40–#44 and update lockfiles in full Git clone',
    location: 'src/openjarvis/server/ · uv.lock · rust/Cargo.lock',
    done: false,
    note: 'Run Path.resolve().is_relative_to() fixes plus cargo update -p quinn-proto and uv lock upgrade in your full checkout.',
  },
  {
    id: 'rel-updater',
    category: 'Fork Metadata',
    title: 'Point Tauri updater endpoint and signing pubkey to release repo',
    location: 'frontend/src-tauri/tauri.conf.json · GitHub Secrets',
    done: false,
    note: 'Configure TAURI_SIGNING_PRIVATE_KEY and update plugins.updater.endpoints before tagging desktop-v1.1.1-beta.',
  },
  {
    id: 'rel-installers',
    category: 'Packaging & Release',
    title: 'Synchronized v1.1.1-beta installer archives and SHA-256 sums',
    location: 'public/downloads/manifest.json · scripts/build-installers.sh',
    done: true,
    note: 'Linux (.deb, .run, .tar.gz), Windows (.zip), and macOS (.tar.gz) verified packages aligned across manifests.',
  },
];

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    version: '1.1.1-beta',
    date: '2026-12-10',
    channel: 'Beta',
    summary: 'Security hardening, CI stability fixes, and refreshed cross-platform beta installers.',
    entries: [
      {
        category: 'Security',
        title: 'Removed sensitive endpoint URL logging & enforced TLS 1.2+',
        detail: 'Replaced raw URL logs with engine identifiers, enforced ssl.TLSVersion.TLSv1_2, and added strict Google OAuth client ID suffix validation.',
      },
      {
        category: 'Security',
        title: 'Hardened AttachmentStore, RLM sandbox, RSS XML parser, and WhatsApp bridge',
        detail: 'Added SHA-256 base-directory confinement, AST + restricted-builtins sandbox, DTD/entity rejection, and upgraded Baileys bridge to 0 vulnerabilities.',
      },
      {
        category: 'Security',
        title: 'Least-privilege GitHub Actions permissions & in-memory web API keys',
        detail: 'Declared explicit permissions blocks across workflows and kept web client keys in memory instead of localStorage.',
      },
      {
        category: 'Fixed',
        title: 'Rust TraceStore::search() borrow lifetime & Python config forward refs',
        detail: 'Resolved E0597 lifetime compile failure in openjarvis-traces and scoped typing.get_type_hints() in validate_config_key().',
      },
      {
        category: 'Fixed',
        title: 'GitHub Pages isolation and fork-safe autotag workflow',
        detail: 'Eliminated Pages deploy races between docs.yml and pages.yml and cleanly skipped autotag on forks without upstream release tags.',
      },
    ],
  },
  {
    version: '1.1.0-beta.1',
    date: '2026-12-10',
    channel: 'Beta',
    summary: 'Completed 5/5 upstream Desktop 1.0.5 parity with synchronized SQLite FTS5 trace search.',
    entries: [
      {
        category: 'Added',
        title: 'Synchronized SQLite FTS5 trace search index (#1138)',
        detail: 'External-content traces_fts table maintained atomically via INSERT/UPDATE/DELETE triggers with automatic legacy database backfill.',
      },
      {
        category: 'Added',
        title: 'Reproducible beta installer pipeline across Linux, Windows, and macOS',
        detail: 'Added build-installers.sh generating .deb, .run, .tar.gz, Windows .zip (NSIS/WiX), and macOS universal .app archives with SHA256SUMS.txt.',
      },
      {
        category: 'Changed',
        title: 'Pre-release version alignment above upstream 1.0.5',
        detail: 'Synchronized Debian/RPM (~beta), WiX numeric ProductVersion, Tauri, and portal manifests.',
      },
    ],
  },
  {
    version: '1.0.5',
    date: '2026-11-11',
    channel: 'Parity Baseline',
    summary: 'Upstream OpenJarvis Desktop baseline verified present across this build.',
    entries: [
      {
        category: 'Fixed',
        title: 'Empty model selector after desktop setup (#1197)',
        detail: 'Hydrates available models immediately after setup finishes and preserves existing models on refresh failure.',
      },
      {
        category: 'Fixed',
        title: 'Windows OAuth query parameter truncation (#1168)',
        detail: 'Switched Windows browser launch to os.startfile(url) so & parameters remain intact.',
      },
      {
        category: 'Added',
        title: 'Native Windows ARM64 desktop packaging and runtime Rust verification (#1136)',
        detail: 'Pairs native ARM64 desktop + Ollama binaries with the x64 Python backend and validates openjarvis_rust on startup.',
      },
    ],
  },
  {
    version: '1.0.3',
    date: '2026-12-10',
    channel: 'Stable',
    summary: 'Markdown/citation XSS hardening, Windows 11 24H2 RAM probe, and Apache-2.0 alignment.',
    entries: [
      {
        category: 'Security',
        title: 'Overlay markdown & research citation URL scheme allowlist',
        detail: 'Restricted clickable links to http://, https://, and mailto:, blocking javascript: and data: payloads with rel="noopener noreferrer".',
      },
      {
        category: 'Security',
        title: 'Eliminated eval() in Python config resolution & encoded API segments',
        detail: 'Replaced eval() with typing.get_type_hints() and enforced encodeURIComponent() for dynamic client API routes.',
      },
      {
        category: 'Fixed',
        title: 'Windows 11 24H2+ RAM detection without wmic',
        detail: 'Added PowerShell CIM and GlobalMemoryStatusEx probes so starter model selection works accurately on modern Windows 11.',
      },
    ],
  },
];

export const ROADMAP_ITEMS: RoadmapItem[] = [
  {
    id: 'rm-op-health',
    workstream: 'Continuous Operators',
    title: 'Operator health checks & heartbeat monitoring',
    maturity: 'Ready',
    details: 'Add liveness probes to OperatorManager and surface stalled operator alerts in jarvis operators status.',
  },
  {
    id: 'rm-cap-policy',
    workstream: 'Continuous Operators',
    title: 'Capability policy enforcement on manifests',
    maturity: 'Ready',
    details: 'Wire required_capabilities fields in operator manifests into the RBAC CapabilityPolicy runtime.',
  },
  {
    id: 'rm-redact-cloud',
    workstream: 'Secure Cloud Collaboration',
    title: 'Mandatory redaction-before-cloud pipeline',
    maturity: 'Ready',
    details: 'Run GuardrailsEngine in REDACT mode before any hybrid local-to-cloud prompt escalation.',
  },
  {
    id: 'rm-minion-proto',
    workstream: 'Secure Cloud Collaboration',
    title: 'Minions sequential & parallel local-cloud protocol',
    maturity: 'Design Needed',
    details: 'Local models compress private context while frontier models reason over compact summaries.',
  },
  {
    id: 'rm-tee-attest',
    workstream: 'Secure Cloud Collaboration',
    title: 'Cryptographic TEE attestation & taint routing',
    maturity: 'Design Needed',
    details: 'Restrict PII/secret tainted contexts to verified confidential computing endpoints.',
  },
  {
    id: 'rm-amd-igpu',
    workstream: 'Hardware Breadth',
    title: 'AMD Ryzen AI iGPU (Vulkan) & GPU specs expansion',
    maturity: 'Ready',
    details: 'Add hardware detection, energy monitoring, and specs for Strix Point, Intel Arc, Jetson Orin, and Snapdragon.',
  },
  {
    id: 'rm-self-improve',
    workstream: 'Continuous Operators',
    title: 'Self-improving operators via trace feedback',
    maturity: 'Research-Stage',
    details: 'Tune prompts, tool selection, and energy-aware routing policies directly from local trace evaluations.',
  },
  {
    id: 'rm-spec-decode',
    workstream: 'Secure Cloud Collaboration',
    title: 'Speculative decoding (local draft + cloud verify)',
    maturity: 'Research-Stage',
    details: 'Generate candidate tokens on device and verify batches remotely to cut latency and cloud cost.',
  },
];
