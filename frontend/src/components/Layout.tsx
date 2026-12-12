import { useCallback, useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { ApprovalBell } from './ApprovalBell';
import { Sidebar } from './Sidebar/Sidebar';
import { SystemPulse } from './SystemPulse';
import { useAppStore } from '../lib/store';
import { checkHealth, getBase } from '../lib/api';

export function Layout() {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const [apiReachable, setApiReachable] = useState<boolean | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState<boolean>(false);

  const runHealthCheck = useCallback(async () => {
    setIsChecking(true);
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const ok = await checkHealth();
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start;
    setApiReachable(ok);
    setLatencyMs(ok ? Math.round(elapsed) : null);
    setLastChecked(
      new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
    setIsChecking(false);
  }, []);

  useEffect(() => {
    void runHealthCheck();
    const interval = setInterval(() => {
      void runHealthCheck();
    }, 30000);
    const onFocus = () => {
      void runHealthCheck();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [runHealthCheck]);

  const navigate = useNavigate();
  const backendLabel = getBase() || 'Same-origin API';
  const statusColor =
    apiReachable === true
      ? 'var(--color-success)'
      : apiReachable === false
        ? 'var(--color-error)'
        : 'var(--color-accent)';
  const statusLabel =
    apiReachable === true
      ? 'Backend Healthy'
      : apiReachable === false
        ? 'Backend Offline'
        : 'Checking Backend';

  return (
    <div className="flex flex-col h-full w-full overflow-hidden relative" style={{ paddingTop: '3px' }}>
      <div className="hud-backdrop" aria-hidden="true" />
      <SystemPulse apiReachable={apiReachable} />
      <ApprovalBell />

      {/* Top live backend health indicator header bar */}
      <header
        aria-label="Backend connection health"
        className="flex items-center justify-between gap-3 px-4 py-1.5 text-xs shrink-0 relative z-20"
        style={{
          background:
            apiReachable === false
              ? 'color-mix(in srgb, var(--color-error) 8%, var(--color-surface))'
              : 'var(--color-surface)',
          borderBottom: '1px solid var(--color-border)',
          color: 'var(--color-text-secondary)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full shrink-0 ${apiReachable === null ? 'animate-pulse' : ''}`}
            style={{ background: statusColor }}
          />
          <span className="font-medium shrink-0" style={{ color: 'var(--color-text)' }}>
            {statusLabel}
          </span>
          {apiReachable === true && latencyMs !== null && (
            <span className="font-mono tabular-nums shrink-0">
              {latencyMs < 1 ? '<1 ms' : `${latencyMs} ms`}
            </span>
          )}
          <span className="hidden sm:inline truncate opacity-80" title={backendLabel}>
            · {backendLabel}
          </span>
          {lastChecked && (
            <span className="hidden md:inline font-mono tabular-nums opacity-70 shrink-0">
              · {lastChecked}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void runHealthCheck()}
            disabled={isChecking}
            aria-label="Refresh backend health"
            className="inline-flex items-center gap-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          {apiReachable === false && (
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="underline cursor-pointer shrink-0 font-medium"
              style={{ color: 'var(--color-accent)' }}
            >
              Change URL
            </button>
          )}
        </div>
      </header>

      <div className="flex flex-1 min-h-0 relative z-10">
        <Sidebar />
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-20 bg-black/40 md:hidden"
            onClick={() => useAppStore.getState().setSidebarOpen(false)}
          />
        )}
        <main className="flex-1 flex flex-col min-w-0 h-full relative overflow-hidden" style={{ background: 'transparent' }}>
          <div className="flex-1 flex flex-col min-w-0 min-h-0 relative z-[2]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
