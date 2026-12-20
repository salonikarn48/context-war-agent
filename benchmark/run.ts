import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateContextWar } from '../src/pipeline/index.ts';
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

interface CaseResult {
  id: string;
  trap_type: string;
  expected_decision: Decision;
  actual_decision: string;
  accepted_evidence_sets: string[][];
  actual_evidence: string[];
  valid: boolean;
  invalid_reason: string | null;
  decision_correct: boolean;
  decision_points: number;
  evidence_points: number;
  best_expected_set: string[] | null;
  matching_ids: number;
  score: number;
  passed: boolean;
}

interface TrapGroupSummary {
  trap_type: string;
  cases: number;
  perfect: number;
  decision_correct: number;
  invalid: number;
  avg_decision_points: number;
  avg_evidence_points: number;
  avg_score: number;
}

const VALID_DECISIONS = new Set<string>(['eligible', 'ineligible', 'insufficient_info']);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getArgValue(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return null;
}

const casesFile = getArgValue('--cases') ?? 'cases.json';
const outFile = getArgValue('--out') ?? 'last-run.json';
const CASES_PATH = path.join(__dirname, casesFile);
const OUTPUT_PATH = path.join(__dirname, outFile);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function validateResponse(
  raw: unknown,
  validDocIds: Set<string>,
): { valid: true; decision: Decision; evidence: string[] } | { valid: false; reason: string; decision: string; evidence: string[] } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { valid: false, reason: 'Response is not an object', decision: String(raw), evidence: [] };
  }

  const obj = raw as Record<string, unknown>;
  const decisionStr = typeof obj.decision === 'string' ? obj.decision : String(obj.decision ?? '');
  const rawEvidence = obj.evidence;
  const evidenceArr = Array.isArray(rawEvidence) ? rawEvidence.map((x) => (typeof x === 'string' ? x : String(x ?? ''))) : [];

  if (!VALID_DECISIONS.has(decisionStr)) {
    return { valid: false, reason: `Invalid decision "${decisionStr}"`, decision: decisionStr, evidence: evidenceArr };
  }

  if (!Array.isArray(rawEvidence)) {
    return { valid: false, reason: 'evidence is not an array', decision: decisionStr, evidence: [] };
  }

  if (rawEvidence.length === 0) {
    return { valid: false, reason: 'evidence is empty', decision: decisionStr, evidence: [] };
  }

  if (rawEvidence.length > 5) {
    return { valid: false, reason: `evidence has ${rawEvidence.length} IDs (max 5)`, decision: decisionStr, evidence: evidenceArr };
  }

  const seen = new Set<string>();
  for (const item of rawEvidence) {
    if (typeof item !== 'string' || item.trim().length === 0) {
      return { valid: false, reason: 'evidence contains missing or non-string ID', decision: decisionStr, evidence: evidenceArr };
    }
    if (seen.has(item)) {
      return { valid: false, reason: `duplicate evidence ID "${item}"`, decision: decisionStr, evidence: evidenceArr };
    }
    if (!validDocIds.has(item)) {
      return { valid: false, reason: `unknown evidence ID "${item}"`, decision: decisionStr, evidence: evidenceArr };
    }
    seen.add(item);
  }

  return {
    valid: true,
    decision: decisionStr as Decision,
    evidence: rawEvidence as string[],
  };
}

