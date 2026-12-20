import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluateContextWar,
  explainContextWarAsync,
} from '../src/pipeline/index.ts';
import type { Decision } from '../src/types/contextWar.ts';

interface BenchmarkDocument {
  id: string;
  text: string;
}

interface BenchmarkCase {
  id: string;
  trap_type: string;
  question: string;
  documents: BenchmarkDocument[];
  expected_decision: Decision;
  accepted_evidence_sets: string[][];
}

interface ScoredCase {
  id: string;
  trap_type: string;
  expected_decision: Decision;
  actual_decision: string;
  accepted_evidence_sets: string[][];
  actual_evidence: string[];
  decision_correct: boolean;
  decision_points: number;
  evidence_points: number;
  score: number;
  passed: boolean;
  extraction_source: string;
  llm_latency_ms: number;
  llm_error: string | null;
  llm_dropped: number;
  live_count: number;
  conflict_count: number;
  ignored_count: number;
}

interface FileSummary {
  file: string;
  total: number;
  avg_score: number;
  decision_correct: number;
  decision_acc_pct: number;
  perfect: number;
  llm_used: number;
  llm_used_pct: number;
  llm_errors: number;
  avg_latency_ms: number;
}

const VALID_DECISIONS = new Set<string>(['eligible', 'ineligible', 'insufficient_info']);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function scoreOutput(
  tc: BenchmarkCase,
  decision: string,
  evidence: string[],
  meta: {
    extraction_source?: string;
    llm_latency_ms?: number;
    llm_error?: string | null;
    llm_dropped?: number;
    live_count?: number;
    conflict_count?: number;
    ignored_count?: number;
  } = {},
): ScoredCase {
  const validDocIds = new Set(tc.documents.map((d) => d.id));
  const seen = new Set<string>();
  let valid =
    VALID_DECISIONS.has(decision) &&
    Array.isArray(evidence) &&
    evidence.length >= 1 &&
    evidence.length <= 5;
  if (valid) {
    for (const id of evidence) {
      if (typeof id !== 'string' || !id.trim() || seen.has(id) || !validDocIds.has(id)) {
        valid = false;
        break;
      }
      seen.add(id);
    }
  }

  if (!valid) {
    return {
      id: tc.id,
      trap_type: tc.trap_type,
      expected_decision: tc.expected_decision,
      actual_decision: decision,
      accepted_evidence_sets: tc.accepted_evidence_sets,
      actual_evidence: evidence,
      decision_correct: false,
      decision_points: 0,
      evidence_points: 0,
      score: 0,
      passed: false,
      extraction_source: meta.extraction_source ?? 'regex',
      llm_latency_ms: meta.llm_latency_ms ?? 0,
      llm_error: meta.llm_error ?? null,
      llm_dropped: meta.llm_dropped ?? 0,
      live_count: meta.live_count ?? 0,
      conflict_count: meta.conflict_count ?? 0,
      ignored_count: meta.ignored_count ?? 0,
    };
  }

  const decisionCorrect = decision === tc.expected_decision;
  const decisionPoints = decisionCorrect ? 40 : 0;
  const submittedSet = new Set(evidence);
  const submittedCount = evidence.length;

  let bestEv = 0;
  for (const expectedSet of tc.accepted_evidence_sets) {
    const uniq = Array.from(new Set(expectedSet));
    const matching = uniq.filter((id) => submittedSet.has(id)).length;
    const denom = submittedCount + uniq.length;
    const pts = denom > 0 ? (120 * matching) / denom : 0;
    if (pts > bestEv) bestEv = pts;
  }

  const score = round2(decisionPoints + bestEv);
  return {
    id: tc.id,
    trap_type: tc.trap_type,
    expected_decision: tc.expected_decision,
    actual_decision: decision,
    accepted_evidence_sets: tc.accepted_evidence_sets,
    actual_evidence: evidence,
    decision_correct: decisionCorrect,
    decision_points: decisionPoints,
    evidence_points: round2(bestEv),
    score,
    passed: score >= 100,
    extraction_source: meta.extraction_source ?? 'regex',
    llm_latency_ms: meta.llm_latency_ms ?? 0,
    llm_error: meta.llm_error ?? null,
    llm_dropped: meta.llm_dropped ?? 0,
    live_count: meta.live_count ?? 0,
    conflict_count: meta.conflict_count ?? 0,
    ignored_count: meta.ignored_count ?? 0,
  };
}

