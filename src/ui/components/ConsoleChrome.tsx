import { useEffect, useState, type ReactNode } from 'react';
import { Menu, Scale, X } from 'lucide-react';
import type { AppRoute } from '../useHashRoute.ts';

export type ApiHealthStatus = 'online' | 'unknown';

interface ConsoleTopBarProps {
  route: AppRoute;
  breadcrumb: string;
  apiStatus: ApiHealthStatus;
  runCount: number;
  onNavigate: (route: AppRoute) => void;
}

function formatUtcClock(date: Date): string {
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} UTC`;
}

export function ConsoleTopBar({
  route,
  breadcrumb,
  apiStatus,
  runCount,
  onNavigate,
}: ConsoleTopBarProps) {
  const [clock, setClock] = useState<string>(() => formatUtcClock(new Date()));
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatUtcClock(new Date()));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  function go(e: React.MouseEvent<HTMLAnchorElement>, target: AppRoute) {
    e.preventDefault();
    setMenuOpen(false);
    onNavigate(target);
  }

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-700/70 bg-[#070b11]">
      <div className="flex h-10 w-full items-center justify-between gap-3 px-3 sm:px-4">
        {/* Left: Logo + System Title */}
        <a
          href="#/"
          onClick={(e) => go(e, '/')}
          className="inline-flex min-w-0 shrink-0 items-center gap-2 whitespace-nowrap font-mono text-[11px] font-bold tracking-[0.12em] text-slate-100 uppercase transition-colors hover:text-emerald-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-emerald-500/60 bg-emerald-500/10 text-emerald-400">
            <Scale className="h-3 w-3" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline">CONTEXT WAR // PLACEMENT AUDIT</span>
          <span className="sm:hidden">CONTEXT WAR</span>
        </a>

        {/* Centre: Mono breadcrumb path */}
        <div
          aria-label="Current path"
          className="hidden min-w-0 truncate font-mono text-[11px] text-slate-400 lg:block"
        >
          <span className="text-slate-600">/</span>{' '}
          <span className="text-slate-200">{breadcrumb}</span>
        </div>

        {/* Right: Live API indicator, RUNS counter, UTC clock, Nav menu */}
        <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] tracking-[0.1em] uppercase">
          <span
            className={`inline-flex items-center gap-1.5 whitespace-nowrap ${
              apiStatus === 'online' ? 'text-emerald-300' : 'text-slate-400'
            }`}
            title="Live check against GET /health"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                apiStatus === 'online'
                  ? 'status-dot-emerald animate-status-pulse'
                  : 'status-dot-slate'
              }`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">API:</span>{' '}
            {apiStatus === 'online' ? 'ONLINE' : 'UNKNOWN'}
          </span>

          <span className="hidden h-3 w-px bg-slate-700/80 md:inline-block" aria-hidden="true" />

          <span className="hidden whitespace-nowrap text-slate-300 tabular-nums md:inline">
            RUNS: <span className="text-white">{runCount}</span>
          </span>

          <span className="hidden h-3 w-px bg-slate-700/80 sm:inline-block" aria-hidden="true" />

          <span className="hidden whitespace-nowrap text-slate-400 tabular-nums sm:inline">
            {clock}
          </span>

          {/* Compact desktop nav links */}
          <nav aria-label="Primary navigation" className="hidden items-center gap-1 xl:flex">
            <span className="mx-1 h-3 w-px bg-slate-700/80" aria-hidden="true" />
            {(
              [
                { target: '/', label: 'COVER' },
                { target: '/workbench', label: 'WORKBENCH' },
                { target: '/how-it-works', label: 'DOCS' },
              ] as const
            ).map((item) => {
              const active = route === item.target;
              return (
                <a
                  key={item.target}
                  href={`#${item.target}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => go(e, item.target)}
                  className={`rounded-sm px-2 py-1 text-[10px] font-semibold tracking-[0.12em] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                    active
                      ? 'border border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                      : 'border border-transparent text-slate-400 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-slate-700/80 bg-[#0a0f16] text-slate-300 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400 xl:hidden"
          >
            {menuOpen ? (
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Menu className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible system menu */}
      {menuOpen && (
        <nav
          aria-label="System navigation"
          className="border-t border-slate-700/70 bg-[#05070b] px-3 py-2 xl:hidden"
        >
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tracking-[0.12em] uppercase">
            {(
              [
                { target: '/', label: '01 COVER' },
                { target: '/workbench', label: '02 WORKBENCH' },
                { target: '/how-it-works', label: '03 HOW IT WORKS' },
              ] as const
            ).map((item) => {
              const active = route === item.target;
              return (
                <a
                  key={item.target}
                  href={`#${item.target}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => go(e, item.target)}
                  className={`rounded-sm border px-2.5 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                    active
                      ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-700/70 bg-[#0a0f16] text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
            <span className="ml-auto text-[10px] text-slate-500 tabular-nums md:hidden">
              RUNS: {runCount} · {clock}
            </span>
          </div>
        </nav>
      )}
    </header>
  );
}

interface ConsoleStatusBarProps {
  extractionSource: string | null;
  lastRunTime: string | null;
}

export function ConsoleStatusBar({ extractionSource, lastRunTime }: ConsoleStatusBarProps) {
  return (
    <div
      role="contentinfo"
      aria-label="System status bar"
      className="flex min-h-[24px] w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-700/70 bg-[#070b11] px-3 py-1 font-mono text-[10px] tracking-[0.1em] text-slate-400 uppercase sm:px-4"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="text-slate-300">
          ENGINE: <span className="text-emerald-300">rule-based resolver</span>
        </span>
        <span className="text-slate-700" aria-hidden="true">
          |
        </span>
        <span>
          EXTRACTION:{' '}
          <span className="text-slate-200">{extractionSource ?? 'standby'}</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
        <span>
          LAST RUN: <span className="text-slate-200">{lastRunTime ?? '--:--:--'}</span>
        </span>
        <span className="text-slate-700" aria-hidden="true">
          |
        </span>
        <span className="text-slate-500">VER: 1.0</span>
      </div>
    </div>
  );
}

interface PanelHeaderProps {
  title: string;
  index?: string;
  dotColor?: 'emerald' | 'rose' | 'amber' | 'sky' | 'slate';
  rightSlot?: ReactNode;
}

export function PanelHeader({
  title,
  index,
  dotColor = 'emerald',
  rightSlot,
}: PanelHeaderProps) {
  const dotClass =
    dotColor === 'rose'
      ? 'status-dot-rose'
      : dotColor === 'amber'
        ? 'status-dot-amber'
        : dotColor === 'sky'
          ? 'status-dot-sky'
          : dotColor === 'slate'
            ? 'status-dot-slate'
            : 'status-dot-emerald';

  return (
    <div className="console-panel-head">
      <div className="flex min-w-0 items-center gap-2">
        {index && (
          <span className="font-mono text-[10px] font-semibold tracking-[0.08em] text-emerald-400/90 tabular-nums">
            [{index}]
          </span>
        )}
        <span className="console-label truncate text-slate-200">{title}</span>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {rightSlot}
        <span className={`h-1.5 w-1.5 shrink-0 rounded-none ${dotClass}`} aria-hidden="true" />
      </div>
    </div>
  );
}
