import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Decision = 'eligible' | 'ineligible' | 'insufficient_info';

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

interface CaseScore {
  id: string;
  trap_type: string;
  question: string;
  docs_count: number;
  documents: BenchmarkDocument[];
  expected_decision: Decision;
  accepted_evidence_sets: string[][];
  actual_decision: string;
  actual_evidence: string[];
  actual_keys: string[];
  valid: boolean;
  invalid_reason: string | null;
  decision_points: number;
  evidence_points: number;
  best_expected_set: string[] | null;
  matches: number;
  score: number;
  reason: string;
}

const VALID_DECISIONS = new Set<string>(['eligible', 'ineligible', 'insufficient_info']);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function padRight(s: string, w: number): string {
  return s.length >= w ? s : s + ' '.repeat(w - s.length);
}

function padLeft(s: string, w: number): string {
  return s.length >= w ? s : ' '.repeat(w - s.length) + s;
}

function checkValidity(
  raw: unknown,
  validDocIds: Set<string>,
): { valid: true; decision: Decision; evidence: string[]; keys: string[] } | { valid: false; reason: string; decision: string; evidence: string[]; keys: string[] } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { valid: false, reason: 'response is not a plain object', decision: String(raw), evidence: [], keys: [] };
  }
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  if (keys.length !== 2 || keys[0] !== 'decision' || keys[1] !== 'evidence') {
    return {
      valid: false,
      reason: `response keys must be exactly ["decision","evidence"], got [${keys.join(',')}]`,
      decision: String(obj.decision ?? ''),
      evidence: Array.isArray(obj.evidence) ? obj.evidence.map(String) : [],
      keys,
    };
  }
  const decision = typeof obj.decision === 'string' ? obj.decision : String(obj.decision ?? '');
  const rawEv = obj.evidence;
  const evArr = Array.isArray(rawEv) ? rawEv.map((x) => (typeof x === 'string' ? x : String(x ?? ''))) : [];

  if (!VALID_DECISIONS.has(decision)) {
    return { valid: false, reason: `invalid decision "${decision}"`, decision, evidence: evArr, keys };
  }
  if (!Array.isArray(rawEv)) {
    return { valid: false, reason: 'evidence is not an array', decision, evidence: [], keys };
  }
  if (rawEv.length < 1 || rawEv.length > 5) {
    return { valid: false, reason: `evidence count ${rawEv.length} outside 1..5`, decision, evidence: evArr, keys };
  }
  const seen = new Set<string>();
  for (const item of rawEv) {
    if (typeof item !== 'string' || item.trim().length === 0) {
      return { valid: false, reason: 'non-string or empty evidence ID', decision, evidence: evArr, keys };
    }
    if (seen.has(item)) {
      return { valid: false, reason: `duplicate evidence ID "${item}"`, decision, evidence: evArr, keys };
    }
    if (!validDocIds.has(item)) {
      return { valid: false, reason: `unknown evidence ID "${item}"`, decision, evidence: evArr, keys };
    }
    seen.add(item);
  }
  return { valid: true, decision: decision as Decision, evidence: rawEv as string[], keys };
}

function buildOneLineReason(
  tc: BenchmarkCase,
  decision: string,
  evidence: string[],
  bestSet: string[] | null,
  invalidReason: string | null,
): string {
  if (invalidReason) return `INVALID: ${invalidReason}`;
  const decOk = decision === tc.expected_decision;
  const exp = new Set(bestSet ?? []);
  const act = new Set(evidence);
  const missing = [...exp].filter((id) => !act.has(id));
  const extra = [...act].filter((id) => !exp.has(id));
  const parts: string[] = [];
  if (!decOk) parts.push(`wrong decision (${decision} vs ${tc.expected_decision})`);
  if (missing.length > 0) parts.push(`missing [${missing.join(',')}]`);
  if (extra.length > 0) parts.push(`extra [${extra.join(',')}]`);
  return parts.length > 0 ? parts.join('; ') : 'ok';
}