function summarize(file: string, items: ScoredCase[]): FileSummary {
  const total = items.length;
  const llmUsed = items.filter(
    (i) => i.extraction_source === 'llm' || i.extraction_source === 'hybrid',
  ).length;
  const llmErrors = items.filter((i) => Boolean(i.llm_error)).length;
  const decisionCorrect = items.filter((i) => i.decision_correct).length;
  const avgScore = total > 0 ? round2(items.reduce((a, b) => a + b.score, 0) / total) : 0;
  const avgLat = total > 0 ? round2(items.reduce((a, b) => a + b.llm_latency_ms, 0) / total) : 0;
  return {
    file,
    total,
    avg_score: avgScore,
    decision_correct: decisionCorrect,
    decision_acc_pct: total > 0 ? round2((decisionCorrect / total) * 100) : 0,
    perfect: items.filter((i) => i.passed).length,
    llm_used: llmUsed,
    llm_used_pct: total > 0 ? round2((llmUsed / total) * 100) : 0,
    llm_errors: llmErrors,
    avg_latency_ms: avgLat,
  };
}

function classifyFailureCause(item: ScoredCase): 'extraction' | 'resolver' | 'decide' | 'evidence' {
  if (item.decision_correct && !item.passed) return 'evidence';
  if (item.live_count < 2 && item.conflict_count === 0) return 'extraction';
  if (
    item.expected_decision === 'insufficient_info' ||
    item.conflict_count > 0 ||
    item.trap_type.includes('draft') ||
    item.trap_type.includes('correction') ||
    item.trap_type.includes('chain') ||
    item.trap_type.includes('target') ||
    item.trap_type.includes('rumour') ||
    item.trap_type.includes('effective') ||
    item.trap_type.includes('conflict') ||
    item.trap_type.includes('noise')
  ) {
    return item.live_count === 0 ? 'extraction' : 'resolver';
  }
  return 'decide';
}

function padRight(s: string, w: number): string {
  return s.length >= w ? s : s + ' '.repeat(w - s.length);
}

function padLeft(s: string, w: number): string {
  return s.length >= w ? s : ' '.repeat(w - s.length) + s;
}

async function runDataset(fileName: string): Promise<{
  regex: ScoredCase[];
  hybrid: ScoredCase[];
}> {
  const fullPath = path.join(__dirname, fileName);
  const cases = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as BenchmarkCase[];
  const regex: ScoredCase[] = [];
  const hybrid: ScoredCase[] = [];

  for (const tc of cases) {
    const input = { case_id: tc.id, question: tc.question, documents: tc.documents };
    const rOut = evaluateContextWar(input);
    regex.push(scoreOutput(tc, rOut.decision, rOut.evidence));

    const hOut = await explainContextWarAsync(input);
    hybrid.push(
      scoreOutput(tc, hOut.decision, hOut.evidence, {
        extraction_source: hOut.extraction_source,
        llm_latency_ms: hOut.llm_latency_ms,
        llm_error: hOut.llm_error ?? null,
        llm_dropped: hOut.llm_dropped ?? 0,
        live_count: hOut.live.length,
        conflict_count: hOut.conflicts.length,
        ignored_count: hOut.ignored.length,
      }),
    );
  }

  return { regex, hybrid };
}

