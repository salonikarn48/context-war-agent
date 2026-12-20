import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  BUILT_IN_EXAMPLES,
  buildExplanationSentence,
  type CaseExample,
  type Decision,
  type DocInput,
  type ExplainResponse,
} from '../examples.ts';
import type { AppRoute } from '../useHashRoute.ts';
import { AuditTrail } from './AuditTrail.tsx';
import { PanelHeader } from './ConsoleChrome.tsx';
import { JsonBlocks } from './JsonBlocks.tsx';

export type InputMode = 'form' | 'json';
export type ResultTab = 'evidence' | 'audit' | 'json';

export interface EditableDoc extends DocInput {
  uid: string;
}

export type ExplainApiResponse = ExplainResponse & {
  extraction_source?: string;
  llm_latency_ms?: number;
};

export interface HistoryEntry {
  id: string;
  timestamp: string;
  caseId: string;
  question: string;
  documents: DocInput[];
  result: ExplainApiResponse;
}

export interface WhatIfSnapshot {
  caseId: string;
  decision: Decision;
  evidence: string[];
  documents: DocInput[];
}

export interface ExampleRunRow {
  key: string;
  name: string;
  expectedDecision: Decision;
  expectedEvidence: string[];
  actualDecision: Decision;
  actualEvidence: string[];
  passed: boolean;
}

interface WorkbenchPageProps {
  onNavigate: (route: AppRoute) => void;
  selectedExample: string;
  onSelectExample: (key: string) => void;
  inputMode: InputMode;
  onSwitchMode: (mode: InputMode) => void;
  caseId: string;
  onCaseIdChange: (value: string) => void;
  question: string;
  onQuestionChange: (value: string) => void;
  documents: EditableDoc[];
  onUpdateDocument: (index: number, patch: Partial<DocInput>) => void;
  onAddDocument: () => void;
  onClearAllDocuments: () => void;
  onRemoveDocument: (index: number) => void;
  onMoveDocument: (index: number, direction: -1 | 1) => void;
  highlightedDocUid: string | null;
  jsonText: string;
  onJsonTextChange: (value: string) => void;
  jsonError: string | null;
  isEvaluating: boolean;
  evalError: string | null;
  onRunAgent: () => void;
  result: ExplainApiResponse | null;
  evaluatedDocs: DocInput[];
  evaluatedCaseId: string;
  resultVersion: number;
  previousRun: WhatIfSnapshot | null;
  whatIfTargetId: string | null;
  onWhatIfEdit: (docId: string) => void;
  docTextareaRefs: RefObject<Map<string, HTMLTextAreaElement>>;
  history: HistoryEntry[];
  onReloadHistory: (entry: HistoryEntry) => void;
  runningAll: boolean;
  onRunAllExamples: () => void;
  allResults: ExampleRunRow[] | null;
  onDismissAllResults: () => void;
  onCopied?: (label: string) => void;
  onCopyError?: () => void;
}

function getDecisionMeta(decision: Decision) {
  if (decision === 'eligible') {
    return {
      label: 'ELIGIBLE',
      icon: CheckCircle2,
      dotColor: 'emerald' as const,
      blockClass: 'border-emerald-500/45 border-l-4 border-l-emerald-400 bg-emerald-500/[0.06]',
      textClass: 'text-emerald-300',
      cellActive: 'border-emerald-400 bg-emerald-400',
      rowEdge: 'border-l-2 border-l-emerald-400',
      badge: 'border-emerald-500/60 bg-emerald-500/12 text-emerald-300',
      chip: 'border-emerald-500/50 bg-emerald-500/12 text-emerald-200',
    };
  }
  if (decision === 'ineligible') {
    return {
      label: 'INELIGIBLE',
      icon: XCircle,
      dotColor: 'rose' as const,
      blockClass: 'border-rose-500/45 border-l-4 border-l-rose-400 bg-rose-500/[0.06]',
      textClass: 'text-rose-300',
      cellActive: 'border-rose-400 bg-rose-400',
      rowEdge: 'border-l-2 border-l-rose-400',
      badge: 'border-rose-500/60 bg-rose-500/12 text-rose-300',
      chip: 'border-rose-500/50 bg-rose-500/12 text-rose-200',
    };
  }
  return {
    label: 'INSUFFICIENT_INFO',
    icon: AlertTriangle,
    dotColor: 'amber' as const,
    blockClass: 'border-amber-500/45 border-l-4 border-l-amber-400 bg-amber-500/[0.06]',
    textClass: 'text-amber-300',
    cellActive: 'border-amber-400 bg-amber-400',
    rowEdge: 'border-l-2 border-l-amber-400',
    badge: 'border-amber-500/60 bg-amber-500/12 text-amber-300',
    chip: 'border-amber-500/50 bg-amber-500/12 text-amber-200',
  };
}

