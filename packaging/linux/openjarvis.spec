Name:           openjarvis
Version:        1.1.1~beta
Release:        1%{?dist}
Summary:        Personal AI, On Personal Devices — local-first AI agent stack (Beta)
License:        Apache-2.0
URL:            https://open-jarvis.github.io/OpenJarvis/
Source0:        %{name}-1.1.1-beta-linux-x86_64.tar.gz
BuildArch:      x86_64
Requires:       python3 >= 3.11, curl, git

%description
OpenJarvis is a modular, local-first framework for personal AI agents built
around five composable primitives: Intelligence, Engine, Agents, Tools & Memory,
and Learning. Includes hardware-aware energy telemetry and trace debugging.

%prep
%setup -q -n openjarvis-1.1.1-beta-linux-x86_64

%install
mkdir -p %{buildroot}%{_bindir}
mkdir -p %{buildroot}%{_libdir}/openjarvis
mkdir -p %{buildroot}%{_datadir}/applications
mkdir -p %{buildroot}%{_datadir}/icons/hicolor/256x256/apps
mkdir -p %{buildroot}%{_docdir}/openjarvis

install -m 0755 bin/openjarvis %{buildroot}%{_bindir}/openjarvis
install -m 0755 scripts/install.sh %{buildroot}%{_libdir}/openjarvis/install.sh
install -m 0755 scripts/jarvis-uninstall.sh %{buildroot}%{_libdir}/openjarvis/jarvis-uninstall.sh
install -m 0755 scripts/quickstart.sh %{buildroot}%{_libdir}/openjarvis/quickstart.sh
install -m 0644 share/openjarvis.desktop %{buildroot}%{_datadir}/applications/openjarvis.desktop
install -m 0644 share/openjarvis.png %{buildroot}%{_datadir}/icons/hicolor/256x256/apps/openjarvis.png
install -m 0644 LICENSE NOTICE SECURITY.md CHANGELOG.md README.md %{buildroot}%{_docdir}/openjarvis/

%files
%{_bindir}/openjarvis
%{_libdir}/openjarvis/*
%{_datadir}/applications/openjarvis.desktop
%{_datadir}/icons/hicolor/256x256/apps/openjarvis.png
%doc %{_docdir}/openjarvis/*

%changelog
* Thu Dec 10 2026 OpenJarvis Contributors <openjarvis@stanford.edu> - 1.1.1~beta-1
- Fixed Rust TraceStore::search borrow lifetime (E0597) and config.py validate_config_key forward-ref handling
- Eliminated clear-text endpoint logging, enforced TLS 1.2+, hardened Google OAuth parsing, and updated WhatsApp bridge

* Thu Dec 10 2026 OpenJarvis Contributors <openjarvis@stanford.edu> - 1.1.0~beta.1-1
- Full upstream Desktop 1.0.5 parity including synchronized FTS5 trace search (#1138)
- Beta release packaging above official 1.0.5 with security hardening and SHA-256 verification

* Thu Dec 10 2026 OpenJarvis Contributors <openjarvis@stanford.edu> - 1.0.3-1
- Security hardening (overlay/citation XSS fixes, API encoding, OAuth validation)
- License & version alignment across Python, Rust, and Tauri packages
- Added reproducible Linux (.deb/.rpm/.run/.tar.gz), Windows, and macOS installers
