# Security Policy

OpenJarvis is built around a **local-first personal AI** architecture where models, memory, traces, and credentials stay on your own device by default. We take security vulnerabilities seriously across the Python runtime, Rust native extensions, Tauri desktop shell, and React web interface.

---

## Supported Versions

Security patches and dependency updates are published for the active beta and `1.0.x` lines:

| Version | Supported | Notes |
| --- | --- | --- |
| `1.1.1-beta` (latest beta) | Yes | Active security hardening, Desktop 1.0.5 parity & dependency updates |
| `1.0.5` | Yes | Upstream Desktop parity baseline |
| `1.0.0` – `1.0.3` | Upgrade | Upgrade to `1.1.1-beta` for TLS 1.2+, URL/OAuth/XML hardening & FTS5 search |
| `< 1.0.0` | No | Pre-release; no longer receives security fixes |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub Issues or Pull Requests.**

Instead, report vulnerabilities privately through one of these channels:

1. **GitHub Private Vulnerability Reporting (Preferred):**  
   Open a draft advisory at `https://github.com/open-jarvis/OpenJarvis/security/advisories/new`.
2. **Direct Maintainer Contact:**  
   Contact the OpenJarvis maintainers at Hazy Research / Scaling Intelligence Lab (Stanford SAIL) via the project contact listed on [openjarvis.stanford.edu](https://openjarvis.stanford.edu/).

### What to Include

- Affected component (`openjarvis` Python runtime, `rust/` crates, `frontend/` web UI, `frontend/src-tauri/` desktop shell, or installer/CI pipeline).
- Affected version or commit hash.
- Step-by-step reproduction instructions or a minimal proof of concept.
- Potential impact and any suggested remediation.

### Response Commitments

- **Acknowledgement:** Within **48 hours** of receipt.
- **Initial triage & severity assessment:** Within **5 business days**.
- **Patch & coordinated disclosure:** Target **14–30 days** depending on severity and upstream dependencies. We will credit reporters in release notes unless anonymity is requested.

---

## Security Architecture & Safeguards

OpenJarvis implements defense-in-depth across its five primitives:

### 1. Local-First Execution & Network Boundaries
- The API server (`jarvis serve`) binds to loopback (`127.0.0.1`) by default.
- Binding to `0.0.0.0` or non-loopback interfaces requires `OPENJARVIS_API_KEY`; unauthenticated LAN exposure is refused at startup.
- Outbound tool/HTTP requests pass through SSRF origin and private-network checks (`rust/crates/openjarvis-security/src/ssrf.rs`, `src/openjarvis/core/_network.py`).

### 2. Authentication & Credential Storage
- **HTTP & WebSocket Auth:** Programmatic clients authenticate via `Authorization: Bearer <key>`. Browser WebSocket clients authenticate via the `openjarvis.auth.v1` subprotocol (`Sec-WebSocket-Protocol`), never `?token=` URL query strings.
- **Desktop Secrets:** Cloud provider API keys in the desktop app are stored exclusively in the native OS credential store via `keyring` (macOS Keychain, Windows Credential Manager, Linux Secret Service).
- **Same-Origin API Guard:** All frontend API calls route through `apiFetch()` with strict origin/prefix validation and URL-encoded path segments so bearer tokens are never leaked cross-origin.

### 3. Content Rendering & Tool Execution Guards
- **Markdown & Citation Sanitization:** Both the React web interface (`rehype-citations.ts`, KaTeX `trust: false`) and the native desktop overlay (`overlay.html`) strictly allow only `http://`, `https://`, and `mailto:` links, blocking `javascript:` and `data:` payloads.
- **Prompt Injection, Taint Tracking & Capability Gates:** `openjarvis-security` provides injection scanning, taint propagation, file-policy confinement, rate limiting, and tiered skill trust levels (`bundled`, `indexed`, `unreviewed`, `workspace`).
- **Desktop Auto-Update Integrity:** Tauri updates are cryptographically verified against the embedded minisign public key before installation.

---

## Automated Security Verification in CI

Every pull request and release runs blocking security gates configured in `.github/workflows/security-sast.yml` and `.github/workflows/frontend.yml`:

- **Python SAST:** Bandit (`-lll -iii`) and Semgrep (`p/python`, `p/security-audit`, pinned container digest).
- **Python Dependencies:** Full OSV vulnerability audit across every locked package in `uv.lock` (`scripts/security/audit_dependencies.py`).
- **Rust Dependencies:** `cargo-deny` enforcing advisory, soundness, yank, and source-origin checks on `rust/Cargo.lock` and `frontend/src-tauri/Cargo.lock`.
- **Frontend Dependencies:** `npm audit` gated by strict policy validation (`frontend/scripts/check-audit.mjs`).
- **Time-Bounded Exceptions:** Any temporary upstream waiver in `.github/security/advisory-exceptions.json` requires exact version pinning, substantive justification, upstream link, and a maximum 90-day UTC expiry enforced in CI. See `.github/security/README.md` for governance rules.

---

## Safe Harbor

Good-faith security research conducted on your own local OpenJarvis instances in accordance with this policy is welcome and will not be met with legal action. Please avoid testing against third-party services, community leaderboards, or other users' data.