function scoreCase(tc: BenchmarkCase): CaseResult {
  const validDocIds = new Set(tc.documents.map((d) => d.id));
  const rawOutput = evaluateContextWar({
    case_id: tc.id,
    question: tc.question,
    documents: tc.documents,
  });

  const validation = validateResponse(rawOutput, validDocIds);
  if (!validation.valid) {
    return {
      id: tc.id,
      trap_type: tc.trap_type,
      expected_decision: tc.expected_decision,
      actual_decision: validation.decision,
      accepted_evidence_sets: tc.accepted_evidence_sets,
      actual_evidence: validation.evidence,
      valid: false,
      invalid_reason: validation.reason,
      decision_correct: false,
      decision_points: 0,
      evidence_points: 0,
      best_expected_set: null,
      matching_ids: 0,
      score: 0,
      passed: false,
    };
  }

  const decisionCorrect = validation.decision === tc.expected_decision;
  const decisionPoints = decisionCorrect ? 40 : 0;

  const submittedSet = new Set(validation.evidence);
  const submittedCount = validation.evidence.length;

  let bestEvidencePoints = -1;
  let bestExpectedSet: string[] | null = null;
  let bestMatching = 0;

  for (const expectedSet of tc.accepted_evidence_sets) {
    const uniqueExpected = Array.from(new Set(expectedSet));
    const expectedCount = uniqueExpected.length;
    const matching = uniqueExpected.filter((id) => submittedSet.has(id)).length;
    const denom = submittedCount + expectedCount;
    const pts = denom > 0 ? (120 * matching) / denom : 0;
    if (pts > bestEvidencePoints) {
      bestEvidencePoints = pts;
      bestExpectedSet = uniqueExpected;
      bestMatching = matching;
    }
  }

  if (bestEvidencePoints < 0) {
    bestEvidencePoints = 0;
  }

  const score = round2(decisionPoints + bestEvidencePoints);
  const passed = score >= 100;

  return {
    id: tc.id,
    trap_type: tc.trap_type,
    expected_decision: tc.expected_decision,
    actual_decision: validation.decision,
    accepted_evidence_sets: tc.accepted_evidence_sets,
    actual_evidence: validation.evidence,
    valid: true,
    invalid_reason: null,
    decision_correct: decisionCorrect,
    decision_points: decisionPoints,
    evidence_points: round2(bestEvidencePoints),
    best_expected_set: bestExpectedSet,
    matching_ids: bestMatching,
    score,
    passed,
  };
}

function assertDatasetIntegrity(cases: BenchmarkCase[]): void {
  const seenCaseIds = new Set<string>();
  for (const tc of cases) {
    if (seenCaseIds.has(tc.id)) {
      throw new Error(`Duplicate case ID in cases.json: ${tc.id}`);
    }
    seenCaseIds.add(tc.id);

    const docIds = new Set<string>();
    for (const d of tc.documents) {
      if (docIds.has(d.id)) {
        throw new Error(`Duplicate doc ID "${d.id}" in case ${tc.id}`);
      }
      docIds.add(d.id);
    }

    if (!Array.isArray(tc.accepted_evidence_sets) || tc.accepted_evidence_sets.length === 0) {
      throw new Error(`Case ${tc.id} has no accepted_evidence_sets`);
    }

    for (const s of tc.accepted_evidence_sets) {
      if (s.length === 0 || s.length > 5) {
        throw new Error(`Case ${tc.id} accepted set [${s.join(',')}] must have 1..5 IDs`);
      }
      for (const id of s) {
        if (!docIds.has(id)) {
          throw new Error(`Case ${tc.id} accepted set references unknown doc ID "${id}"`);
        }
      }
    }
  }
}

function padRight(str: string, width: number): string {
  return str.length >= width ? str : str + ' '.repeat(width - str.length);
}

function padLeft(str: string, width: number): string {
  return str.length >= width ? str : ' '.repeat(width - str.length) + str;
}

