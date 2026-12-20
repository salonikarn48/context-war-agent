import { useState } from 'react';
import { PencilLine } from 'lucide-react';
import type { ConflictEntry, DocInput, ExplainResponse, IgnoredEntry } from '../examples.ts';

type AuditFilter = 'all' | 'cited' | 'live' | 'ignored' | 'conflicts';
type DocStatus = 'CITED' | 'LIVE' | 'IGNORED' | 'CONFLICT';

interface AuditTrailProps {
  documents: DocInput[];
  result: ExplainResponse;
  onWhatIfEdit: (docId: string) => void;
}

interface AuditedDoc {
  id: string;
  text: string;
  status: DocStatus;
  reasons: string[];
  reasonCategory: string | null;
  conflictDetails: string[];
  liveSummary: string[];
}

function categorizeIgnoredReason(reasons: string[]): string {
  const joined = reasons.join(' ').toLowerCase();
  if (/draft|proposal|tentative|proposed/.test(joined)) return 'DRAFT';
  if (/supersed|replaced|withdrawn|expired|newer policy/.test(joined)) return 'SUPERSEDED';
  if (/unofficial|rumou?r|friend|whatsapp|slack|hearsay|noise|blog|telegram/.test(joined)) {
    return 'UNOFFICIAL';
  }
  if (/different student|different drive|duplicate|no relevant/.test(joined)) return 'IRRELEVANT';
  return 'IGNORED';
}