async function main() {
  const hasKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  const model = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
  console.log(`=== CONTEXT WAR LLM BENCHMARK ===`);
  console.log(`GEMINI_API_KEY present: ${hasKey} | model: ${model}\n`);

  const files = ['cases.json', 'holdout-dev.json', 'holdout-final.json'];
  console.log(
    `${padRight('file', 20)} ${padLeft('n', 3)}  ${padLeft('regex_avg', 9)} ${padLeft('regex_acc', 10)}  ${padLeft('hybrid_avg', 10)} ${padLeft('hybrid_acc', 10)}  ${padLeft('delta', 7)}  ${padLeft('llm_used', 9)}  ${padLeft('llm_err', 7)}  ${padLeft('lat_ms', 7)}`,
  );
  console.log('-'.repeat(108));

  const errorCounts = new Map<string, number>();
  let casesRegressions: Array<{ regex: ScoredCase; hybrid: ScoredCase }> = [];
  let devHybridSummary: FileSummary | null = null;
  let devHybridResults: ScoredCase[] = [];

  for (const file of files) {
    const { regex, hybrid } = await runDataset(file);
    const rs = summarize(file, regex);
    const hs = summarize(file, hybrid);
    const delta = round2(hs.avg_score - rs.avg_score);
    const deltaStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}`;
    const usedStr = `${hs.llm_used}/${hs.total}`;
    console.log(
      `${padRight(file, 20)} ${padLeft(String(rs.total), 3)}  ${padLeft(rs.avg_score.toFixed(2), 9)} ${padLeft(`${rs.decision_acc_pct.toFixed(1)}%`, 10)}  ${padLeft(hs.avg_score.toFixed(2), 10)} ${padLeft(`${hs.decision_acc_pct.toFixed(1)}%`, 10)}  ${padLeft(deltaStr, 7)}  ${padLeft(usedStr, 9)}  ${padLeft(String(hs.llm_errors), 7)}  ${padLeft(hs.avg_latency_ms.toFixed(1), 7)}`,
    );

    // STRICT PROTOCOL: aggregate error messages from cases.json and holdout-dev.json ONLY.
    if (file !== 'holdout-final.json') {
      for (const h of hybrid) {
        if (h.llm_error) {
          errorCounts.set(h.llm_error, (errorCounts.get(h.llm_error) ?? 0) + 1);
        }
      }
    }

    if (file === 'cases.json') {
      casesRegressions = regex
        .map((r, i) => ({ regex: r, hybrid: hybrid[i] }))
        .filter((pair) => pair.hybrid.score < pair.regex.score);
    }

    if (file === 'holdout-dev.json') {
      devHybridSummary = hs;
      devHybridResults = hybrid;
    }
  }

  console.log('-'.repeat(108));
  console.log('Note: For holdout-final.json, ONLY aggregate totals are printed above.');

  // Top 3 most common llm_error messages
  const topErrors = Array.from(errorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  if (topErrors.length > 0) {
    console.log('\n=== TOP LLM ERRORS (cases.json + holdout-dev.json) ===');
    for (const [msg, count] of topErrors) {
      console.log(`  (${count}x) ${msg}`);
    }
  } else {
    console.log('\n=== TOP LLM ERRORS (cases.json + holdout-dev.json) ===\n  (none)');
  }

  // Cases in cases.json where hybrid scored lower than regex
  if (casesRegressions.length > 0) {
    console.log(`\n=== cases.json REGRESSIONS (hybrid < regex: ${casesRegressions.length}) ===`);
    for (const { regex: r, hybrid: h } of casesRegressions) {
      console.log(
        `  - ${r.id}: regex=${r.score.toFixed(2)} (${r.actual_decision} [${r.actual_evidence.join(',')}]) vs hybrid=${h.score.toFixed(2)} (${h.actual_decision} [${h.actual_evidence.join(',')}]) err=${h.llm_error ?? 'none'}`,
      );
    }
  } else {
    console.log('\n=== cases.json REGRESSIONS (hybrid < regex: 0) ===');
  }

  if (devHybridSummary && devHybridSummary.avg_score < 85) {
    const failing = devHybridResults.filter((r) => !r.passed);
    const grouped: Record<'extraction' | 'resolver' | 'decide' | 'evidence', ScoredCase[]> = {
      extraction: [],
      resolver: [],
      decide: [],
      evidence: [],
    };
    for (const f of failing) {
      grouped[classifyFailureCause(f)].push(f);
    }

    console.log(
      `\n=== holdout-dev.json FAILURES GROUPED BY CAUSE (hybrid avg ${devHybridSummary.avg_score.toFixed(2)} < 85, ${failing.length} failing) ===`,
    );
    for (const cause of ['extraction', 'resolver', 'decide', 'evidence'] as const) {
      const list = grouped[cause];
      console.log(`\n[${cause.toUpperCase()}] (${list.length})`);
      for (const item of list) {
        console.log(
          `  - ${item.id} (${item.trap_type}) score=${item.score.toFixed(2)} exp=${item.expected_decision} act=${item.actual_decision} ev=[${item.actual_evidence.join(',')}] src=${item.extraction_source} err=${item.llm_error ?? 'none'}`,
        );
      }
    }
  }
}

main().catch((err) => {
  console.error('bench:llm failed:', err);
  process.exit(1);
});