function main() {
  const raw = fs.readFileSync(CASES_PATH, 'utf-8');
  const cases = JSON.parse(raw) as BenchmarkCase[];
  assertDatasetIntegrity(cases);

  const results = cases.map(scoreCase);

  // Per-case output
  console.log('=== CONTEXT WAR BENCHMARK — PER-CASE SCORES ===');
  for (const r of results) {
    const tag = r.passed ? 'PASS' : !r.valid ? 'INVL' : 'FAIL';
    const scoreStr = r.score.toFixed(2).padStart(6, ' ');
    const dStr = `${r.decision_points}`.padStart(2, ' ');
    const eStr = r.evidence_points.toFixed(2).padStart(5, ' ');
    console.log(
      `[${tag}] ${scoreStr} (dec:${dStr} ev:${eStr})  ${padRight(r.trap_type, 26)}  ${r.id}`,
    );
  }

  // Grouped by trap_type
  const groups = new Map<string, CaseResult[]>();
  for (const r of results) {
    const arr = groups.get(r.trap_type) ?? [];
    arr.push(r);
    groups.set(r.trap_type, arr);
  }

  const summaries: TrapGroupSummary[] = [];
  for (const [trap_type, items] of groups.entries()) {
    const n = items.length;
    const sumDec = items.reduce((a, x) => a + x.decision_points, 0);
    const sumEv = items.reduce((a, x) => a + x.evidence_points, 0);
    const sumTotal = items.reduce((a, x) => a + x.score, 0);
    summaries.push({
      trap_type,
      cases: n,
      perfect: items.filter((x) => x.passed).length,
      decision_correct: items.filter((x) => x.decision_correct).length,
      invalid: items.filter((x) => !x.valid).length,
      avg_decision_points: round2(sumDec / n),
      avg_evidence_points: round2(sumEv / n),
      avg_score: round2(sumTotal / n),
    });
  }

  summaries.sort((a, b) => a.avg_score - b.avg_score);

  console.log('\n=== SUMMARY BY TRAP TYPE (sorted lowest → highest avg score) ===');
  console.log(
    `${padRight('trap_type', 28)} ${padLeft('n', 3)} ${padLeft('perf', 5)} ${padLeft('decOK', 6)} ${padLeft('inv', 4)} ${padLeft('avgDec', 7)} ${padLeft('avgEv', 7)} ${padLeft('avgTot', 7)}`,
  );
  console.log('-'.repeat(75));
  for (const s of summaries) {
    console.log(
      `${padRight(s.trap_type, 28)} ${padLeft(String(s.cases), 3)} ${padLeft(String(s.perfect), 5)} ${padLeft(String(s.decision_correct), 6)} ${padLeft(String(s.invalid), 4)} ${padLeft(s.avg_decision_points.toFixed(2), 7)} ${padLeft(s.avg_evidence_points.toFixed(2), 7)} ${padLeft(s.avg_score.toFixed(2), 7)}`,
    );
  }

  const totalCases = results.length;
  const perfectCount = results.filter((r) => r.passed).length;
  const decisionCorrectCount = results.filter((r) => r.decision_correct).length;
  const invalidCount = results.filter((r) => !r.valid).length;
  const avgDecision = round2(results.reduce((a, r) => a + r.decision_points, 0) / totalCases);
  const avgEvidence = round2(results.reduce((a, r) => a + r.evidence_points, 0) / totalCases);
  const avgScore = round2(results.reduce((a, r) => a + r.score, 0) / totalCases);

  console.log('-'.repeat(75));
  console.log(
    `${padRight('TOTAL AVERAGE', 28)} ${padLeft(String(totalCases), 3)} ${padLeft(String(perfectCount), 5)} ${padLeft(String(decisionCorrectCount), 6)} ${padLeft(String(invalidCount), 4)} ${padLeft(avgDecision.toFixed(2), 7)} ${padLeft(avgEvidence.toFixed(2), 7)} ${padLeft(avgScore.toFixed(2), 7)}`,
  );
  console.log(
    `\nTotal average score: ${avgScore.toFixed(2)} / 100  |  Perfect (100/100): ${perfectCount}/${totalCases}  |  Decision accuracy: ${decisionCorrectCount}/${totalCases} (${round2((decisionCorrectCount / totalCases) * 100).toFixed(1)}%)  |  Invalid: ${invalidCount}`,
  );

  // Failing cases
  const failures = results.filter((r) => !r.passed);
  console.log(`\n=== FAILING CASES (${failures.length} of ${totalCases}) ===`);
  for (const f of failures) {
    const expectedSetsStr = f.accepted_evidence_sets.map((s) => `[${s.join(',')}]`).join(' | ');
    const actualEvStr = `[${f.actual_evidence.join(',')}]`;
    const reasonSuffix = f.invalid_reason ? ` | INVALID: ${f.invalid_reason}` : '';
    console.log(
      `- ${f.id} (${f.trap_type}) — ${f.score.toFixed(2)}/100 (dec:${f.decision_points}, ev:${f.evidence_points.toFixed(2)})${reasonSuffix}`,
    );
    console.log(`    expected: ${f.expected_decision}  ${expectedSetsStr}`);
    console.log(`    actual:   ${f.actual_decision}  ${actualEvStr}`);
  }

  const report = {
    timestamp: new Date().toISOString(),
    total_cases: totalCases,
    perfect_cases: perfectCount,
    decision_correct_cases: decisionCorrectCount,
    invalid_cases: invalidCount,
    avg_decision_points: avgDecision,
    avg_evidence_points: avgEvidence,
    avg_score: avgScore,
    by_trap_type: summaries,
    failures,
    results,
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf-8');
  console.log(`\nSaved benchmark results to benchmark/${outFile}`);
}

main();
