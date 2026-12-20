import {
  ArrowRight,
  CheckSquare,
  FileSearch,
  ListChecks,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import type { AppRoute } from '../useHashRoute.ts';
import { PanelHeader } from './ConsoleChrome.tsx';

interface HowItWorksPageProps {
  onNavigate: (route: AppRoute) => void;
  onTryDemo: () => void;
}

const TIMELINE_STEPS = [
  {
    number: '01',
    icon: FileSearch,
    title: 'Extract facts from every record',
    description:
      'Every policy circular, grade sheet, correction notice, and chat message is parsed into structured thresholds, student metrics, dates, source authority, and document references.',
  },
  {
    number: '02',
    icon: ShieldCheck,
    title: 'Resolve authority',
    description:
      'Final policies beat drafts regardless of date or document order, official corrections replace older records across supersession chains, and rumours or unofficial messages are ignored.',
  },
  {
    number: '03',
    icon: Scale,
    title: 'Decide with disqualifier-first logic',
    description:
      'A single proven disqualifier is enough to return ineligible immediately. Otherwise, missing authoritative facts or unresolved equal-authority conflicts produce insufficient_info.',
  },
  {
    number: '04',
    icon: ListChecks,
    title: 'Select the minimal proof, max 5 citations',
    description:
      'Only the smallest distinct set of live authoritative document IDs needed to prove the verdict is returned—between 1 and 5 IDs, with zero duplicates or noise.',
  },
] as const;

export function HowItWorksPage({ onNavigate, onTryDemo }: HowItWorksPageProps) {
  return (
    <main className="mx-auto w-full max-w-[1160px] flex-1 px-3 py-5 text-slate-100 sm:px-5 sm:py-7">
      {/* Header panel */}
      <section className="console-panel console-corners overflow-hidden">
        <PanelHeader index="00" title="SYSTEM ARCHITECTURE // SPECIFICATION" dotColor="sky" />
        <div className="bg-console-grid px-5 py-6 sm:px-7">
          <p className="console-label !text-emerald-300">AUDIT PIPELINE</p>
          <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-white sm:text-4xl">
            How it works
          </h1>
          <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-[15px]">
            Every placement packet runs through four auditable stages so the verdict is backed by
            minimal, high-authority evidence.
          </p>
        </div>
      </section>

      {/* Bordered 4-Step Stepper */}
      <section aria-label="Pipeline stages" className="mt-5 console-panel overflow-hidden">
        <PanelHeader index="01" title="PIPELINE STAGES" dotColor="emerald" />
        <ol className="divide-y divide-slate-700/60">
          {TIMELINE_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <li
                key={step.number}
                className="grid grid-cols-1 gap-3 p-4 transition-colors hover:bg-[#0e1520] sm:grid-cols-[92px_1fr] sm:items-start sm:gap-5 sm:p-5"
              >
                <div className="flex items-center gap-2.5 sm:flex-col sm:items-start sm:gap-2">
                  <span className="inline-flex h-8 w-12 items-center justify-center rounded-[2px] border border-emerald-500/50 bg-emerald-500/10 font-mono text-xs font-bold text-emerald-300 tabular-nums">
                    [{step.number}]
                  </span>
                  <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </div>

                <div>
                  <h2 className="text-base font-semibold text-white">{step.title}</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                    {step.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Worked Example Before / After Terminal Comparison */}
      <section
        aria-labelledby="worked-example-heading"
        className="mt-5 console-panel overflow-hidden"
      >
        <PanelHeader
          index="02"
          title="WORKED EXAMPLE // NEXA / ASHA"
          dotColor="emerald"
          rightSlot={
            <span className="hidden font-mono text-[10px] tracking-[0.1em] text-slate-400 sm:inline">
              QUERY: &ldquo;Is Asha eligible for Nexa?&rdquo;
            </span>
          }
        />

        <div className="p-4 sm:p-6">
          <div className="mb-4 sm:sr-only">
            <h2 id="worked-example-heading" className="text-base font-semibold text-white">
              Nexa / Asha
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Question: &ldquo;Is Asha eligible for Nexa?&rdquo;
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_48px_1fr] md:items-stretch">
            {/* Before terminal */}
            <div className="rounded-[2px] border border-slate-700/70 bg-[#05070b]">
              <div className="flex items-center justify-between border-b border-slate-700/70 bg-[#070b11] px-3 py-2">
                <span className="console-label">INPUT // NOISY PACKET</span>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  30 RECORDS
                </span>
              </div>
              <ul className="divide-y divide-slate-800/80 font-mono text-[12px]">
                <li className="flex items-start gap-2.5 px-3 py-2 text-emerald-200">
                  <span className="shrink-0 font-bold text-emerald-400">D1</span>
                  <span>Final Nexa policy (CGPA &gt;= 7.0, 0 backlogs)</span>
                </li>
                <li className="flex items-start gap-2.5 px-3 py-2 text-slate-500">
                  <span className="shrink-0 text-slate-600">D2</span>
                  <span>Draft policy (CGPA &gt;= 7.5) — ignored</span>
                </li>
                <li className="flex items-start gap-2.5 px-3 py-2 text-emerald-200">
                  <span className="shrink-0 font-bold text-emerald-400">D3</span>
                  <span>Official record (Asha CGPA 7.2)</span>
                </li>
                <li className="flex items-start gap-2.5 px-3 py-2 text-emerald-200">
                  <span className="shrink-0 font-bold text-emerald-400">D5</span>
                  <span>Official record (Asha 0 active backlogs)</span>
                </li>
                <li className="flex items-start gap-2.5 px-3 py-2 text-slate-500">
                  <span className="shrink-0 text-slate-600">..</span>
                  <span>D4, D6–D30: Rumours, noise, unrelated drives</span>
                </li>
              </ul>
            </div>

            {/* Arrow divider */}
            <div className="flex items-center justify-center">
              <div className="flex h-8 w-8 items-center justify-center rounded-[2px] border border-emerald-500/50 bg-emerald-500/10 text-emerald-300">
                <ArrowRight className="h-4 w-4 rotate-90 md:rotate-0" aria-hidden="true" />
              </div>
            </div>

            {/* After terminal */}
            <div className="flex flex-col rounded-[2px] border border-emerald-500/60 bg-[#05070b]">
              <div className="flex items-center justify-between border-b border-emerald-500/40 bg-emerald-950/35 px-3 py-2">
                <span className="console-label !text-emerald-300">OUTPUT // MINIMAL PROOF</span>
                <span className="font-mono text-[10px] text-emerald-300/90 tabular-nums">
                  3 / 30 CITED
                </span>
              </div>

              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <p className="console-label !text-[9px]">DECISION</p>
                  <div className="mt-1.5 flex items-center gap-2.5">
                    <CheckSquare className="h-6 w-6 shrink-0 text-emerald-400" aria-hidden="true" />
                    <p className="font-mono text-2xl font-bold tracking-[0.04em] text-emerald-300 uppercase">
                      eligible
                    </p>
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-800 pt-3">
                  <p className="console-label !text-[9px]">EVIDENCE ARRAY</p>
                  <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-xs font-semibold">
                    {['D1', 'D3', 'D5'].map((id) => (
                      <span
                        key={id}
                        className="rounded-[2px] border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1 text-emerald-200"
                      >
                        {id}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA panel */}
      <section className="mt-5 console-panel console-corners overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-[#070b11] px-5 py-4 sm:px-6">
          <div>
            <p className="console-label !text-emerald-300">[03] LIVE TEST</p>
            <p className="mt-1 text-sm font-semibold text-white">
              Jump straight into the workbench with the Nexa / Asha packet preloaded.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/workbench')}
              className="btn-console-secondary inline-flex min-h-[38px] items-center justify-center whitespace-nowrap px-4 font-mono text-xs font-semibold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              Open workbench
            </button>
            <button
              type="button"
              onClick={onTryDemo}
              className="btn-console-primary inline-flex min-h-[38px] items-center justify-center gap-2 whitespace-nowrap px-4 font-mono text-xs font-bold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              Try the demo
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
