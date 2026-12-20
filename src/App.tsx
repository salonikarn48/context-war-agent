import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BUILT_IN_EXAMPLES,
  type DocInput,
  type ExplainResponse,
} from './ui/examples.ts';
import { useHashRoute } from './ui/useHashRoute.ts';
import { AppFooter } from './ui/components/AppFooter.tsx';
import {
  ConsoleStatusBar,
  ConsoleTopBar,
  type ApiHealthStatus,
} from './ui/components/ConsoleChrome.tsx';
import { CoverPage } from './ui/components/CoverPage.tsx';
import { HowItWorksPage } from './ui/components/HowItWorksPage.tsx';
import {
  WorkbenchPage,
  type EditableDoc,
  type ExampleRunRow,
  type ExplainApiResponse,
  type HistoryEntry,
  type InputMode,
  type WhatIfSnapshot,
} from './ui/components/WorkbenchPage.tsx';
import {
  ToastContainer,
  type ToastItem,
  type ToastTone,
} from './ui/components/ToastContainer.tsx';

let uidCounter = 1;
function withUid(doc: DocInput): EditableDoc {
  return { uid: `doc-${uidCounter++}`, id: doc.id, text: doc.text };
}

function nextDocId(docs: DocInput[]): string {
  const used = new Set(docs.map((d) => d.id.trim().toUpperCase()));
  let max = 0;
  for (const doc of docs) {
    const match = doc.id.trim().match(/^D(\d+)$/i);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (n > max) max = n;
    }
  }
  let candidate = max + 1;
  while (used.has(`D${candidate}`)) {
    candidate++;
  }
  return `D${candidate}`;
}

export const CUSTOM_EXAMPLE_KEY = 'custom';

