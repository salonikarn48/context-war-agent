import type {
  CriterionEvaluation,
  DecisionResult,
  ExtractedPolicyRule,
  ExtractedStudentFact,
  ResolutionResult,
} from '../types/contextWar.ts';

const FLOAT_EPS = 1e-9;

function compareNumbers(factValue: number, op: ExtractedPolicyRule['op'], ruleValue: number): boolean {
  switch (op) {
    case '>=':
      return factValue + FLOAT_EPS >= ruleValue;
    case '>':
      return factValue > ruleValue + FLOAT_EPS;
    case '<=':
      return factValue <= ruleValue + FLOAT_EPS;
    case '<':
      return factValue + FLOAT_EPS < ruleValue;
    case '==':
      return Math.abs(factValue - ruleValue) <= FLOAT_EPS;
    default:
      return false;
  }
}

/**
 * Derive exact comparison operator, honoring explicit operator first and refining
 * default >= / <= when rawText unambiguously states a strict or negated boundary.
 */
function resolveEffectiveOp(rule: ExtractedPolicyRule): { op: ExtractedPolicyRule['op']; ruleValue: ExtractedPolicyRule['value'] } {
  const raw = (rule.rawText ?? '').toLowerCase();
  let op = rule.op;
  let ruleValue = rule.value;

  if (typeof rule.value === 'number') {
    const hasNotLess = /\b(?:not\s+less\s+than|no\s+less\s+than|not\s+below|no\s+lower\s+than|at\s+least)\b/.test(raw);
    const hasOrEqual = /\bor\s+equal\b|>=|<=/.test(raw);

    if (rule.negated && (rule.key === 'active_backlogs' || rule.key === 'history_backlogs')) {
      return { op: '<=', ruleValue: 0 };
    }
    if (
      (rule.key === 'active_backlogs' || rule.key === 'history_backlogs') &&
      /\b(?:not\s+allowed|not\s+permitted|disallowed|prohibited)\b/.test(raw)
    ) {
      return { op: '<=', ruleValue: 0 };
    }

    if (op === '>=') {
      if (!hasNotLess && !hasOrEqual) {
        if (/\b(?:strictly\s+above|strictly\s+greater\s+than|strictly\s+more\s+than|more\s+than|greater\s+than)\b/.test(raw)) {
          op = '>';
        }
      }
    } else if (op === '<=') {
      if (!hasOrEqual && !/\b(?:at\s+most|no\s+more\s+than|not\s+more\s+than|not\s+exceed)\b/.test(raw)) {
        if (/\b(?:strictly\s+below|strictly\s+less\s+than|less\s+than|fewer\s+than)\b/.test(raw)) {
          op = '<';
        }
      }
    } else if (op === '==' && (rule.key === 'active_backlogs' || rule.key === 'history_backlogs') && rule.value === 0) {
      op = '<=';
    }
  }

  return { op, ruleValue };
}

function normalizeBranchCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9&\s]/g, '').replace(/\s+/g, ' ');
  if (/^(?:CSE|CS|COMPUTER SCIENCE(?: AND ENGINEERING)?|COMP(?:UTER)?\s+SCI(?:ENCE)?)$/.test(cleaned)) return 'CSE';
  if (/^(?:ECE|ELECTRONICS(?: AND COMMUNICATION(?: ENGINEERING)?)?)$/.test(cleaned)) return 'ECE';
  if (/^(?:EEE|EE|ELECTRICAL(?: AND ELECTRONICS(?: ENGINEERING)?)?)$/.test(cleaned)) return 'EEE';
  if (/^(?:MECH|ME|MECHANICAL(?: ENGINEERING)?)$/.test(cleaned)) return 'MECH';
  if (/^(?:IT|INFORMATION TECH(?:NOLOGY)?)$/.test(cleaned)) return 'IT';
  if (/^(?:CIVIL|CE|CIVIL ENGINEERING)$/.test(cleaned)) return 'CIVIL';
  if (/^(?:CHEM|CH|CHEMICAL(?: ENGINEERING)?)$/.test(cleaned)) return 'CHEM';
  return cleaned;
}