async function scoreFile(filePath: string, baseUrl: string): Promise<void> {
  const rel = path.relative(process.cwd(), filePath);
  const cases = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as BenchmarkCase[];
  const results: CaseScore[] = [];

  for (const tc of cases) {
    const validDocIds = new Set(tc.documents.map((d) => d.id));
    let rawJson: unknown;
    let fetchError: string | null = null;
    try {
      const res = await fetch(`${baseUrl}/api/context-war`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          case_id: tc.id,
          question: tc.question,
          documents: tc.documents,
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        fetchError = `HTTP ${res.status}`;
      } else {
        rawJson = await res.json();
      }
    } catch (err) {
      fetchError = err instanceof Error ? err.message : String(err);
    }

    if (fetchError) {
      results.push({
        id: tc.id,
        trap_type: tc.trap_type,
        question: tc.question,
        docs_count: tc.documents.length,
        documents: tc.documents,
        expected_decision: tc.expected_decision,
        accepted_evidence_sets: tc.accepted_evidence_sets,
        actual_decision: 'ERROR',
        actual_evidence: [],
        actual_keys: [],
        valid: false,
        invalid_reason: fetchError,
        decision_points: 0,
        evidence_points: 0,
        best_expected_set: null,
        matches: 0,
        score: 0,
        reason: `INVALID: ${fetchError}`,
      });
      continue;
    }

    const v = checkValidity(rawJson, validDocIds);
    if (!v.valid) {
      results.push({
        id: tc.id,
        trap_type: tc.trap_type,
        question: tc.question,
        docs_count: tc.documents.length,
        documents: tc.documents,
        expected_decision: tc.expected_decision,
        accepted_evidence_sets: tc.accepted_evidence_sets,
        actual_decision: v.decision,
        actual_evidence: v.evidence,
        actual_keys: v.keys,
        valid: false,
        invalid_reason: v.reason,
        decision_points: 0,
        evidence_points: 0,
        best_expected_set: null,
        matches: 0,
        score: 0,
        reason: buildOneLineReason(tc, v.decision, v.evidence, null, v.reason),
      });
      continue;
    }

    const decPts = v.decision === tc.expected_decision ? 40 : 0;
    const submitted = new Set(v.evidence);
    let bestEv = 0;
    let bestSet: string[] | null = null;
    let bestMatches = 0;

    for (const s of tc.accepted_evidence_sets) {
      const uniq = Array.from(new Set(s));
      const m = uniq.filter((id) => submitted.has(id)).length;
      const denom = v.evidence.length + uniq.length;
      const pts = denom > 0 ? Math.min(60, (120 * m) / denom) : 0;
      if (bestSet === null || pts > bestEv) {
        bestEv = pts;
        bestSet = uniq;
        bestMatches = m;
      }
    }

    const total = round2(decPts + bestEv);
    results.push({
      id: tc.id,
      trap_type: tc.trap_type,
      question: tc.question,
      docs_count: tc.documents.length,
      documents: tc.documents,
      expected_decision: tc.expected_decision,
      accepted_evidence_sets: tc.accepted_evidence_sets,
      actual_decision: v.decision,
      actual_evidence: v.evidence,
      actual_keys: v.keys,
      valid: true,
      invalid_reason: null,
      decision_points: decPts,
      evidence_points: round2(bestEv),
      best_expected_set: bestSet,
      matches: bestMatches,
      score: total,
      reason: buildOneLineReason(tc, v.decision, v.evidence, bestSet, null),
    });
  }

  const n = results.length;
  const avg = round2(results.reduce((a, r) => a + r.score, 0) / n);
  const avgDec = round2(results.reduce((a, r) => a + r.decision_points, 0) / n);
  const avgEv = round2(results.reduce((a, r) => a + r.evidence_points, 0) / n);
  const perfect = results.filter((r) => r.score >= 100).length;
  const decOk = results.filter((r) => r.decision_points === 40).length;
  const invalid = results.filter((r) => !r.valid).length;

  console.log(`\n========================================================================`);
  console.log(`FILE: ${rel}  (${n} cases)  ->  AVG: ${avg.toFixed(2)}/100  |  Perfect: ${perfect}/${n}  |  DecOK: ${decOk}/${n}  |  Invalid: ${invalid}`);
  console.log(`========================================================================`);

  const byTrap = new Map<string, CaseScore[]>();
  for (const r of results) {
    const arr = byTrap.get(r.trap_type) ?? [];
    arr.push(r);
    byTrap.set(r.trap_type, arr);
  }
  const rows = [...byTrap.entries()].map(([trap, list]) => {
    const k = list.length;
    return {
      trap,
      n: k,
      perf: list.filter((x) => x.score >= 100).length,
      decOk: list.filter((x) => x.decision_points === 40).length,
      inv: list.filter((x) => !x.valid).length,
      avgDec: round2(list.reduce((a, x) => a + x.decision_points, 0) / k),
      avgEv: round2(list.reduce((a, x) => a + x.evidence_points, 0) / k),
      avg: round2(list.reduce((a, x) => a + x.score, 0) / k),
    };
  });
  rows.sort((a, b) => a.avg - b.avg);

  console.log(`${padRight('trap_type', 28)} ${padLeft('n', 3)} ${padLeft('perf', 5)} ${padLeft('decOK', 6)} ${padLeft('inv', 4)} ${padLeft('avgDec', 7)} ${padLeft('avgEv', 7)} ${padLeft('avg', 7)}`);
  console.log('-'.repeat(73));
  for (const r of rows) {
    console.log(
      `${padRight(r.trap, 28)} ${padLeft(String(r.n), 3)} ${padLeft(String(r.perf), 5)} ${padLeft(String(r.decOk), 6)} ${padLeft(String(r.inv), 4)} ${padLeft(r.avgDec.toFixed(2), 7)} ${padLeft(r.avgEv.toFixed(2), 7)} ${padLeft(r.avg.toFixed(2), 7)}`,
    );
  }
  console.log('-'.repeat(73));
  console.log(
    `${padRight('TOTAL', 28)} ${padLeft(String(n), 3)} ${padLeft(String(perfect), 5)} ${padLeft(String(decOk), 6)} ${padLeft(String(invalid), 4)} ${padLeft(avgDec.toFixed(2), 7)} ${padLeft(avgEv.toFixed(2), 7)} ${padLeft(avg.toFixed(2), 7)}`,
  );

  const under100 = results.filter((r) => r.score < 100);
  console.log(`\nCASES UNDER 100 (${under100.length}/${n}):`);
  for (const r of under100) {
    const expSets = r.accepted_evidence_sets.map((s) => `[${s.join(',')}]`).join(' | ');
    console.log(`\n- ${r.id} (${r.trap_type}) score=${r.score.toFixed(2)} (dec:${r.decision_points} ev:${r.evidence_points.toFixed(2)}) docs=${r.docs_count}`);
    console.log(`  Q: ${r.question}`);
    console.log(`  expected: ${r.expected_decision} ${expSets}`);
    console.log(`  actual:   ${r.actual_decision} [${r.actual_evidence.join(',')}]`);
    console.log(`  reason:   ${r.reason}`);
    for (const d of r.documents) {
      console.log(`    ${d.id}: ${d.text}`);
    }
  }
}

async function main() {
  const port = process.env.PORT ?? '3055';
  const baseUrl = `http://127.0.0.1:${port}`;
  const files = process.argv.slice(2);
  const targets =
    files.length > 0
      ? files.map((f) => path.resolve(f))
      : [
          path.join(__dirname, 'audit-cases.json'),
          path.join(__dirname, 'cases.json'),
          path.join(__dirname, 'holdout.json'),
          path.join(__dirname, 'holdout-dev.json'),
          path.join(__dirname, 'holdout-final.json'),
        ].filter((p) => fs.existsSync(p));

  for (const t of targets) {
    await scoreFile(t, baseUrl);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
