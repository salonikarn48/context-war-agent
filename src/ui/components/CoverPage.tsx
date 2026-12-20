import {
  ArrowRight,
  FileCheck2,
  FileSearch,
  GitCompareArrows,
  ListChecks,
  MessageSquareOff,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import type { AppRoute } from '../useHashRoute.ts';
import { PanelHeader } from './ConsoleChrome.tsx';
import { HeroVisual } from './HeroVisual.tsx';

interface CoverPageProps {
  onNavigate: (route: AppRoute) => void;
  onTryDemo: () => void;
}

const FEATURES = [
  {
    code: '01',
    icon: FileCheck2,
    title: 'Draft vs Final policy',
    description:
      'Final placement circulars always win over drafts or proposed thresholds, regardless of date or order.',
  },
  {
    code: '02',
    icon: GitCompareArrows,
    title: 'Corrections replace old records',
    description:
      'Official supersession chains resolve to the newest verified record and retire superseded extracts.',
  },
  {
    code: '03',
    icon: MessageSquareOff,
    title: 'Ignores rumours and noise',
    description:
      'Unofficial WhatsApp forwards, Slack hearsay, and off-topic messages are filtered out before deciding.',
  },
  {
    code: '04',
    icon: ListChecks,
    title: 'Minimal proof max 5 citations',
    description:
      'Returns the smallest distinct set of authoritative record IDs needed to prove the final verdict.',
  },
] as const;

const PIPELINE_STEPS = [
  {
    code: '01',
    icon: FileSearch,
    label: 'Extract',
    detail: 'Parse thresholds, facts, dates, and authority signals from every record.',
  },
  {
    code: '02',
    icon: ShieldCheck,
    label: 'Resolve',
    detail: 'Rank official authority, collapse supersession chains, drop rumours.',
  },
  {
    code: '03',
    icon: Scale,
    label: 'Decide',
    detail: 'Apply disqualifier-first evaluation and flag unresolved conflicts.',
  },
  {
    code: '04',
    icon: ListChecks,
    label: 'Cite',
    detail: 'Return strictly the minimal proof set (1 to 5 distinct record IDs).',
  },
] as const;

export function CoverPage({ onNavigate, onTryDemo }: CoverPageProps) {
  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 px-3 py-5 text-slate-100 sm:px-5 sm:py-7">
      {/* Primary Hero Console Panel */}
      <section className="console-panel console-corners overflow-hidden">
        <PanelHeader
          index="00"
          title="SYSTEM BRIEF // EVIDENCE-FIRST PLACEMENT AUDIT"
          dotColor="emerald"
          rightSlot={
            <span className="hidden font-mono text-[10px] tracking-[0.12em] text-slate-400 uppercase sm:inline">
              CONTRACT: {'{decision, evidence}'}
            </span>
          }
        />

        <div className="bg-console-grid grid grid-cols-1 gap-8 p-5 sm:p-7 lg:grid-cols-12 lg:items-center lg:gap-10 lg:p-9">
          {/* Left copy column */}
          <div className="lg:col-span-5">
            <div className="inline-flex items-center gap-2 rounded-[2px] border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-[0.16em] text-emerald-300 uppercase">
              <span className="status-dot-emerald h-1.5 w-1.5" aria-hidden="true" />
              Vibe Coding Hackathon
            </div>

            <h1 className="mt-5 font-display text-[clamp(2.2rem,4.8vw,3.65rem)] font-extrabold leading-[1.06] tracking-[-0.025em] text-white">
              Five records.
              <br />
              <span className="text-emerald-400">One verdict.</span>
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-[15px]">
              An evidence-first agent that decides campus placement eligibility from a noisy packet
              of 30 records—returning the decision and the minimal authoritative proof set.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onTryDemo}
                className="btn-console-primary inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap px-5 font-mono text-xs font-bold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
              >
                Try the demo
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/workbench')}
                className="btn-console-secondary inline-flex min-h-[40px] items-center justify-center whitespace-nowrap px-5 font-mono text-xs font-semibold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
              >
                Open workbench
              </button>
            </div>

            {/* Bordered Key Stats Cells */}
            <div
              aria-label="Packet filtering summary"
              className="mt-7 grid grid-cols-2 border border-slate-700/70 bg-[#05070b] sm:grid-cols-4"
            >
              <div className="border-b border-r border-slate-700/70 px-3 py-3 sm:border-b-0">
                <p className="font-mono text-xl font-bold text-white tabular-nums">30</p>
                <p className="console-label mt-0.5 !text-[9px]">IN</p>
              </div>
              <div className="border-b border-slate-700/70 px-3 py-3 sm:border-b-0 sm:border-r">
                <p className="font-mono text-xl font-bold text-slate-300 tabular-nums">27</p>
                <p className="console-label mt-0.5 !text-[9px]">IGNORED</p>
              </div>
              <div className="border-r border-slate-700/70 px-3 py-3">
                <p className="font-mono text-xl font-bold text-emerald-300 tabular-nums">3</p>
                <p className="console-label mt-0.5 !text-[9px] !text-emerald-300/80">CITED</p>
              </div>
              <div className="px-3 py-3">
                <p className="font-mono text-xl font-bold text-sky-300 tabular-nums">&lt;=5</p>
                <p className="console-label mt-0.5 !text-[9px]">MAX PROOF</p>
              </div>
            </div>
          </div>

          {/* Right terminal visual column */}
          <div className="lg:col-span-7">
            <HeroVisual />
          </div>
        </div>
      </section>

      {/* Pipeline 4-Step Console Row */}
      <section aria-label="How a verdict is made" className="mt-5 console-panel overflow-hidden">
        <PanelHeader
          index="01"
          title="DECISION PIPELINE"
          dotColor="sky"
          rightSlot={
            <button
              type="button"
              onClick={() => onNavigate('/how-it-works')}
              className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold tracking-[0.12em] text-emerald-300 uppercase transition-colors hover:text-emerald-200 focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              Full spec
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          }
        />

        <div className="grid grid-cols-1 divide-y divide-slate-700/60 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {PIPELINE_STEPS.map((step, idx) => {
            const Icon = step.icon;
            return (
              <div
                key={step.code}
                className={`p-4 sm:p-5 ${
                  idx === 0 || idx === 1 ? 'sm:border-b lg:border-b-0 border-slate-700/60' : ''
                } ${idx % 2 === 0 ? 'sm:border-r lg:border-r-0 border-slate-700/60' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-emerald-400 tabular-nums">
                    STEP [{step.code}]
                  </span>
                  <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </div>
                <h2 className="mt-3 font-mono text-sm font-bold tracking-[0.04em] text-white uppercase">
                  {step.label}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{step.detail}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Capabilities Grid */}
      <section aria-label="Key capabilities" className="mt-5 console-panel overflow-hidden">
        <PanelHeader index="02" title="AUTHORITY &amp; EVIDENCE GUARANTEES" dotColor="emerald" />

        <div className="grid grid-cols-1 divide-y divide-slate-700/60 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {FEATURES.map((feature, idx) => {
            const Icon = feature.icon;
            return (
              <article
                key={feature.code}
                className={`p-4 transition-colors hover:bg-[#0e1520] sm:p-5 ${
                  idx === 0 || idx === 1 ? 'sm:border-b lg:border-b-0 border-slate-700/60' : ''
                } ${idx % 2 === 0 ? 'sm:border-r lg:border-r-0 border-slate-700/60' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-[2px] border border-slate-700/80 bg-[#05070b] text-emerald-400">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                    [{feature.code}]
                  </span>
                </div>
                <h3 className="mt-3.5 text-sm font-semibold text-white">{feature.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                  {feature.description}
                </p>
              </article>
            );
          })}
        </div>
      </section>

      {/* Closing Action Strip */}
      <section className="mt-5 console-panel console-corners overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-[#070b11] px-5 py-5 sm:px-7">
          <div>
            <p className="console-label !text-emerald-300">[03] READY FOR EVALUATION</p>
            <h2 className="mt-1 font-display text-lg font-bold text-white sm:text-xl">
              Inspect built-in scenarios in the live console
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Edit records, run what-if diffs, audit every ignored line, and verify exact proof IDs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onTryDemo}
              className="btn-console-secondary inline-flex min-h-[40px] items-center justify-center whitespace-nowrap px-4 font-mono text-xs font-semibold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              Load demo packet
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/workbench')}
              className="btn-console-primary inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap px-5 font-mono text-xs font-bold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              Open workbench
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