function evaluateRule(rule: ExtractedPolicyRule, fact: ExtractedStudentFact): boolean {
  if ((rule.op === 'in' || rule.notIn) && Array.isArray(rule.value)) {
    const allowed = rule.value.map((v) => normalizeBranchCode(String(v)));
    const studentVal = normalizeBranchCode(String(fact.value));
    const member = allowed.includes(studentVal);
    return rule.notIn || rule.negated ? !member : member;
  }

  const { op, ruleValue } = resolveEffectiveOp(rule);
  if (typeof ruleValue === 'number' && typeof fact.value === 'number') {
    return compareNumbers(fact.value, op, ruleValue);
  }

  if (rule.key === 'branch') {
    const eq = normalizeBranchCode(String(fact.value)) === normalizeBranchCode(String(ruleValue));
    return rule.notIn || rule.negated ? !eq : eq;
  }

  if (rule.key === 'certification') {
    const req = String(ruleValue).trim().toUpperCase();
    const got = String(fact.value).trim().toUpperCase();
    if (!got || got === 'NONE' || got.startsWith('NOT_')) return false;
    if (req === 'REQUIRED') return true;
    return got === req;
  }

  if (rule.key === 'deadline') {
    const ruleMs = Date.parse(String(ruleValue));
    const factMs = Date.parse(String(fact.value));
    if (Number.isNaN(ruleMs) || Number.isNaN(factMs)) return false;
    if (op === '<') return factMs < ruleMs;
    if (op === '>') return factMs > ruleMs;
    if (op === '>=') return factMs >= ruleMs;
    if (op === '==') return factMs === ruleMs;
    return factMs <= ruleMs;
  }

  return String(fact.value).toUpperCase() === String(ruleValue).toUpperCase();
}

function convertFactForRule(
  rule: ExtractedPolicyRule,
  fact: ExtractedStudentFact,
): { value: number; convertedFrom: string } | { ambiguous: string } | null {
  if (typeof rule.value !== 'number' || typeof fact.value !== 'number') {
    return null;
  }

  // Same criterion: CGPA vs CGPA scale check
  if (rule.key === 'cgpa' && fact.key === 'cgpa') {
    if (!rule.scale && !fact.scale) {
      return { value: fact.value, convertedFrom: '' };
    }
    if (rule.scale === fact.scale) {
      return { value: fact.value, convertedFrom: '' };
    }
    // Both scales explicitly stated
    if (rule.scale === '10' && fact.scale === '4') {
      return { value: (fact.value / 4) * 10, convertedFrom: `${fact.value}/4 -> ${((fact.value / 4) * 10).toFixed(2)}/10` };
    }
    if (rule.scale === '4' && fact.scale === '10') {
      return { value: (fact.value / 10) * 4, convertedFrom: `${fact.value}/10 -> ${((fact.value / 10) * 4).toFixed(2)}/4` };
    }
    // One explicitly says 4-point scale while the other omits scale -> ambiguous
    if (rule.scale === '4' || fact.scale === '4') {
      return { ambiguous: `Ambiguous CGPA scale (policy: ${rule.scale ?? 'unstated'}, student: ${fact.scale ?? 'unstated'})` };
    }
    return { value: fact.value, convertedFrom: '' };
  }

  // Cross-criterion: Policy percentage vs student CGPA (explicit scale required)
  if (rule.key === 'percentage' && fact.key === 'cgpa') {
    if (fact.scale === '10') {
      return { value: fact.value * 10, convertedFrom: `${fact.value}/10 -> ${(fact.value * 10).toFixed(1)}%` };
    }
    if (fact.scale === '4') {
      return { value: (fact.value / 4) * 100, convertedFrom: `${fact.value}/4 -> ${((fact.value / 4) * 100).toFixed(1)}%` };
    }
    return { ambiguous: 'Student CGPA scale is unstated; cannot convert to percentage' };
  }

  // Cross-criterion: Policy CGPA vs student percentage (explicit scale required)
  if (rule.key === 'cgpa' && fact.key === 'percentage') {
    if (rule.scale === '10') {
      return { value: fact.value / 10, convertedFrom: `${fact.value}% -> ${(fact.value / 10).toFixed(2)}/10` };
    }
    if (rule.scale === '4') {
      return { value: (fact.value / 100) * 4, convertedFrom: `${fact.value}% -> ${((fact.value / 100) * 4).toFixed(2)}/4` };
    }
    return { ambiguous: 'Policy CGPA scale is unstated; cannot convert from percentage' };
  }

  return { value: fact.value, convertedFrom: '' };
}