function matchExampleKey(caseId: string, question: string, docs: DocInput[]): string {
  const trimmedCaseId = caseId.trim();
  const trimmedQuestion = question.trim();
  const match = BUILT_IN_EXAMPLES.find(
    (ex) =>
      ex.case_id === trimmedCaseId &&
      ex.question === trimmedQuestion &&
      ex.documents.length === docs.length &&
      ex.documents.every((d, i) => d.id === docs[i].id.trim() && d.text === docs[i].text.trim()),
  );
  return match ? match.key : CUSTOM_EXAMPLE_KEY;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatUtcTime(date: Date): string {
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} UTC`;
}

function parsePastedPayload(raw: string): {
  caseId: string;
  question: string;
  documents: DocInput[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON syntax.';
    throw new Error(`Could not parse JSON: ${msg}`);
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object with question and documents.');
  }

  const obj = parsed as Record<string, unknown>;
  const rawDocs = obj.documents ?? obj.docs ?? obj.records ?? obj.context;
  if (!Array.isArray(rawDocs)) {
    throw new Error('JSON must contain a "documents" (or "docs" / "records" / "context") array.');
  }

  const documents: DocInput[] = rawDocs.map((item, idx) => {
    if (typeof item === 'string') {
      return { id: `D${idx + 1}`, text: item };
    }
    if (typeof item !== 'object' || item === null) {
      return { id: `D${idx + 1}`, text: '' };
    }
    const rec = item as Record<string, unknown>;
    const id = String(rec.id ?? rec.doc_id ?? rec.docId ?? `D${idx + 1}`).trim() || `D${idx + 1}`;
    const text = String(rec.text ?? rec.content ?? rec.body ?? rec.message ?? '');
    return { id, text };
  });

  return {
    caseId: String(obj.case_id ?? obj.caseId ?? 'pasted-case').trim() || 'pasted-case',
    question: String(obj.question ?? obj.query ?? ''),
    documents,
  };
}

export default function App() {
  const { route, navigate } = useHashRoute();
  const initialDemo = BUILT_IN_EXAMPLES[0];

  const [inputMode, setInputMode] = useState<InputMode>('form');
  const [selectedExample, setSelectedExample] = useState<string>(initialDemo.key);

  const [caseId, setCaseId] = useState<string>(initialDemo.case_id);
  const [question, setQuestion] = useState<string>(initialDemo.question);
  const [documents, setDocuments] = useState<EditableDoc[]>(() =>
    initialDemo.documents.map((d) => withUid(d)),
  );
  const [jsonText, setJsonText] = useState<string>(() =>
    JSON.stringify(
      {
        case_id: initialDemo.case_id,
        question: initialDemo.question,
        documents: initialDemo.documents,
      },
      null,
      2,
    ),
  );
  const [jsonError, setJsonError] = useState<string | null>(null);

  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [result, setResult] = useState<ExplainApiResponse | null>(null);
  const [evaluatedDocs, setEvaluatedDocs] = useState<DocInput[]>([]);
  const [evaluatedCaseId, setEvaluatedCaseId] = useState<string>(initialDemo.case_id);
  const [resultVersion, setResultVersion] = useState(0);

  const [previousRun, setPreviousRun] = useState<WhatIfSnapshot | null>(null);
  const [whatIfTargetId, setWhatIfTargetId] = useState<string | null>(null);
  const [highlightedDocUid, setHighlightedDocUid] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [runningAll, setRunningAll] = useState(false);
  const [allResults, setAllResults] = useState<ExampleRunRow[] | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [apiStatus, setApiStatus] = useState<ApiHealthStatus>('unknown');
  const [totalRuns, setTotalRuns] = useState(0);
  const [lastRunTime, setLastRunTime] = useState<string | null>(null);

  const docTextareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const highlightTimerRef = useRef<number | null>(null);
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const toastIdRef = useRef(1);
  const runIdRef = useRef(0);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 2800);
      toastTimersRef.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // Real GET /health polling for the console top bar status indicator
  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        const res = await fetch('/health', { cache: 'no-store' });
        if (!active) return;
        setApiStatus(res.ok ? 'online' : 'unknown');
      } catch {
        if (!active) return;
        setApiStatus('unknown');
      }
    };
    void checkHealth();
    const intervalId = window.setInterval(() => {
      void checkHealth();
    }, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  const executeEvaluate = useCallback(
    async (
      targetCaseId: string,
      targetQuestion: string,
      targetDocs: DocInput[],
      opts?: { recordWhatIf?: boolean },
    ) => {
      const cleanedDocs = targetDocs
        .map((d, idx) => ({
          id: d.id.trim() || `D${idx + 1}`,
          text: d.text.trim(),
        }))
        .filter((d) => d.text.length > 0);

      setIsEvaluating(true);
      setEvalError(null);
      const currentRunId = ++runIdRef.current;

      try {
        const res = await fetch('/api/context-war/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            case_id: targetCaseId.trim() || 'custom-case',
            question: targetQuestion.trim(),
            documents: cleanedDocs,
          }),
        });

        if (!res.ok) {
          throw new Error(`Server returned HTTP ${res.status}.`);
        }

        const data = (await res.json()) as ExplainApiResponse;
        if (currentRunId !== runIdRef.current) return;

        if (opts?.recordWhatIf !== false && result && evaluatedCaseId === targetCaseId) {
          setPreviousRun({
            caseId: evaluatedCaseId,
            decision: result.decision,
            evidence: result.evidence,
            documents: evaluatedDocs,
          });
        } else {
          setPreviousRun(null);
        }

        const now = new Date();
        setResult(data);
        setEvaluatedDocs(cleanedDocs);
        setEvaluatedCaseId(targetCaseId);
        setResultVersion((v) => v + 1);
        setTotalRuns((n) => n + 1);
        setLastRunTime(formatUtcTime(now));

        const entry: HistoryEntry = {
          id: `${Date.now()}-${currentRunId}`,
          timestamp: formatTime(now),
          caseId: targetCaseId.trim() || 'custom-case',
          question: targetQuestion.trim(),
          documents: cleanedDocs.map((d) => ({ ...d })),
          result: data,
        };
        setHistory((prev) => [entry, ...prev].slice(0, 10));
      } catch (err) {
        if (currentRunId !== runIdRef.current) return;
        const msg =
          err instanceof Error
            ? `Unable to reach the Context War API: ${err.message}`
            : 'Network error while contacting the Context War API.';
        setEvalError(msg);
        pushToast(msg, 'error');
      } finally {
        if (currentRunId === runIdRef.current) {
          setIsEvaluating(false);
        }
      }
    },
    [evaluatedCaseId, evaluatedDocs, pushToast, result],
  );

  const handleRunAgent = useCallback(() => {
    if (inputMode === 'json') {
      try {
        const parsed = parsePastedPayload(jsonText);
        setJsonError(null);
        setCaseId(parsed.caseId);
        setQuestion(parsed.question);
        setDocuments(parsed.documents.map((d) => withUid(d)));
        setSelectedExample(matchExampleKey(parsed.caseId, parsed.question, parsed.documents));
        void executeEvaluate(parsed.caseId, parsed.question, parsed.documents);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid JSON payload.';
        setJsonError(msg);
        pushToast(msg, 'error');
      }
      return;
    }

    void executeEvaluate(caseId, question, documents);
  }, [caseId, documents, executeEvaluate, inputMode, jsonText, pushToast, question]);

  // Global Ctrl+Enter / Cmd+Enter shortcut on the Workbench page
  useEffect(() => {
    if (route !== '/workbench') return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRunAgent();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRunAgent, route]);

  const loadExample = useCallback(
    (key: string) => {
      const example = BUILT_IN_EXAMPLES.find((ex) => ex.key === key);
      if (!example) return;
      setSelectedExample(key);
      setCaseId(example.case_id);
      setQuestion(example.question);
      const clonedDocs = example.documents.map((d) => ({ ...d }));
      setDocuments(clonedDocs.map((d) => withUid(d)));
      setJsonText(
        JSON.stringify(
          {
            case_id: example.case_id,
            question: example.question,
            documents: clonedDocs,
          },
          null,
          2,
        ),
      );
      setJsonError(null);
      setEvalError(null);
      setWhatIfTargetId(null);
      setPreviousRun(null);
      pushToast(`Example loaded: ${example.name}`, 'info');
      void executeEvaluate(example.case_id, example.question, clonedDocs, { recordWhatIf: false });
    },
    [executeEvaluate, pushToast],
  );

  const handleTryDemo = useCallback(() => {
    loadExample(initialDemo.key);
    navigate('/workbench');
  }, [initialDemo.key, loadExample, navigate]);

  function handleSwitchMode(mode: InputMode) {
    if (mode === inputMode) return;
    if (mode === 'json') {
      setJsonText(JSON.stringify({ case_id: caseId, question, documents }, null, 2));
      setJsonError(null);
      setInputMode('json');
    } else {
      try {
        const parsed = parsePastedPayload(jsonText);
        setCaseId(parsed.caseId);
        setQuestion(parsed.question);
        setDocuments(parsed.documents.map((d) => withUid(d)));
        setSelectedExample(matchExampleKey(parsed.caseId, parsed.question, parsed.documents));
        setJsonError(null);
        setInputMode('form');
      } catch (err) {
        setJsonError(err instanceof Error ? err.message : 'Fix JSON before switching back to Form.');
      }
    }
  }

  function updateDocument(index: number, patch: Partial<DocInput>) {
    setDocuments((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  function addDocument() {
    const newDoc = withUid({ id: nextDocId(documents), text: '' });
    setDocuments((prev) => [...prev, newDoc]);
    setWhatIfTargetId(null);
    setHighlightedDocUid(newDoc.uid);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedDocUid((current) => (current === newDoc.uid ? null : current));
      highlightTimerRef.current = null;
    }, 1800);
  }

  function clearAllDocuments() {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setDocuments([]);
    setJsonText(JSON.stringify({ case_id: caseId, question, documents: [] }, null, 2));
    setJsonError(null);
    setWhatIfTargetId(null);
    setHighlightedDocUid(null);
  }

  function removeDocument(index: number) {
    setDocuments((prev) => prev.filter((_, i) => i !== index));
  }

  function moveDocument(index: number, direction: -1 | 1) {
    setDocuments((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function handleWhatIfEdit(docId: string) {
    setInputMode('form');
    setWhatIfTargetId(docId);
    window.setTimeout(() => {
      const el = docTextareaRefs.current.get(docId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }, 60);
  }

  function reloadHistoryItem(entry: HistoryEntry) {
    setCaseId(entry.caseId);
    setQuestion(entry.question);
    const cloned = entry.documents.map((d) => ({ ...d }));
    setDocuments(cloned.map((d) => withUid(d)));
    setJsonText(
      JSON.stringify({ case_id: entry.caseId, question: entry.question, documents: cloned }, null, 2),
    );
    setInputMode('form');
    setSelectedExample(matchExampleKey(entry.caseId, entry.question, cloned));
    setPreviousRun(null);
    setWhatIfTargetId(null);
    setEvalError(null);
    setResult(entry.result);
    setEvaluatedDocs(cloned);
    setEvaluatedCaseId(entry.caseId);
    setResultVersion((v) => v + 1);
  }

  async function runAllExamples() {
    setRunningAll(true);
    setEvalError(null);
    const rows: ExampleRunRow[] = [];

    let hadError = false;
    for (const ex of BUILT_IN_EXAMPLES) {
      try {
        const res = await fetch('/api/context-war/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            case_id: ex.case_id,
            question: ex.question,
            documents: ex.documents,
          }),
        });
        const data = (await res.json()) as ExplainResponse;
        const evidenceMatch =
          data.evidence.length === ex.expected.evidence.length &&
          data.evidence.every((id, idx) => id === ex.expected.evidence[idx]);
        rows.push({
          key: ex.key,
          name: ex.name,
          expectedDecision: ex.expected.decision,
          expectedEvidence: ex.expected.evidence,
          actualDecision: data.decision,
          actualEvidence: data.evidence,
          passed: data.decision === ex.expected.decision && evidenceMatch,
        });
      } catch {
        hadError = true;
        rows.push({
          key: ex.key,
          name: ex.name,
          expectedDecision: ex.expected.decision,
          expectedEvidence: ex.expected.evidence,
          actualDecision: 'insufficient_info',
          actualEvidence: [],
          passed: false,
        });
      }
    }

    setAllResults(rows);
    setRunningAll(false);
    if (hadError) {
      pushToast('One or more examples failed to reach the API.', 'error');
    } else {
      const passedCount = rows.filter((r) => r.passed).length;
      pushToast(
        `Suite finished: ${passedCount} / ${rows.length} passed`,
        passedCount === rows.length ? 'success' : 'error',
      );
    }
  }

  const breadcrumb =
    route === '/workbench'
      ? `workbench / ${caseId.trim() || 'custom-case'}`
      : route === '/how-it-works'
        ? 'docs / how-it-works'
        : 'cover / overview';

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[#05070b] text-slate-100">
      <ConsoleTopBar
        route={route}
        breadcrumb={breadcrumb}
        apiStatus={apiStatus}
        runCount={totalRuns}
        onNavigate={navigate}
      />

      <div className="flex flex-1 flex-col">
        {route === '/workbench' ? (
          <WorkbenchPage
            onNavigate={navigate}
            selectedExample={selectedExample}
            onSelectExample={loadExample}
            inputMode={inputMode}
            onSwitchMode={handleSwitchMode}
            caseId={caseId}
            onCaseIdChange={setCaseId}
            question={question}
            onQuestionChange={setQuestion}
            documents={documents}
            onUpdateDocument={updateDocument}
            onAddDocument={addDocument}
            onClearAllDocuments={clearAllDocuments}
            onRemoveDocument={removeDocument}
            onMoveDocument={moveDocument}
            highlightedDocUid={highlightedDocUid}
            jsonText={jsonText}
            onJsonTextChange={(val) => {
              setJsonText(val);
              setJsonError(null);
              try {
                const parsed = parsePastedPayload(val);
                setSelectedExample(matchExampleKey(parsed.caseId, parsed.question, parsed.documents));
              } catch {
                setSelectedExample(CUSTOM_EXAMPLE_KEY);
              }
            }}
            jsonError={jsonError}
            isEvaluating={isEvaluating}
            evalError={evalError}
            onRunAgent={handleRunAgent}
            result={result}
            evaluatedDocs={evaluatedDocs}
            evaluatedCaseId={evaluatedCaseId}
            resultVersion={resultVersion}
            previousRun={previousRun}
            whatIfTargetId={whatIfTargetId}
            onWhatIfEdit={handleWhatIfEdit}
            docTextareaRefs={docTextareaRefs}
            history={history}
            onReloadHistory={reloadHistoryItem}
            runningAll={runningAll}
            onRunAllExamples={() => void runAllExamples()}
            allResults={allResults}
            onDismissAllResults={() => setAllResults(null)}
            onCopied={(label) => pushToast(label, 'success')}
            onCopyError={() => pushToast('Could not copy to clipboard.', 'error')}
          />
        ) : route === '/how-it-works' ? (
          <HowItWorksPage onNavigate={navigate} onTryDemo={handleTryDemo} />
        ) : (
          <CoverPage onNavigate={navigate} onTryDemo={handleTryDemo} />
        )}
      </div>

      <AppFooter onNavigate={navigate} />
      <ConsoleStatusBar
        extractionSource={result?.extraction_source ?? null}
        lastRunTime={lastRunTime}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