export function AuditTrail({ documents, result, onWhatIfEdit }: AuditTrailProps) {
  const [filter, setFilter] = useState<AuditFilter>('all');

  const citedSet = new Set(result.evidence);
  const liveByDoc = new Map<string, string[]>();
  for (const rec of result.live) {
    const valText =
      rec.value === null || rec.value === undefined
        ? ''
        : Array.isArray(rec.value)
          ? rec.value.join(', ')
          : String(rec.value);
    const label = `${rec.field}${valText !== '' ? `=${valText}` : ''}`;
    const list = liveByDoc.get(rec.id) ?? [];
    list.push(label);
    liveByDoc.set(rec.id, list);
  }

  const ignoredByDoc = new Map<string, IgnoredEntry[]>();
  for (const item of result.ignored) {
    const list = ignoredByDoc.get(item.id) ?? [];
    list.push(item);
    ignoredByDoc.set(item.id, list);
  }

  const conflictsByDoc = new Map<string, ConflictEntry[]>();
  for (const conflict of result.conflicts) {
    for (const id of conflict.ids) {
      const list = conflictsByDoc.get(id) ?? [];
      list.push(conflict);
      conflictsByDoc.set(id, list);
    }
  }

  const audited: AuditedDoc[] = documents.map((doc) => {
    const isCited = citedSet.has(doc.id);
    const conflicts = conflictsByDoc.get(doc.id) ?? [];
    const ignored = ignoredByDoc.get(doc.id) ?? [];
    const liveSummary = liveByDoc.get(doc.id) ?? [];

    let status: DocStatus;
    if (conflicts.length > 0) {
      status = 'CONFLICT';
    } else if (isCited) {
      status = 'CITED';
    } else if (liveSummary.length > 0) {
      status = 'LIVE';
    } else {
      status = 'IGNORED';
    }

    const uniqueReasons = Array.from(new Set(ignored.map((i) => i.reason)));
    const finalReasons =
      uniqueReasons.length > 0
        ? uniqueReasons
        : status === 'IGNORED'
          ? ['No matching policy or student facts extracted']
          : [];

    const conflictDetails = conflicts.map(
      (c) =>
        `${c.subject} (${c.field}) vs ${c.ids.filter((id) => id !== doc.id).join(', ') || c.ids.join(', ')}`,
    );

    return {
      id: doc.id,
      text: doc.text,
      status,
      reasons: finalReasons,
      reasonCategory: status === 'IGNORED' ? categorizeIgnoredReason(finalReasons) : null,
      conflictDetails,
      liveSummary,
    };
  });

  const counts = {
    all: audited.length,
    cited: audited.filter((d) => d.status === 'CITED').length,
    live: audited.filter((d) => d.status === 'LIVE').length,
    ignored: audited.filter((d) => d.status === 'IGNORED').length,
    conflicts: audited.filter((d) => d.status === 'CONFLICT').length,
  };

  const visible = audited.filter((doc) => {
    if (filter === 'all') return true;
    if (filter === 'cited') return doc.status === 'CITED';
    if (filter === 'live') return doc.status === 'LIVE';
    if (filter === 'ignored') return doc.status === 'IGNORED';
    return doc.status === 'CONFLICT';
  });

  const filters: Array<{ key: AuditFilter; label: string; count: number }> = [
    { key: 'all', label: 'ALL', count: counts.all },
    { key: 'cited', label: 'CITED', count: counts.cited },
    { key: 'live', label: 'LIVE', count: counts.live },
    { key: 'ignored', label: 'IGNORED', count: counts.ignored },
    { key: 'conflicts', label: 'CONFLICT', count: counts.conflicts },
  ];

  const statusTagClass: Record<DocStatus, string> = {
    CITED: 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300',
    LIVE: 'border-sky-500/50 bg-sky-500/10 text-sky-300',
    IGNORED: 'border-slate-600/60 bg-slate-800/40 text-slate-400',
    CONFLICT: 'border-amber-500/60 bg-amber-500/10 text-amber-300',
  };

  const rowEdgeClass: Record<DocStatus, string> = {
    CITED: 'border-l-2 border-l-emerald-500',
    LIVE: 'border-l-2 border-l-sky-500',
    IGNORED: 'border-l-2 border-l-slate-700 opacity-60 hover:opacity-100',
    CONFLICT: 'border-l-2 border-l-amber-500',
  };

  return (
    <div className="space-y-3">
      {/* Square filter toggle buttons with counts */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Filter audit trail records"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filters.map((item) => {
            const active = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(item.key)}
                className={`rounded-sm border px-2.5 py-1 font-mono text-[10px] font-semibold tracking-[0.1em] tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  active
                    ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700/70 bg-[#070b11] text-slate-400 hover:border-slate-500 hover:text-slate-100'
                }`}
              >
                {item.label} [{item.count}]
              </button>
            );
          })}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-sm border border-dashed border-slate-700/70 bg-[#070b11] px-4 py-8 text-center font-mono text-[11px] tracking-[0.1em] text-slate-400 uppercase">
          NO RECORDS MATCH [{filter.toUpperCase()}]
        </div>
      ) : (
        <div className="overflow-x-auto rounded-sm border border-slate-700/60 bg-[#070b11]">
          <table className="w-full min-w-[620px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-700/60 bg-[#05080e] font-mono text-[10px] tracking-[0.12em] text-slate-400 uppercase">
                <th className="w-16 px-3 py-2 font-semibold">ID</th>
                <th className="w-24 px-3 py-2 font-semibold">STATUS</th>
                <th className="w-44 px-3 py-2 font-semibold">REASON</th>
                <th className="px-3 py-2 font-semibold">TEXT</th>
                <th className="w-16 px-2 py-2 text-right font-semibold">ACT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-xs">
              {visible.map((doc) => (
                <tr
                  key={doc.id}
                  className={`even:bg-white/[0.018] hover:bg-slate-800/35 transition-colors ${rowEdgeClass[doc.status]}`}
                >
                  <td className="px-3 py-2.5 align-top font-mono text-[11px] font-semibold text-slate-100 tabular-nums">
                    {doc.id}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <span
                      className={`inline-block rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.08em] ${statusTagClass[doc.status]}`}
                    >
                      {doc.status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 align-top font-mono text-[10px] leading-relaxed text-slate-400">
                    {doc.conflictDetails.length > 0 ? (
                      <span className="text-amber-300">{doc.conflictDetails.join('; ')}</span>
                    ) : doc.status === 'CITED' ? (
                      <span className="text-emerald-300/90">
                        {doc.liveSummary.length > 0 ? doc.liveSummary.join(', ') : 'PROOF_RECORD'}
                      </span>
                    ) : doc.status === 'LIVE' ? (
                      <span className="text-sky-300/85">
                        {doc.liveSummary.join(', ') || 'ACTIVE_FACT'}
                      </span>
                    ) : (
                      <div className="space-y-1">
                        {doc.reasonCategory && (
                          <span className="inline-block rounded-sm border border-slate-600/60 bg-slate-900 px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.1em] text-slate-300">
                            {doc.reasonCategory}
                          </span>
                        )}
                        {doc.reasons.length > 0 && (
                          <p className="font-sans text-[11px] text-slate-500">
                            {doc.reasons.join('; ')}
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top text-[13px] leading-snug text-slate-200 break-words">
                    {doc.text}
                  </td>
                  <td className="px-2 py-2 align-top text-right">
                    <button
                      type="button"
                      onClick={() => onWhatIfEdit(doc.id)}
                      aria-label={`Edit ${doc.id}`}
                      title={`Edit ${doc.id}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-slate-700/70 bg-[#0a0f16] text-slate-300 transition-colors hover:border-emerald-500/60 hover:text-emerald-300 focus-visible:outline-2 focus-visible:outline-emerald-400"
                    >
                      <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
