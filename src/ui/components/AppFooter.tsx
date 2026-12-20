import { Scale } from 'lucide-react';
import type { AppRoute } from '../useHashRoute.ts';

interface AppFooterProps {
  onNavigate: (route: AppRoute) => void;
}

export function AppFooter({ onNavigate }: AppFooterProps) {
  function handleNav(e: React.MouseEvent<HTMLAnchorElement>, target: AppRoute) {
    e.preventDefault();
    onNavigate(target);
  }

  return (
    <footer className="border-t border-slate-700/60 bg-[#05070b]">
      <div className="mx-auto flex max-w-[1400px] flex-col items-center justify-between gap-3 px-4 py-4 sm:flex-row sm:px-5">
        <a
          href="#/"
          onClick={(e) => handleNav(e, '/')}
          className="inline-flex items-center gap-2 font-mono text-[11px] font-bold tracking-[0.12em] text-slate-200 uppercase transition-colors hover:text-emerald-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-[2px] border border-emerald-500/50 bg-emerald-500/10 text-emerald-400">
            <Scale className="h-3 w-3" aria-hidden="true" />
          </span>
          Context War
        </a>

        <p className="text-center font-mono text-[10px] tracking-[0.1em] text-slate-500 uppercase">
          Context War // Placement Eligibility Audit Console
        </p>

        <nav
          aria-label="Footer navigation"
          className="flex items-center gap-4 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase"
        >
          <a
            href="#/"
            onClick={(e) => handleNav(e, '/')}
            className="text-slate-400 transition-colors hover:text-emerald-300 focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            Cover
          </a>
          <a
            href="#/workbench"
            onClick={(e) => handleNav(e, '/workbench')}
            className="text-slate-400 transition-colors hover:text-emerald-300 focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            Workbench
          </a>
          <a
            href="#/how-it-works"
            onClick={(e) => handleNav(e, '/how-it-works')}
            className="text-slate-400 transition-colors hover:text-emerald-300 focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            How it works
          </a>
        </nav>
      </div>
    </footer>
  );
}