function getRoleTag(kind: string | undefined): { label: string; className: string } {
  if (kind === 'policy') {
    return {
      label: 'POLICY',
      className: 'border-sky-500/50 bg-sky-500/10 text-sky-300',
    };
  }
  if (kind === 'student_fact') {
    return {
      label: 'STUDENT_FACT',
      className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    };
  }
  if (kind === 'correction') {
    return {
      label: 'CORRECTION',
      className: 'border-amber-500/50 bg-amber-500/10 text-amber-300',
    };
  }
  return {
    label: 'RECORD',
    className: 'border-slate-600/60 bg-slate-800/50 text-slate-400',
  };
}

export function WorkbenchPage(props: WorkbenchPageProps) {
  const {
    selectedExample,
    onSelectExample,
    inputMode,
    onSwitchMode,
    caseId,
    onCaseIdChange,
    question,
    onQuestionChange,
    documents,
    onUpdateDocument,
    onAddDocument,
    onClearAllDocuments,
    onRemoveDocument,
    onMoveDocument,
    highlightedDocUid,
    jsonText,
    onJsonTextChange,
    jsonError,
    isEvaluating,
    evalError,
    onRunAgent,
    result,
    evaluatedDocs,
    evaluatedCaseId,
    resultVersion,
    previousRun,
    whatIfTargetId,
    onWhatIfEdit,
    docTextareaRefs,
    history,
    onReloadHistory,
    runningAll,
    onRunAllExamples,
    allResults,
    onDismissAllResults,
    onCopied,
    onCopyError,
  } = props;

  const [resultTab, setResultTab] = useState<ResultTab>('evidence');
  const [expandedUids, setExpandedUids] = useState<Set<string>>(() => new Set());
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const uidTextareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  // Auto-expand newly added or What-if targeted record rows
  useEffect(() => {
    if (!highlightedDocUid) return;
    setExpandedUids((prev) => {
      const next = new Set(prev);
      next.add(highlightedDocUid);
      return next;
    });
    const frame = window.requestAnimationFrame(() => {
      const rowEl = rowRefs.current.get(highlightedDocUid);
      const taEl = uidTextareaRefs.current.get(highlightedDocUid);
      if (rowEl) rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (taEl) taEl.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [highlightedDocUid]);

  useEffect(() => {
    if (!whatIfTargetId) return;
    const targetDoc = documents.find((d) => d.id === whatIfTargetId);
    if (!targetDoc) return;
    setExpandedUids((prev) => {
      if (prev.has(targetDoc.uid)) return prev;
      const next = new Set(prev);
      next.add(targetDoc.uid);
      return next;
    });
  }, [documents, whatIfTargetId]);

  function toggleExpand(uid: string) {
    setExpandedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }

  const docTextById = new Map(evaluatedDocs.map((d) => [d.id, d.text]));
  const roleByDocId = new Map<string, string>();
  if (result) {
    for (const rec of result.live) {
      if (!roleByDocId.has(rec.id) && rec.kind) {
        roleByDocId.set(rec.id, rec.kind);
      } else if (rec.kind === 'correction') {
        roleByDocId.set(rec.id, 'correction');
      }
    }
  }

  const decisionMeta = result ? getDecisionMeta(result.decision) : null;
  const DecisionIcon = decisionMeta?.icon ?? AlertTriangle;
  const activeExampleObj: CaseExample | undefined = BUILT_IN_EXAMPLES.find(
    (e) => e.case_id === evaluatedCaseId,
  );

  const expectedMatches =
    result && activeExampleObj
      ? result.decision === activeExampleObj.expected.decision &&
        result.evidence.length === activeExampleObj.expected.evidence.length &&
        result.evidence.every((id, idx) => id === activeExampleObj.expected.evidence[idx])
      : false;

  const showWhatIfDiff =
    result !== null &&
    previousRun !== null &&
    previousRun.caseId === evaluatedCaseId &&
    (previousRun.decision !== result.decision ||
      previousRun.evidence.join(',') !== result.evidence.join(','));

  const changedDocIds = showWhatIfDiff
    ? evaluatedDocs
        .filter((doc) => {
          const old = previousRun?.documents.find((p) => p.id === doc.id);
          return !old || old.text !== doc.text;
        })
        .map((d) => d.id)
    : [];

  return (
    <div className="flex flex-col text-slate-100">
      {/* Thin Command Toolbar Row */}
      <div className="border-b border-slate-700/60 bg-[#070b11]/90 px-3 py-2 sm:px-4">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="console-label hidden text-slate-500 sm:inline">SCENARIO:</span>
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <label htmlFor="workbench-example-select" className="sr-only">
                Example case
              </label>
              <select
                id="workbench-example-select"
                value={selectedExample}
                onChange={(e) => onSelectExample(e.target.value)}
                className="h-8 w-full appearance-none rounded-sm border border-slate-700/80 bg-[#0a0f16] pl-2.5 pr-7 font-mono text-xs text-slate-100 transition-colors hover:border-slate-500 focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                {selectedExample === 'custom' && (
                  <option value="custom" className="bg-[#0a0f16] text-slate-100">
                    custom-case
                  </option>
                )}
                {BUILT_IN_EXAMPLES.map((ex) => (
                  <option
                    key={ex.key}
                    value={ex.key}
                    className="bg-[#0a0f16] text-slate-100"
                  >
                    {ex.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onRunAllExamples}
              disabled={runningAll}
              className="btn-console-secondary inline-flex h-8 items-center gap-1.5 whitespace-nowrap px-3 font-mono text-[11px] font-semibold tracking-[0.06em] uppercase disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              {runningAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" aria-hidden="true" />
              ) : (
                <Layers className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {runningAll ? 'Running suite…' : 'Run all examples'}
              </span>
              <span className="sm:hidden">{runningAll ? 'Running…' : 'Run all'}</span>
            </button>

            <button
              type="button"
              onClick={onRunAgent}
              disabled={isEvaluating}
              className="btn-console-primary inline-flex h-8 items-center gap-2 whitespace-nowrap px-3.5 font-mono text-[11px] font-bold tracking-[0.08em] uppercase disabled:opacity-65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              {isEvaluating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  EVALUATING…
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                  Run agent
                  <kbd className="hidden rounded-sm border border-slate-950/30 bg-slate-950/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-normal text-slate-950 md:inline">
                    Ctrl+Enter
                  </kbd>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main 3-Zone Console Grid */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 p-3 sm:p-4">
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          {/* LEFT ZONE: INPUT PACKET [01] + RUN HISTORY [05] */}
          <div className="space-y-4 lg:col-span-5">
            <section
              aria-label="Input packet panel"
              className="console-panel console-corners"
            >
              <PanelHeader
                title="INPUT PACKET"
                index="01"
                dotColor="emerald"
                rightSlot={
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {documents.length} REC
                  </span>
                }
              />

              {/* Form / Paste JSON terminal tabs */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-700/60 bg-[#070b11]/60 px-3">
                <div role="tablist" aria-label="Input mode" className="flex items-center gap-1">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === 'form'}
                    onClick={() => onSwitchMode('form')}
                    className={`border-b-2 px-2.5 py-2 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                      inputMode === 'form'
                        ? 'border-emerald-400 text-emerald-300'
                        : 'border-transparent text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    FORM
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === 'json'}
                    onClick={() => onSwitchMode('json')}
                    className={`border-b-2 px-2.5 py-2 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                      inputMode === 'json'
                        ? 'border-emerald-400 text-emerald-300'
                        : 'border-transparent text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    PASTE JSON
                  </button>
                </div>

                {inputMode === 'form' && (
                  <div className="flex items-center gap-1.5 py-1">
                    <button
                      type="button"
                      onClick={onClearAllDocuments}
                      disabled={documents.length === 0}
                      className="inline-flex h-6 items-center gap-1 rounded-sm border border-slate-700/80 bg-[#05070b] px-2 font-mono text-[10px] font-semibold tracking-[0.08em] text-slate-400 uppercase transition-colors hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-emerald-400"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      CLEAR
                    </button>
                    <button
                      type="button"
                      onClick={onAddDocument}
                      className="inline-flex h-6 items-center gap-1 rounded-sm border border-emerald-500/50 bg-emerald-500/10 px-2 font-mono text-[10px] font-semibold tracking-[0.08em] text-emerald-300 uppercase transition-colors hover:bg-emerald-500/20 focus-visible:outline-2 focus-visible:outline-emerald-400"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      ADD
                    </button>
                  </div>
                )}
              </div>

              <div className="bg-console-grid p-3">
                {inputMode === 'form' ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="sm:col-span-1">
                        <label htmlFor="case-id-input" className="console-label mb-1 block">
                          CASE ID
                        </label>
                        <input
                          id="case-id-input"
                          type="text"
                          value={caseId}
                          onChange={(e) => onCaseIdChange(e.target.value)}
                          placeholder="demo-nexa-asha"
                          className="h-8 w-full rounded-sm border border-slate-700/80 bg-[#05070b] px-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-emerald-400"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="question-input" className="console-label mb-1 block">
                          QUESTION
                        </label>
                        <input
                          id="question-input"
                          type="text"
                          value={question}
                          onChange={(e) => onQuestionChange(e.target.value)}
                          placeholder="Is Asha eligible for Nexa?"
                          className="h-8 w-full rounded-sm border border-slate-700/80 bg-[#05070b] px-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-emerald-400"
                        />
                      </div>
                    </div>

                    {/* Compact Records List (click row preview to expand textarea) */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="console-label">
                          RECORDS [{documents.length}]
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          Click row to edit
                        </span>
                      </div>

                      {documents.length === 0 ? (
                        <div className="rounded-sm border border-dashed border-slate-700/70 bg-[#05070b]/80 px-4 py-8 text-center font-mono text-[11px] tracking-[0.08em] text-slate-500 uppercase">
                          EMPTY PACKET — ADD RECORD OR SELECT SCENARIO
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-800/90 rounded-sm border border-slate-700/60 bg-[#070b11]">
                          {documents.map((doc, idx) => {
                            const isExpanded = expandedUids.has(doc.uid);
                            const isTarget = whatIfTargetId === doc.id;
                            const isHighlighted = highlightedDocUid === doc.uid;
                            return (
                              <div
                                key={doc.uid}
                                ref={(el) => {
                                  if (el) rowRefs.current.set(doc.uid, el);
                                  else rowRefs.current.delete(doc.uid);
                                }}
                                className={`transition-colors ${
                                  isHighlighted
                                    ? 'bg-emerald-500/[0.12] border-l-2 border-l-emerald-400'
                                    : isTarget
                                      ? 'bg-emerald-500/[0.06] border-l-2 border-l-emerald-500/70'
                                      : 'even:bg-white/[0.014]'
                                }`}
                              >
                                <div className="flex items-center gap-2 px-2 py-1.5">
                                  <span className="w-5 shrink-0 text-right font-mono text-[10px] text-slate-600 tabular-nums">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>

                                  <input
                                    type="text"
                                    value={doc.id}
                                    aria-label={`Record ${idx + 1} ID`}
                                    onChange={(e) => onUpdateDocument(idx, { id: e.target.value })}
                                    className="w-12 shrink-0 rounded-sm border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-emerald-300 focus-visible:outline-2 focus-visible:outline-emerald-400"
                                  />

                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(doc.uid)}
                                    aria-expanded={isExpanded}
                                    className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1 py-0.5 text-left transition-colors hover:bg-slate-800/60 focus-visible:outline-2 focus-visible:outline-emerald-400"
                                  >
                                    <ChevronRight
                                      className={`h-3 w-3 shrink-0 text-slate-500 transition-transform duration-150 ${
                                        isExpanded ? 'rotate-90 text-emerald-400' : ''
                                      }`}
                                      aria-hidden="true"
                                    />
                                    <span className="truncate text-xs text-slate-300">
                                      {doc.text || (
                                        <span className="font-mono text-[10px] text-slate-600">
                                          (empty record)
                                        </span>
                                      )}
                                    </span>
                                  </button>

                                  <div className="flex shrink-0 items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onMoveDocument(idx, -1)}
                                      disabled={idx === 0}
                                      aria-label={`Move ${doc.id} up`}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-slate-800 bg-[#0a0f16] text-slate-400 transition-colors hover:border-slate-600 hover:text-white disabled:opacity-25 focus-visible:outline-2 focus-visible:outline-emerald-400"
                                    >
                                      <ArrowUp className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onMoveDocument(idx, 1)}
                                      disabled={idx === documents.length - 1}
                                      aria-label={`Move ${doc.id} down`}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-slate-800 bg-[#0a0f16] text-slate-400 transition-colors hover:border-slate-600 hover:text-white disabled:opacity-25 focus-visible:outline-2 focus-visible:outline-emerald-400"
                                    >
                                      <ArrowDown className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onRemoveDocument(idx)}
                                      aria-label={`Remove ${doc.id}`}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-slate-800 bg-[#0a0f16] text-rose-400 transition-colors hover:border-rose-500/60 hover:bg-rose-500/15 hover:text-rose-200 focus-visible:outline-2 focus-visible:outline-emerald-400"
                                    >
                                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>

                                {isExpanded && (
                                  <div className="border-t border-slate-800/80 bg-[#05070b] p-2 pl-9">
                                    <textarea
                                      ref={(el) => {
                                        if (el) {
                                          docTextareaRefs.current.set(doc.id, el);
                                          uidTextareaRefs.current.set(doc.uid, el);
                                        } else {
                                          docTextareaRefs.current.delete(doc.id);
                                          uidTextareaRefs.current.delete(doc.uid);
                                        }
                                      }}
                                      rows={3}
                                      value={doc.text}
                                      aria-label={`Record ${doc.id} text`}
                                      onChange={(e) =>
                                        onUpdateDocument(idx, { text: e.target.value })
                                      }
                                      placeholder="Enter policy circular, student record, correction, or message…"
                                      className="w-full resize-y rounded-sm border border-slate-700/80 bg-[#0a0f16] px-2.5 py-2 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-emerald-400"
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label htmlFor="paste-json-textarea" className="console-label block">
                      REQUEST BODY JSON
                    </label>
                    <textarea
                      id="paste-json-textarea"
                      rows={18}
                      value={jsonText}
                      onChange={(e) => onJsonTextChange(e.target.value)}
                      spellCheck={false}
                      className="w-full resize-y rounded-sm border border-slate-700/80 bg-[#05070b] p-3 font-mono text-xs leading-relaxed text-emerald-200 focus-visible:outline-2 focus-visible:outline-emerald-400"
                    />
                    {jsonError && (
                      <p
                        role="alert"
                        className="rounded-sm border border-rose-500/50 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-300"
                      >
                        [ERR] {jsonError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* RUN HISTORY [05] compact mono terminal log */}
            <section aria-label="Recent run history" className="console-panel">
              <PanelHeader
                title="RUN HISTORY"
                index="05"
                dotColor={history.length > 0 ? 'sky' : 'slate'}
                rightSlot={
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {history.length}/10
                  </span>
                }
              />

              <div className="bg-[#070b11] p-2">
                {history.length === 0 ? (
                  <p className="px-2 py-4 font-mono text-[11px] text-slate-500">
                    &gt; awaiting executions<span className="animate-cursor-blink ml-0.5">_</span>
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-800/80 font-mono text-[11px]">
                    {history.map((entry) => {
                      const tagStyle =
                        entry.result.decision === 'eligible'
                          ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                          : entry.result.decision === 'ineligible'
                            ? 'border-rose-500/50 bg-rose-500/10 text-rose-300'
                            : 'border-amber-500/50 bg-amber-500/10 text-amber-300';
                      return (
                        <li key={entry.id}>
                          <button
                            type="button"
                            onClick={() => onReloadHistory(entry)}
                            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-slate-800/55 focus-visible:outline-2 focus-visible:outline-emerald-400"
                          >
                            <span className="shrink-0 text-[10px] text-slate-500 tabular-nums">
                              {entry.timestamp}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-sans text-xs text-slate-200">
                              {entry.question || entry.caseId}
                            </span>
                            <span
                              className={`shrink-0 rounded-sm border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] ${tagStyle}`}
                            >
                              {entry.result.decision}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>

          {/* RIGHT ZONE: SUITE RESULTS + VERDICT [02] + TERMINAL TABS */}
          <div className="space-y-4 lg:col-span-7">
            {allResults && (
              <section aria-label="All built-in examples results" className="console-panel">
                <PanelHeader
                  title="SUITE VERIFICATION"
                  index="QA"
                  dotColor={
                    allResults.every((r) => r.passed) ? 'emerald' : 'rose'
                  }
                  rightSlot={
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-slate-300 tabular-nums">
                        {allResults.filter((r) => r.passed).length}/{allResults.length} PASS
                      </span>
                      <button
                        type="button"
                        onClick={onDismissAllResults}
                        className="rounded-sm border border-slate-700 bg-[#0a0f16] px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-slate-300 uppercase hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400"
                      >
                        DISMISS
                      </button>
                    </div>
                  }
                />

                <div className="overflow-x-auto bg-[#070b11]">
                  <table className="w-full min-w-[580px] border-collapse text-left font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-700/60 bg-[#05080e] text-[10px] tracking-[0.12em] text-slate-400 uppercase">
                        <th className="px-3 py-2 font-semibold">EXAMPLE</th>
                        <th className="px-3 py-2 font-semibold">EXPECTED</th>
                        <th className="px-3 py-2 font-semibold">ACTUAL</th>
                        <th className="px-3 py-2 text-right font-semibold">STATUS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {allResults.map((row) => (
                        <tr
                          key={row.key}
                          onClick={() => onSelectExample(row.key)}
                          className="cursor-pointer even:bg-white/[0.015] hover:bg-slate-800/40"
                        >
                          <td className="px-3 py-2 font-sans text-xs font-medium text-slate-100">
                            {row.name}
                          </td>
                          <td className="px-3 py-2 text-slate-400 tabular-nums">
                            {row.expectedDecision} [{row.expectedEvidence.join(',')}]
                          </td>
                          <td className="px-3 py-2 text-slate-200 tabular-nums">
                            {row.actualDecision} [{row.actualEvidence.join(',')}]
                          </td>
                          <td className="px-3 py-2 text-right">
                            <span
                              className={`inline-block rounded-sm border px-1.5 py-0.5 text-[10px] font-bold ${
                                row.passed
                                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                                  : 'border-rose-500/60 bg-rose-500/10 text-rose-300'
                              }`}
                            >
                              {row.passed ? 'PASS' : 'FAIL'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* VERDICT PANEL [02] */}
            <section
              aria-label="Verdict panel"
              className="console-panel console-corners"
            >
              <PanelHeader
                title="VERDICT"
                index="02"
                dotColor={decisionMeta?.dotColor ?? (isEvaluating ? 'amber' : 'slate')}
                rightSlot={
                  result ? (
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {result.extraction_source
                        ? `SRC: ${result.extraction_source.toUpperCase()}`
                        : 'SRC: --'}
                    </span>
                  ) : null
                }
              />

              <div className="bg-console-grid p-4">
                {evalError && !isEvaluating && (
                  <div
                    role="alert"
                    className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-rose-500/50 border-l-4 border-l-rose-400 bg-rose-500/[0.08] p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                      <div>
                        <p className="font-mono text-xs font-bold tracking-[0.08em] text-rose-300 uppercase">
                          REQUEST FAILED
                        </p>
                        <p className="mt-0.5 text-xs text-rose-100/90">{evalError}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onRunAgent}
                      className="btn-console-secondary inline-flex h-7 items-center gap-1.5 px-2.5 font-mono text-[10px] font-semibold tracking-[0.08em] uppercase focus-visible:outline-2 focus-visible:outline-rose-400"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      RETRY
                    </button>
                  </div>
                )}

                {isEvaluating && !result ? (
                  <div aria-busy="true" aria-label="Running agent" className="space-y-3">
                    <div className="console-skeleton h-28 rounded-sm" />
                    <div className="grid grid-cols-2 gap-2">
                      <div className="console-skeleton h-10 rounded-sm" />
                      <div className="console-skeleton h-10 rounded-sm" />
                      <div className="console-skeleton h-10 rounded-sm" />
                      <div className="console-skeleton h-10 rounded-sm" />
                    </div>
                  </div>
                ) : !result && !isEvaluating ? (
                  <div className="rounded-sm border border-dashed border-slate-700/80 bg-[#05070b]/80 px-5 py-14 text-center">
                    <p className="font-mono text-xs font-semibold tracking-[0.16em] text-slate-300 uppercase">
                      AWAITING INPUT PACKET
                      <span className="animate-cursor-blink ml-1 text-emerald-400">█</span>
                    </p>
                    <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
                      Select a built-in scenario or edit the packet on the left, then execute the
                      audit agent to populate the verdict and evidence ledger.
                    </p>
                    <button
                      type="button"
                      onClick={onRunAgent}
                      className="btn-console-primary mt-5 inline-flex h-9 items-center gap-2 px-4 font-mono text-[11px] font-bold tracking-[0.1em] uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      Run agent
                    </button>
                  </div>
                ) : result && decisionMeta ? (
                  <div
                    key={resultVersion}
                    className={`animate-console-settle space-y-4 ${
                      isEvaluating ? 'opacity-65' : 'opacity-100'
                    }`}
                  >
                    {/* Big Verdict Block with thick left border */}
                    <div className={`rounded-sm border p-4 ${decisionMeta.blockClass}`}>
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                          <DecisionIcon
                            className={`h-9 w-9 shrink-0 ${decisionMeta.textClass}`}
                            aria-hidden="true"
                          />
                          <div>
                            <p className="console-label">FINAL DETERMINATION</p>
                            <h2
                              className={`mt-1 break-all font-mono text-2xl font-bold tracking-[0.04em] sm:text-4xl ${decisionMeta.textClass}`}
                            >
                              {decisionMeta.label}
                            </h2>
                          </div>
                        </div>

                        {/* Segmented 5 square cells meter */}
                        <div className="min-w-[148px]">
                          <div className="flex items-center justify-between gap-2 font-mono text-[10px] tracking-[0.1em] text-slate-300 uppercase tabular-nums">
                            <span>EVIDENCE USED</span>
                            <span className="font-bold text-white">
                              {result.evidence.length}/5
                            </span>
                          </div>
                          <div
                            className="mt-1.5 grid grid-cols-5 gap-1.5"
                            role="meter"
                            aria-label="Evidence citations used"
                            aria-valuemin={0}
                            aria-valuemax={5}
                            aria-valuenow={Math.min(5, result.evidence.length)}
                          >
                            {[1, 2, 3, 4, 5].map((cell) => (
                              <span
                                key={cell}
                                className={`h-3.5 rounded-[1px] border ${
                                  cell <= result.evidence.length
                                    ? decisionMeta.cellActive
                                    : 'border-slate-700 bg-[#05070b]'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Bordered 2-column Key-Value Telemetry Table */}
                    <div className="grid grid-cols-1 divide-y divide-slate-700/60 overflow-hidden rounded-sm border border-slate-700/60 bg-[#070b11] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                      <dl className="divide-y divide-slate-800/90 text-xs">
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                          <dt className="console-label">DECISION</dt>
                          <dd className={`font-mono font-semibold ${decisionMeta.textClass}`}>
                            {result.decision}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                          <dt className="console-label">CITED IDS</dt>
                          <dd className="flex flex-wrap justify-end gap-1 font-mono tabular-nums">
                            {result.evidence.length > 0 ? (
                              result.evidence.map((id) => (
                                <span
                                  key={id}
                                  className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold ${decisionMeta.chip}`}
                                >
                                  {id}
                                </span>
                              ))
                            ) : (
                              <span className="text-slate-500">NONE</span>
                            )}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                          <dt className="console-label">LIVE RECORDS</dt>
                          <dd className="font-mono font-semibold text-sky-300 tabular-nums">
                            {result.live.length}
                          </dd>
                        </div>
                      </dl>

                      <dl className="divide-y divide-slate-800/90 text-xs">
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                          <dt className="console-label">IGNORED</dt>
                          <dd className="font-mono font-semibold text-slate-300 tabular-nums">
                            {result.ignored.length}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                          <dt className="console-label">CONFLICTS</dt>
                          <dd
                            className={`font-mono font-semibold tabular-nums ${
                              result.conflicts.length > 0 ? 'text-amber-300' : 'text-slate-400'
                            }`}
                          >
                            {result.conflicts.length}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                          <dt className="console-label">LATENCY</dt>
                          <dd className="font-mono font-semibold text-slate-200 tabular-nums">
                            {typeof result.llm_latency_ms === 'number'
                              ? `${result.llm_latency_ms}ms`
                              : '--'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {/* Reasoning quote block */}
                    <blockquote className="rounded-sm border border-slate-700/60 border-l-2 border-l-slate-400 bg-[#05070b] px-3.5 py-2.5 text-sm leading-relaxed text-slate-200">
                      <span className="console-label mb-1 block">REASONING</span>
                      {buildExplanationSentence(result)}
                    </blockquote>

                    {/* Expected vs Actual verification strip */}
                    {activeExampleObj && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-slate-700/60 bg-[#070b11] px-3 py-2 font-mono text-[11px] tabular-nums">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                          <span>
                            EXPECTED:{' '}
                            <span className="text-slate-200">
                              {activeExampleObj.expected.decision} [
                              {activeExampleObj.expected.evidence.join(',')}]
                            </span>
                          </span>
                          <span>
                            ACTUAL:{' '}
                            <span className="text-white">
                              {result.decision} [{result.evidence.join(',')}]
                            </span>
                          </span>
                        </div>
                        <span
                          className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-bold ${
                            expectedMatches
                              ? 'border-emerald-500/60 bg-emerald-500/12 text-emerald-300'
                              : 'border-amber-500/60 bg-amber-500/12 text-amber-300'
                          }`}
                        >
                          {expectedMatches ? 'MATCH' : 'DIFF'}
                        </span>
                      </div>
                    )}

                    {/* What-if diff banner */}
                    {showWhatIfDiff && previousRun && (
                      <div
                        role="region"
                        aria-label="What-if comparison"
                        className="rounded-sm border border-emerald-500/45 border-l-4 border-l-emerald-400 bg-emerald-500/[0.06] px-3.5 py-2.5"
                      >
                        <p className="console-label text-emerald-300">
                          WHAT-IF DIFF
                          {changedDocIds.length > 0 ? ` // EDITED ${changedDocIds.join(', ')}` : ''}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-100">
                          <span className="rounded-sm border border-slate-700 bg-[#05070b] px-2 py-0.5 text-slate-300">
                            {previousRun.decision} [{previousRun.evidence.join(',')}]
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          <span className="rounded-sm border border-emerald-500/55 bg-[#05070b] px-2 py-0.5 font-semibold text-emerald-300">
                            {result.decision} [{result.evidence.join(',')}]
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </section>

            {/* INSPECTOR TERMINAL TABS BELOW VERDICT */}
            {result && decisionMeta && (
              <section aria-label="Inspection ledger panel" className="console-panel">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/60 bg-[#070b11] px-2">
                  <div
                    role="tablist"
                    aria-label="Result details"
                    className="flex items-center overflow-x-auto"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={resultTab === 'evidence'}
                      onClick={() => setResultTab('evidence')}
                      className={`whitespace-nowrap shrink-0 border-b-2 px-3 py-2.5 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                        resultTab === 'evidence'
                          ? 'border-emerald-400 bg-[#0a0f16] text-emerald-300'
                          : 'border-transparent text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      [03] EVIDENCE LEDGER ({result.evidence.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={resultTab === 'audit'}
                      onClick={() => setResultTab('audit')}
                      className={`whitespace-nowrap shrink-0 border-b-2 px-3 py-2.5 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                        resultTab === 'audit'
                          ? 'border-emerald-400 bg-[#0a0f16] text-emerald-300'
                          : 'border-transparent text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      [04] AUDIT TRAIL ({evaluatedDocs.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={resultTab === 'json'}
                      onClick={() => setResultTab('json')}
                      className={`whitespace-nowrap shrink-0 border-b-2 px-3 py-2.5 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                        resultTab === 'json'
                          ? 'border-emerald-400 bg-[#0a0f16] text-emerald-300'
                          : 'border-transparent text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      RAW JSON
                    </button>
                  </div>
                </div>

                <div role="tabpanel" className="p-3">
                  {resultTab === 'evidence' && (
                    <section aria-label="Evidence ledger table">
                      {result.evidence.length === 0 ? (
                        <div className="rounded-sm border border-dashed border-slate-700/70 bg-[#070b11] px-4 py-8 text-center font-mono text-[11px] tracking-[0.1em] text-slate-400 uppercase">
                          NO VALID RECORDS CITED
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-sm border border-slate-700/60 bg-[#070b11]">
                          <table className="w-full min-w-[580px] border-collapse text-left">
                            <thead>
                              <tr className="border-b border-slate-700/60 bg-[#05080e] font-mono text-[10px] tracking-[0.12em] text-slate-400 uppercase">
                                <th className="w-10 px-3 py-2 font-semibold">#</th>
                                <th className="w-16 px-3 py-2 font-semibold">ID</th>
                                <th className="w-32 px-3 py-2 font-semibold">ROLE</th>
                                <th className="w-20 px-3 py-2 font-semibold">STATUS</th>
                                <th className="px-3 py-2 font-semibold">RECORD TEXT</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80">
                              {result.evidence.map((id, idx) => {
                                const role = getRoleTag(roleByDocId.get(id));
                                return (
                                  <tr
                                    key={id}
                                    className={`even:bg-white/[0.015] hover:bg-slate-800/35 ${decisionMeta.rowEdge}`}
                                  >
                                    <td className="px-3 py-2.5 align-top font-mono text-[11px] text-slate-500 tabular-nums">
                                      {String(idx + 1).padStart(2, '0')}
                                    </td>
                                    <td className="px-3 py-2.5 align-top font-mono text-[11px] font-bold text-white tabular-nums">
                                      {id}
                                    </td>
                                    <td className="px-3 py-2.5 align-top">
                                      <span
                                        className={`inline-block rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.06em] ${role.className}`}
                                      >
                                        {role.label}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 align-top">
                                      <span
                                        className={`inline-block rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.08em] ${decisionMeta.badge}`}
                                      >
                                        CITED
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 align-top text-sm leading-snug text-slate-200 break-words">
                                      {docTextById.get(id) ?? 'Record text unavailable.'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  )}

                  {resultTab === 'audit' && (
                    <AuditTrail
                      documents={evaluatedDocs}
                      result={result}
                      onWhatIfEdit={onWhatIfEdit}
                    />
                  )}

                  {resultTab === 'json' && (
                    <JsonBlocks
                      result={result}
                      onCopied={onCopied}
                      onCopyError={onCopyError}
                    />
                  )}
                </div>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