const BRANCH_TOKEN_RE = /(?:CSE|CS|ECE|EEE|EE|MECH|ME|IT|CIVIL|CE|CHEM|CH|COMPUTER SCIENCE|ELECTRONICS|ELECTRICAL|MECHANICAL|INFORMATION TECHNOLOGY|CHEMICAL)/gi;

function extractBranchList(text: string): string[] {
  const found = text.match(BRANCH_TOKEN_RE);
  if (!found) return [];
  return Array.from(new Set(found.map((b) => normalizeBranchCode(b))));
}

function getBranchConditions(rule: ExtractedPolicyRule): {
  onlyFor: string[] | null;
  exempt: string[];
} {
  let onlyFor: string[] | null = null;
  const exemptSet = new Set<string>(
    (rule.exemptBranches ?? []).map((b) => normalizeBranchCode(b)),
  );

  // Structured appliesTo metadata from LLM/resolver
  if (rule.appliesTo) {
    if (Array.isArray(rule.appliesTo)) {
      const normList = rule.appliesTo.map((b) => normalizeBranchCode(b)).filter(Boolean);
      if (normList.length > 0) onlyFor = normList;
    } else if (typeof rule.appliesTo === 'string' && rule.appliesTo.trim().toLowerCase() !== 'all') {
      const parsed = extractBranchList(rule.appliesTo);
      if (parsed.length > 0) onlyFor = parsed;
    }
  }

  // General exception clauses in rawText (e.g., "except for ECE", "waived for MECH", "unless CSE", "only for CSE/IT")
  const raw = rule.rawText ?? '';
  const exceptMatches = raw.matchAll(/\b(?:except(?:\s+for)?|waived\s+for|exempt(?:ed)?\s+for|unless(?:\s+branch\s+is)?)\s+([^.;\n]+)/gi);
  for (const m of exceptMatches) {
    for (const b of extractBranchList(m[1])) {
      exemptSet.add(b);
    }
  }

  if (!onlyFor) {
    const onlyMatch = raw.match(/\b(?:applies\s+only\s+to|only\s+for|applicable\s+only\s+to|applicable\s+to)\s+([^.;\n]+)/i);
    if (onlyMatch) {
      const parsed = extractBranchList(onlyMatch[1]);
      if (parsed.length > 0) onlyFor = parsed;
    }
  }

  return { onlyFor, exempt: Array.from(exemptSet) };
}

