import { CheckSquare, Terminal } from 'lucide-react';
import { PanelHeader } from './ConsoleChrome.tsx';

const PROOF_IDS = new Set(['D1', 'D3', 'D5']);
const PACKET_IDS = Array.from({ length: 30 }, (_, i) => `D${i + 1}`);

function recordMeta(id: string): { label: string; tag: string } {
  if (id === 'D1') return { label: 'Final policy · CGPA >= 7.0, 0 backlogs', tag: 'CITED' };
  if (id === 'D3') return { label: 'Official grade sheet · CGPA 7.2', tag: 'CITED' };
  if (id === 'D5') return { label: 'Official clearance · 0 active backlogs', tag: 'CITED' };
  if (id === 'D2') return { label: 'Draft policy · CGPA >= 7.5', tag: 'IGNORED' };
  if (id === 'D4' || id === 'D14') return { label: 'Unofficial chat rumour', tag: 'IGNORED' };
  if (id === 'D9' || id === 'D18') return { label: 'Superseded extract', tag: 'IGNORED' };
  return { label: 'Unrelated drive / noise', tag: 'IGNORED' };
}

export function HeroVisual() {
  return (
    <div
      className="console-panel console-corners mx-auto w-full max-w-[680px] overflow-hidden"
      aria-hidden="true"
    >
      <PanelHeader
        index="PV"
        title="PACKET VIEWER // 30 RECORDS"
        dotColor="emerald"
        rightSlot={
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.1em] text-slate-400 tabular-nums">
            <Terminal className="h-3 w-3 text-emerald-400" />
            SCAN_ACTIVE
            <span className="animate-cursor-blink inline-block h-3 w-1.5 bg-emerald-400" />
          </span>
        }
      />

      {/* Column strip */}
      <div className="grid grid-cols-[44px_1fr_72px] border-b border-slate-700/60 bg-[#05070b] px-3 py-1.5 font-mono text-[10px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
        <span>ID</span>
        <span>RECORD</span>
        <span className="text-right">STATUS</span>
      </div>

      {/* 30-record compact matrix with scan sweep */}
      <div className="bg-console-grid relative max-h-[300px] overflow-hidden bg-[#05070b]/90 p-2 sm:p-2.5">
        {/* Functional horizontal scan beam */}
        <div className="animate-console-scan pointer-events-none absolute inset-x-0 top-0 z-20 h-10 bg-gradient-to-b from-transparent via-emerald-500/12 to-emerald-400/25">
          <div className="absolute inset-x-0 bottom-0 h-px bg-emerald-400/90 shadow-[0_0_10px_rgba(16,185,129,0.9)]" />
        </div>

        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {PACKET_IDS.map((id) => {
            const isProof = PROOF_IDS.has(id);
            const meta = recordMeta(id);
            if (isProof) {
              return (
                <div
                  key={id}
                  className="relative z-10 flex items-center justify-between gap-2 rounded-[2px] border border-emerald-500/60 bg-emerald-500/10 px-2 py-1 font-mono text-[11px]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 font-bold text-emerald-300 tabular-nums">{id}</span>
                    <span className="truncate text-[10px] text-emerald-100/90">{meta.label}</span>
                  </div>
                  <span className="shrink-0 rounded-[2px] border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.12em] text-emerald-200">
                    {meta.tag}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={id}
                className="flex items-center justify-between gap-2 rounded-[2px] border border-slate-800/80 bg-[#0a0f16]/80 px-2 py-1 font-mono text-[11px] opacity-65"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 text-slate-500 tabular-nums">{id}</span>
                  <span className="truncate text-[10px] text-slate-500">{meta.label}</span>
                </div>
                <span className="shrink-0 text-[9px] tracking-[0.1em] text-slate-600">
                  {meta.tag}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Verdict Terminal Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-700/70 bg-[#070b11] px-3 py-2.5 font-mono text-[11px]">
        <div className="flex items-center gap-2">
          <CheckSquare className="h-4 w-4 shrink-0 text-emerald-400" />
          <span className="text-slate-400 uppercase tracking-[0.12em]">VERDICT:</span>
          <span className="font-bold tracking-[0.08em] text-emerald-300">ELIGIBLE</span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[10px] tracking-[0.12em] text-slate-500 uppercase">PROOF:</span>
          <span className="rounded-[2px] border border-emerald-500/50 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-emerald-200 tabular-nums">
            [D1, D3, D5]
          </span>
        </div>
      </div>
    </div>
  );
}
