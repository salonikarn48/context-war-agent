import { useState } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import type { ExplainResponse } from '../examples.ts';

interface JsonBlocksProps {
  result: ExplainResponse;
  onCopied?: (label: string) => void;
  onCopyError?: () => void;
}

export function JsonBlocks({ result, onCopied, onCopyError }: JsonBlocksProps) {
  const [openJudge, setOpenJudge] = useState(true);
  const [openExplain, setOpenExplain] = useState(false);
  const [copiedJudge, setCopiedJudge] = useState(false);
  const [copiedExplain, setCopiedExplain] = useState(false);

  const judgePayload = {
    decision: result.decision,
    evidence: result.evidence,
  };

  const judgeJson = JSON.stringify(judgePayload, null, 2);
  const explainJson = JSON.stringify(result, null, 2);

  async function copyText(text: string, which: 'judge' | 'explain') {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'judge') {
        setCopiedJudge(true);
        onCopied?.('Copied judge JSON');
        window.setTimeout(() => setCopiedJudge(false), 1800);
      } else {
        setCopiedExplain(true);
        onCopied?.('Copied explain JSON');
        window.setTimeout(() => setCopiedExplain(false), 1800);
      }
    } catch {
      if (which === 'judge') setCopiedJudge(false);
      else setCopiedExplain(false);
      onCopyError?.();
    }
  }

  return (
    <section
      aria-label="Raw JSON outputs"
      className="divide-y divide-slate-700/60 overflow-hidden rounded-sm border border-slate-700/60 bg-[#070b11]"
    >
      <div>
        <div className="flex items-center justify-between gap-2 bg-[#05080e] px-3 py-2">
          <button
            type="button"
            aria-expanded={openJudge}
            onClick={() => setOpenJudge((prev) => !prev)}
            className="flex flex-1 items-center gap-2 text-left font-mono text-[11px] font-semibold tracking-[0.1em] text-slate-200 uppercase transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-emerald-400 transition-transform duration-150 ${
                openJudge ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
            JUDGE CONTRACT JSON
            <span className="text-[10px] font-normal text-slate-500">
              &#123;decision, evidence&#125;
            </span>
          </button>

          <button
            type="button"
            onClick={() => void copyText(judgeJson, 'judge')}
            className="btn-console-secondary inline-flex h-7 items-center gap-1.5 whitespace-nowrap shrink-0 px-2.5 font-mono text-[10px] font-semibold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            {copiedJudge ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                COPIED
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-slate-400" aria-hidden="true" />
                COPY
              </>
            )}
          </button>
        </div>

        {openJudge && (
          <pre className="overflow-x-auto border-t border-slate-800 bg-[#04060a] px-3.5 py-3 font-mono text-xs leading-relaxed text-emerald-300">
            {judgeJson}
          </pre>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 bg-[#05080e] px-3 py-2">
          <button
            type="button"
            aria-expanded={openExplain}
            onClick={() => setOpenExplain((prev) => !prev)}
            className="flex flex-1 items-center gap-2 text-left font-mono text-[11px] font-semibold tracking-[0.1em] text-slate-200 uppercase transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-sky-400 transition-transform duration-150 ${
                openExplain ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
            EXPLAIN RESPONSE JSON
            <span className="text-[10px] font-normal text-slate-500">full payload</span>
          </button>

          <button
            type="button"
            onClick={() => void copyText(explainJson, 'explain')}
            className="btn-console-secondary inline-flex h-7 items-center gap-1.5 whitespace-nowrap shrink-0 px-2.5 font-mono text-[10px] font-semibold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            {copiedExplain ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                COPIED
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-slate-400" aria-hidden="true" />
                COPY
              </>
            )}
          </button>
        </div>

        {openExplain && (
          <pre className="overflow-x-auto border-t border-slate-800 bg-[#04060a] px-3.5 py-3 font-mono text-xs leading-relaxed text-slate-300">
            {explainJson}
          </pre>
        )}
      </div>
    </section>
  );
}