export function decideCase(resolution: ResolutionResult): DecisionResult {
  const evaluations: CriterionEvaluation[] = [];

  // Map conflicts by criterion key for quick lookup
  const policyConflictByKey = new Map(
    resolution.conflicts.filter((c) => c.scope === 'policy').map((c) => [c.key, c]),
  );
  const studentConflictByKey = new Map(
    resolution.conflicts.filter((c) => c.scope === 'student').map((c) => [c.key, c]),
  );

  const studentBranchFact = resolution.resolvedFacts.get('branch');
  const studentBranchConflict = studentConflictByKey.get('branch');
  const studentBranch =
    !studentBranchConflict && studentBranchFact
      ? normalizeBranchCode(String(studentBranchFact.value))
      : null;

  for (const [key, rule] of resolution.resolvedRules.entries()) {
    if (key === 'unparsed_requirement') {
      evaluations.push({
        key,
        status: 'missing',
        rule,
        policyDocIds: [rule.docId],
        factDocIds: [],
        reason: `Policy contains an unparsed requirement: ${rule.rawText}`,
      });
      continue;
    }

    // Check branch-scoped applicability & exceptions ("only for <branch>", "except for <branch>", "waived for <branch>", "unless <branch>")
    const { onlyFor, exempt } = getBranchConditions(rule);

    if (onlyFor && onlyFor.length > 0) {
      if (studentBranchConflict) {
        evaluations.push({
          key,
          status: 'conflict',
          rule,
          policyDocIds: [rule.docId],
          factDocIds: studentBranchConflict.docIds,
          reason: `Conflicting branch records for conditional criterion ${key}`,
        });
        continue;
      }
      if (!studentBranch) {
        evaluations.push({
          key,
          status: 'missing',
          rule,
          policyDocIds: [rule.docId],
          factDocIds: [],
          reason: `Student branch is unknown; cannot determine if ${key} criterion applies`,
        });
        continue;
      }
      if (!onlyFor.includes(studentBranch)) {
        // Criterion does not apply to this student's branch.
        evaluations.push({
          key,
          status: 'met',
          rule,
          fact: studentBranchFact,
          policyDocIds: [rule.docId],
          factDocIds: studentBranchFact ? [studentBranchFact.docId] : [],
          reason: `${key} applies only to ${onlyFor.join(', ')}; not applicable to ${studentBranch}`,
        });
        continue;
      }
    }

    if (rule.branchOverride && studentBranch && rule.branchOverride.branches.includes(studentBranch)) {
      // Evaluate against the branch-specific alternate threshold instead of waiving completely.
      const effectiveRule: ExtractedPolicyRule = {
        ...rule,
        op: rule.branchOverride.op,
        value: rule.branchOverride.value,
      };
      const studentConflict = studentConflictByKey.get(key);
      if (studentConflict) {
        evaluations.push({
          key,
          status: 'conflict',
          rule: effectiveRule,
          policyDocIds: [rule.docId],
          factDocIds: studentConflict.docIds,
          reason: studentConflict.reason,
        });
        continue;
      }
      let fact = resolution.resolvedFacts.get(key);
      if (!fact && key === 'percentage') fact = resolution.resolvedFacts.get('cgpa');
      else if (!fact && key === 'cgpa') fact = resolution.resolvedFacts.get('percentage');
      if (!fact) {
        evaluations.push({
          key,
          status: 'missing',
          rule: effectiveRule,
          policyDocIds: [rule.docId],
          factDocIds: [],
          reason: `Missing authoritative student record for ${key}`,
        });
        continue;
      }
      const conversion = convertFactForRule(effectiveRule, fact);
      if (conversion && 'ambiguous' in conversion) {
        evaluations.push({
          key,
          status: 'missing',
          rule: effectiveRule,
          fact,
          policyDocIds: [rule.docId],
          factDocIds: [fact.docId],
          reason: conversion.ambiguous,
        });
        continue;
      }
      const met =
        conversion && typeof effectiveRule.value === 'number'
          ? compareNumbers(conversion.value, effectiveRule.op, effectiveRule.value)
          : evaluateRule(effectiveRule, fact);
      const displayVal = conversion?.convertedFrom ? conversion.convertedFrom : String(fact.value);
      evaluations.push({
        key,
        status: met ? 'met' : 'not_met',
        rule: effectiveRule,
        fact,
        policyDocIds: [rule.docId],
        factDocIds: [fact.docId],
        reason: met
          ? `${key} (${studentBranch} override): ${displayVal} satisfies ${effectiveRule.op} ${String(effectiveRule.value)}`
          : `${key} (${studentBranch} override): ${displayVal} violates ${effectiveRule.op} ${String(effectiveRule.value)}`,
      });
      continue;
    }

    if (exempt.length > 0 && studentBranch && exempt.includes(studentBranch)) {
      // Criterion is waived/exempt for this student's branch.
      evaluations.push({
        key,
        status: 'met',
        rule,
        fact: studentBranchFact,
        policyDocIds: [rule.docId],
        factDocIds: studentBranchFact ? [studentBranchFact.docId] : [],
        reason: `${key} is waived/exempt for ${studentBranch}`,
      });
      continue;
    }

    const studentConflict = studentConflictByKey.get(key);
    if (studentConflict) {
      evaluations.push({
        key,
        status: 'conflict',
        rule,
        policyDocIds: [rule.docId],
        factDocIds: studentConflict.docIds,
        reason: studentConflict.reason,
      });
      continue;
    }

    let fact = resolution.resolvedFacts.get(key);
    // Cross-scale fallback: percentage policy <-> CGPA fact, or CGPA policy <-> percentage fact
    if (!fact && key === 'percentage') {
      fact = resolution.resolvedFacts.get('cgpa');
    } else if (!fact && key === 'cgpa') {
      fact = resolution.resolvedFacts.get('percentage');
    }

    if (!fact) {
      evaluations.push({
        key,
        status: 'missing',
        rule,
        policyDocIds: [rule.docId],
        factDocIds: [],
        reason: `Missing authoritative student record for ${key}`,
      });
      continue;
    }

    const conversion = convertFactForRule(rule, fact);
    if (conversion && 'ambiguous' in conversion) {
      evaluations.push({
        key,
        status: 'missing',
        rule,
        fact,
        policyDocIds: [rule.docId],
        factDocIds: [fact.docId],
        reason: conversion.ambiguous,
      });
      continue;
    }

    const { op: effectiveOp, ruleValue: effectiveRuleValue } = resolveEffectiveOp(rule);
    const met =
      conversion && typeof effectiveRuleValue === 'number'
        ? compareNumbers(conversion.value, effectiveOp, effectiveRuleValue)
        : evaluateRule(rule, fact);
    const displayVal = conversion?.convertedFrom ? conversion.convertedFrom : String(fact.value);

    // If criterion has a branch exemption ("except for <branch>") and student's branch is unknown:
    // - If student already passes without waiver -> met (branch does not change outcome).
    // - If student fails -> branch decides outcome -> missing (insufficient_info).
    if (exempt.length > 0 && !studentBranch && !met) {
      evaluations.push({
        key,
        status: studentBranchConflict ? 'conflict' : 'missing',
        rule,
        fact,
        policyDocIds: [rule.docId],
        factDocIds: studentBranchConflict ? studentBranchConflict.docIds : [fact.docId],
        reason: `Student branch is unknown; cannot determine if ${exempt.join(', ')} waiver applies to ${key}`,
      });
      continue;
    }

    const opLabel = rule.notIn ? 'not_in' : effectiveOp;
    evaluations.push({
      key,
      status: met ? 'met' : 'not_met',
      rule,
      fact,
      policyDocIds: [rule.docId],
      factDocIds: [fact.docId],
      reason: met
        ? `${key}: ${displayVal} satisfies ${opLabel} ${String(effectiveRuleValue)}`
        : `${key}: ${displayVal} violates ${opLabel} ${String(effectiveRuleValue)}`,
    });
  }

  // Decide order (Fix 3):
  // 1. Any criterion proven failed by a live official record -> ineligible,
  //    even if other facts are missing or conflicting.
  const disqualifier = evaluations.find((e) => e.status === 'not_met');
  if (disqualifier) {
    return {
      decision: 'ineligible',
      evaluations,
      conflicts: resolution.conflicts,
      reason: disqualifier.reason,
    };
  }

  // 2. Missing policy / policy conflict / missing facts / student conflicts -> insufficient_info.
  if (resolution.resolvedRules.size === 0 || policyConflictByKey.size > 0) {
    return {
      decision: 'insufficient_info',
      evaluations,
      conflicts: resolution.conflicts,
      reason:
        policyConflictByKey.size > 0
          ? 'Conflicting authoritative policy rules'
          : 'No authoritative policy criteria found',
    };
  }

  const unresolved = evaluations.find((e) => e.status === 'missing' || e.status === 'conflict');
  if (unresolved) {
    return {
      decision: 'insufficient_info',
      evaluations,
      conflicts: resolution.conflicts,
      reason: unresolved.reason,
    };
  }

  // 3. Otherwise all applicable criteria are proven met -> eligible.
  return {
    decision: 'eligible',
    evaluations,
    conflicts: resolution.conflicts,
    reason: 'All authoritative criteria are proven met',
  };
}
