import type {
  ConflictRecord,
  CriterionKey,
  ExtractedPolicyRule,
  ExtractedStudentFact,
  ExtractionResult,
  FieldValue,
  IgnoredRecord,
  ResolutionResult,
  ResolverConflict,
  ResolverOutput,
  StructuredRecord,
} from '../types/contextWar.ts';

export interface ResolveOptions {
  targetDrive?: string | null;
  targetStudent?: string | null;
  asOfDate?: string | null;
}

function norm(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function valuesEqual(a: FieldValue | null, b: FieldValue | null): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return [...a].sort().join(',') === [...b].sort().join(',');
  }
  return false;
}

function parseDateMs(date: string | null | undefined): number | null {
  if (!date) return null;
  const trimmed = date.trim();
  if (!trimmed) return null;
  // Normalize date-only strings like "2026-03-01" or "1 March 2026" to UTC midnight
  // to avoid local timezone drift across day boundaries.
  const isoDateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    return Date.UTC(
      Number.parseInt(isoDateOnly[1], 10),
      Number.parseInt(isoDateOnly[2], 10) - 1,
      Number.parseInt(isoDateOnly[3], 10),
    );
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  const d = new Date(parsed);
  if (!/T|\d{2}:\d{2}/.test(trimmed)) {
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }
  return parsed;
}

function groupKey(subject: string | null, field: string): string {
  return `${norm(subject)}::${norm(field)}`;
}

function recordKey(rec: StructuredRecord): string {
  return `${rec.id}::${norm(rec.subject)}::${norm(rec.field)}`;
}

function mapFieldToCriterion(field: string): CriterionKey | null {
  switch (norm(field)) {
    case 'cgpa':
    case 'min_cgpa':
      return 'cgpa';
    case 'active_backlogs':
    case 'max_backlogs':
      return 'active_backlogs';
    case 'history_backlogs':
    case 'max_history_backlogs':
      return 'history_backlogs';
    case 'percentage':
    case 'min_percentage':
      return 'percentage';
    case 'tenth_percentage':
    case 'min_tenth_percentage':
      return 'tenth_percentage';
    case 'twelfth_percentage':
    case 'min_twelfth_percentage':
      return 'twelfth_percentage';
    case 'attendance':
    case 'min_attendance':
      return 'attendance';
    case 'graduation_year':
      return 'graduation_year';
    case 'branch':
    case 'allowed_branches':
      return 'branch';
    case 'internship':
    case 'internship_required':
      return 'internship';
    case 'certification':
    case 'certification_required':
      return 'certification';
    case 'deadline':
    case 'registration_deadline':
      return 'deadline';
    case 'unparsed_requirement':
      return 'unparsed_requirement';
    default:
      return null;
  }
}

function isPolicyLike(rec: StructuredRecord): boolean {
  return (
    rec.kind === 'policy' ||
    rec.field.startsWith('min_') ||
    rec.field.startsWith('max_') ||
    rec.field === 'allowed_branches'
  );
}

function addIgnoredOnce(
  ignored: IgnoredRecord[],
  ignoredSet: Set<string>,
  key: string,
  id: string,
  reason: string,
): void {
  if (ignoredSet.has(key)) return;
  ignoredSet.add(key);
  ignored.push({ id, reason });
}

/**
 * Milestone 2 Resolver.
 * Applies authority, draft-vs-final, date ordering, correction chains (cycle-safe),
 * subject/field matching, different-drive filtering, and conflict detection.
 */
export function resolveRecords(
  records: StructuredRecord[],
  options: ResolveOptions = {},
): ResolverOutput {
  const ignored: IgnoredRecord[] = [];
  const ignoredRecordKeys = new Set<string>();
  const conflicts: ResolverConflict[] = [];
  const targetDriveNorm = norm(options.targetDrive);

  // Rule 4 (Unofficial) & Rule 5 (Different Drive)
  const officialPool: StructuredRecord[] = [];
  for (const rec of records) {
    const rKey = recordKey(rec);

    if (rec.authority === 'unofficial') {
      const reason = rec.replaces
        ? `unofficial source cannot replace official record ${rec.replaces}`
        : 'unofficial source (not treated as fact)';
      addIgnoredOnce(ignored, ignoredRecordKeys, rKey, rec.id, reason);
      continue;
    }

    if (rec.kind === 'noise') {
      addIgnoredOnce(ignored, ignoredRecordKeys, rKey, rec.id, 'noise record (not a fact or policy)');
      continue;
    }

    if (
      targetDriveNorm &&
      isPolicyLike(rec) &&
      rec.subject !== null &&
      norm(rec.subject) !== targetDriveNorm
    ) {
      addIgnoredOnce(
        ignored,
        ignoredRecordKeys,
        rKey,
        rec.id,
        `policy is for different drive (${rec.subject}), not ${options.targetDrive}`,
      );
      continue;
    }

    officialPool.push(rec);
  }

  // Index official records by ID for correction target lookup.
  const officialById = new Map<string, StructuredRecord[]>();
  for (const rec of officialPool) {
    const idNorm = norm(rec.id);
    const list = officialById.get(idNorm) ?? [];
    list.push(rec);
    officialById.set(idNorm, list);
  }

  // Rules 2 & 3: Build valid replacement edges (same subject AND same field only).
  // replacedBy maps target recordKey -> list of valid replacing records.
  // replacesEdge maps replacer recordKey -> target recordKey.
  const replacedBy = new Map<string, StructuredRecord[]>();
  const replacesEdge = new Map<string, string>();
  const recordByKey = new Map<string, StructuredRecord>();
  for (const rec of officialPool) {
    recordByKey.set(recordKey(rec), rec);
  }

  const invalidCorrectionKeys = new Set<string>();
  const indexByKey = new Map<string, number>();
  officialPool.forEach((rec, idx) => {
    indexByKey.set(recordKey(rec), idx);
  });

  for (const rec of officialPool) {
    if (rec.kind !== 'correction') continue;

    const rKey = recordKey(rec);
    const recIdx = indexByKey.get(rKey) ?? 0;

    // Rule 5: An explicit target ID ALWAYS takes priority over implicit fallback.
    if (rec.replaces) {
      const targetIdNorm = norm(rec.replaces);
      const targets = officialById.get(targetIdNorm);
      if (!targets || targets.length === 0) {
        // Target record missing or already filtered out (e.g., unofficial / different drive).
        continue;
      }

      // Whole-document policy withdrawal/expiry: when a withdrawal/expiry notice targets a doc ID
      // with generic field ("policy"/"unknown") or null value, withdraw all matching policy records of that doc.
      const isWholePolicyWithdrawal =
        (rec.status_label === 'withdrawn' || rec.status_label === 'expired') &&
        (norm(rec.field) === 'policy' || norm(rec.field) === 'unknown' || rec.value === null);

      if (isWholePolicyWithdrawal) {
        const matchingTargets = targets.filter(
          (t) =>
            isPolicyLike(t) &&
            (rec.subject === null || norm(t.subject) === norm(rec.subject)),
        );
        if (matchingTargets.length > 0) {
          for (const t of matchingTargets) {
            const tKey = recordKey(t);
            const list = replacedBy.get(tKey) ?? [];
            list.push(rec);
            replacedBy.set(tKey, list);
          }
          continue;
        }
      }

      // Rule 3: Must match BOTH subject and field exactly (case-insensitive).
      const exactTarget = targets.find(
        (t) => norm(t.subject) === norm(rec.subject) && norm(t.field) === norm(rec.field),
      );

      if (!exactTarget) {
        const sample = targets[0];
        invalidCorrectionKeys.add(rKey);
        const reason =
          norm(sample.subject) !== norm(rec.subject)
            ? `correction subject (${rec.subject ?? 'unknown'}) does not match target ${sample.id} subject (${sample.subject ?? 'unknown'})`
            : `correction field (${rec.field}) does not match target ${sample.id} field (${sample.field})`;
        addIgnoredOnce(ignored, ignoredRecordKeys, rKey, rec.id, reason);
        continue;
      }

      const tKey = recordKey(exactTarget);
      replacesEdge.set(rKey, tKey);
      const list = replacedBy.get(tKey) ?? [];
      list.push(rec);
      replacedBy.set(tKey, list);
      continue;
    }

    // Rule 4 (fallback): No explicit target ID -> link to the most recent earlier official record
    // with the same subject and same field.
    const earlierMatches = officialPool.filter((t, tIdx) => {
      if (tIdx >= recIdx) return false;
      if (norm(t.id) === norm(rec.id)) return false;
      return norm(t.subject) === norm(rec.subject) && norm(t.field) === norm(rec.field);
    });

    if (earlierMatches.length === 0) continue;

    // Prefer latest dated record if dates exist; otherwise take the closest earlier index.
    let bestTarget = earlierMatches[earlierMatches.length - 1];
    let bestDateMs = parseDateMs(bestTarget.date);
    for (const candidate of earlierMatches) {
      const candidateMs = parseDateMs(candidate.date);
      if (candidateMs !== null && (bestDateMs === null || candidateMs > bestDateMs)) {
        bestTarget = candidate;
        bestDateMs = candidateMs;
      }
    }

    const tKey = recordKey(bestTarget);
    replacesEdge.set(rKey, tKey);
    const list = replacedBy.get(tKey) ?? [];
    list.push(rec);
    replacedBy.set(tKey, list);
  }

  // Cycle detection: never loop forever if D5 corrects D6 and D6 corrects D5.
  const cyclicKeys = new Set<string>();
  const visitState = new Map<string, 'visiting' | 'done'>();

  for (const startKey of replacesEdge.keys()) {
    if (visitState.get(startKey) === 'done') continue;

    const path: string[] = [];
    const pathIndex = new Map<string, number>();
    let curr: string | undefined = startKey;

    while (curr !== undefined) {
      const state = visitState.get(curr);
      if (state === 'done') break;

      if (state === 'visiting') {
        const cycleStart = pathIndex.get(curr) ?? 0;
        for (let i = cycleStart; i < path.length; i++) {
          cyclicKeys.add(path[i]);
        }
        break;
      }

      visitState.set(curr, 'visiting');
      pathIndex.set(curr, path.length);
      path.push(curr);

      curr = replacesEdge.get(curr);
    }

    for (const node of path) {
      visitState.set(node, 'done');
    }
  }

  // Report cyclic correction groups in conflicts and exclude them from live/suppression.
  const cyclicByGroup = new Map<string, StructuredRecord[]>();
  for (const cKey of cyclicKeys) {
    const rec = recordByKey.get(cKey);
    if (!rec) continue;
    const gKey = groupKey(rec.subject, rec.field);
    const list = cyclicByGroup.get(gKey) ?? [];
    list.push(rec);
    cyclicByGroup.set(gKey, list);
    addIgnoredOnce(ignored, ignoredRecordKeys, cKey, rec.id, 'cyclic correction detected');
  }

  for (const group of cyclicByGroup.values()) {
    conflicts.push({
      subject: group[0].subject ?? 'unknown',
      field: group[0].field,
      ids: Array.from(new Set(group.map((r) => r.id))),
    });
  }

  // Follow valid acyclic chains to find superseded records and the latest head ID.
  function findChainHeadId(targetKey: string): string {
    const visited = new Set<string>([targetKey]);
    let headKey = targetKey;
    while (true) {
      const replacers = (replacedBy.get(headKey) ?? []).filter(
        (r) => !cyclicKeys.has(recordKey(r)) && !invalidCorrectionKeys.has(recordKey(r)),
      );
      if (replacers.length === 0) break;
      const next = replacers[replacers.length - 1];
      const nextKey = recordKey(next);
      if (visited.has(nextKey)) break;
      visited.add(nextKey);
      headKey = nextKey;
    }
    return recordByKey.get(headKey)?.id ?? targetKey;
  }

  const supersededDocIds = new Set<string>();
  const afterChains: StructuredRecord[] = [];
  for (const rec of officialPool) {
    const rKey = recordKey(rec);
    if (invalidCorrectionKeys.has(rKey) || cyclicKeys.has(rKey)) {
      continue;
    }

    const validReplacers = (replacedBy.get(rKey) ?? []).filter(
      (r) => !cyclicKeys.has(recordKey(r)) && !invalidCorrectionKeys.has(recordKey(r)),
    );

    if (validReplacers.length > 0) {
      supersededDocIds.add(norm(rec.id));
      const headId = findChainHeadId(rKey);
      addIgnoredOnce(
        ignored,
        ignoredRecordKeys,
        rKey,
        rec.id,
        `superseded by correction ${headId}`,
      );
      continue;
    }

    if (rec.status_label === 'withdrawn' || rec.status_label === 'expired') {
      supersededDocIds.add(norm(rec.id));
      addIgnoredOnce(
        ignored,
        ignoredRecordKeys,
        rKey,
        rec.id,
        `policy status is ${rec.status_label}`,
      );
      continue;
    }

    afterChains.push(rec);
  }

  // Group remaining records by (subject, field) for Rule 1 (Draft vs Final + Dates)
  // and Rule 6 (Equal-Authority Conflicts).
  const groups = new Map<string, StructuredRecord[]>();
  for (const rec of afterChains) {
    const gKey = groupKey(rec.subject, rec.field);
    const list = groups.get(gKey) ?? [];
    list.push(rec);
    groups.set(gKey, list);
  }

  const asOfMs = parseDateMs(options.asOfDate);
  const nowDayMs = (() => {
    const now = new Date();
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  })();

  const live: StructuredRecord[] = [];

  for (const group of groups.values()) {
    const hasPolicyRecord = group.some((r) => r.kind === 'policy' || r.status_label !== 'unknown');
    let workingGroup = group;

    // Effective-date validity window check for policy records.
    if (hasPolicyRecord && group.some((r) => r.effectiveFrom || r.validUntil)) {
      const refMs = asOfMs ?? nowDayMs;
      const active: StructuredRecord[] = [];
      for (const rec of group) {
        if (!rec.effectiveFrom && !rec.validUntil) {
          active.push(rec);
          continue;
        }
        const fromMs = parseDateMs(rec.effectiveFrom);
        const untilMs = parseDateMs(rec.validUntil);
        if (fromMs !== null && refMs < fromMs) {
          addIgnoredOnce(
            ignored,
            ignoredRecordKeys,
            recordKey(rec),
            rec.id,
            `policy not yet effective until ${rec.effectiveFrom}`,
          );
          continue;
        }
        if (untilMs !== null && refMs > untilMs) {
          addIgnoredOnce(
            ignored,
            ignoredRecordKeys,
            recordKey(rec),
            rec.id,
            `policy expired on ${rec.validUntil}`,
          );
          continue;
        }
        active.push(rec);
      }

      if (active.length === 0) {
        continue;
      }

      // If multiple policies have started and no explicit asOfDate was given,
      // prefer the one with the latest effectiveFrom date.
      if (asOfMs === null && active.length > 1 && active.every((r) => parseDateMs(r.effectiveFrom) !== null)) {
        const maxFrom = Math.max(...active.map((r) => parseDateMs(r.effectiveFrom) as number));
        const latestActive = active.filter((r) => parseDateMs(r.effectiveFrom) === maxFrom);
        for (const older of active) {
          if (parseDateMs(older.effectiveFrom) !== maxFrom) {
            addIgnoredOnce(
              ignored,
              ignoredRecordKeys,
              recordKey(older),
              older.id,
              `superseded by policy ${latestActive[0].id} effective ${latestActive[0].effectiveFrom}`,
            );
          }
        }
        workingGroup = latestActive;
      } else {
        workingGroup = active;
      }
    }

    if (workingGroup.length === 1) {
      const only = workingGroup[0];
      if (hasPolicyRecord && only.status_label === 'draft') {
        addIgnoredOnce(
          ignored,
          ignoredRecordKeys,
          recordKey(only),
          only.id,
          'draft policy cannot be used without an approved final policy',
        );
        continue;
      }
      live.push(only);
      continue;
    }

    let candidates = workingGroup;

    // Rule 1: Draft vs Final (plus date ordering among non-drafts)
    if (hasPolicyRecord) {
      const nonDrafts = workingGroup.filter((r) => r.status_label !== 'draft');
      const drafts = workingGroup.filter((r) => r.status_label === 'draft');

      if (nonDrafts.length === 0 && drafts.length > 0) {
        for (const draft of drafts) {
          addIgnoredOnce(
            ignored,
            ignoredRecordKeys,
            recordKey(draft),
            draft.id,
            'draft policy cannot be used without an approved final policy',
          );
        }
        continue;
      }

      if (nonDrafts.length > 0 && drafts.length > 0) {
        const winnerRef = nonDrafts[0];
        const winnerDateMs = parseDateMs(winnerRef.date);

        for (const draft of drafts) {
          const draftDateMs = parseDateMs(draft.date);
          const isNewerDraft =
            draftDateMs !== null && winnerDateMs !== null && draftDateMs > winnerDateMs;
          const reason = isNewerDraft
            ? `draft policy dated later than final policy ${winnerRef.id}; final still stands`
            : `superseded by final policy ${winnerRef.id}`;
          addIgnoredOnce(ignored, ignoredRecordKeys, recordKey(draft), draft.id, reason);
        }

        candidates = nonDrafts;
      }

      // If multiple non-draft policies (or multiple drafts) remain and ALL have parseable dates,
      // the strictly latest date wins (unless they are differentiated by explicit effectiveFrom/validUntil).
      if (candidates.length > 1) {
        const dated = candidates.map((rec) => ({
          rec,
          ms: parseDateMs(rec.effectiveFrom ?? rec.date),
        }));
        const allDated = dated.every((item) => item.ms !== null);
        if (allDated) {
          const maxMs = Math.max(...dated.map((item) => item.ms as number));
          const latest = dated.filter((item) => item.ms === maxMs).map((item) => item.rec);
          const older = dated.filter((item) => (item.ms as number) < maxMs).map((item) => item.rec);
          if (latest.length > 0 && older.length > 0) {
            const winnerRef = latest[0];
            for (const old of older) {
              addIgnoredOnce(
                ignored,
                ignoredRecordKeys,
                recordKey(old),
                old.id,
                `superseded by newer policy ${winnerRef.id}${winnerRef.date ? ` (${winnerRef.date})` : ''}`,
              );
            }
            candidates = latest;
          }
        }
      }
    }

    if (candidates.length === 1) {
      live.push(candidates[0]);
      continue;
    }

    // Rule 6: Equal-authority check. If all remaining records agree on value, keep one;
    // otherwise report them in conflicts without picking a winner.
    const first = candidates[0];
    const allAgree = candidates.every((r) => valuesEqual(r.value, first.value));

    if (allAgree) {
      // Prefer a record from a document with no superseded fields (and corrections over base records)
      // so an untouched field from a partially superseded doc does not shadow a clean corroborating doc.
      const isClean = (r: StructuredRecord): boolean => !supersededDocIds.has(norm(r.id));
      const preferred =
        candidates.find((r) => isClean(r) && r.kind === 'correction') ??
        candidates.find(isClean) ??
        candidates.find((r) => r.kind === 'correction') ??
        candidates[0];
      live.push(preferred);
      for (const candidate of candidates) {
        if (candidate === preferred) continue;
        addIgnoredOnce(
          ignored,
          ignoredRecordKeys,
          recordKey(candidate),
          candidate.id,
          `duplicate record matching ${preferred.id}`,
        );
      }
    } else {
      conflicts.push({
        subject: first.subject ?? 'unknown',
        field: first.field,
        ids: Array.from(new Set(candidates.map((r) => r.id))),
      });
    }
  }

  return { live, ignored, conflicts };
}

/**
 * Pipeline adapter bridging Milestone 2's resolveRecords output
 * into the existing ResolutionResult interface used by decide/evidence.
 */

/** Same person if one name's tokens are a subset of the other's ("Asha" ~ "Asha Rao"; "Zoya Ali" != "Zoya Khan"). */
function sameStudentName(a: string, b: string): boolean {
  const ta = a.toLowerCase().split(/\s+/).filter(Boolean);
  const tb = b.toLowerCase().split(/\s+/).filter(Boolean);
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  return small.every((t) => big.includes(t));
}

export function resolveCase(extraction: ExtractionResult): ResolutionResult {
  const rawResolverOutput = resolveRecords(extraction.records, {
    targetDrive: extraction.question.companyName,
    targetStudent: extraction.question.studentName,
    asOfDate: extraction.question.asOfDate ?? null,
  });

  // Student records about a different person (e.g. "Zoya Ali" when asked about "Zoya Khan")
  // must never be used as facts for the target student.
  const targetStudent = extraction.question.studentName;
  const wrongStudent = (rec: StructuredRecord): boolean =>
    !!targetStudent &&
    !isPolicyLike(rec) &&
    !!rec.subject &&
    !sameStudentName(rec.subject, targetStudent);
  const resolverOutput = {
    ...rawResolverOutput,
    live: rawResolverOutput.live.filter((r) => !wrongStudent(r)),
    ignored: [
      ...rawResolverOutput.ignored,
      ...rawResolverOutput.live
        .filter(wrongStudent)
        .map((r) => ({ id: r.id, reason: `record is about a different student (${r.subject}), not ${targetStudent}` })),
    ],
  };

  const policyRuleByDocKey = new Map<string, ExtractedPolicyRule>();
  const studentFactByDocKey = new Map<string, ExtractedStudentFact>();
  const droppedUnofficialIds: string[] = [];
  const relevantPolicyDocIds = new Set<string>();
  const relevantFactDocIds = new Set<string>();

  for (const doc of extraction.documents) {
    if (doc.authority === 'unofficial') {
      droppedUnofficialIds.push(doc.id);
    }
    for (const rule of doc.policyRules) {
      relevantPolicyDocIds.add(rule.docId);
      policyRuleByDocKey.set(`${rule.docId}::${rule.key}`, rule);
    }
    for (const fact of doc.studentFacts) {
      relevantFactDocIds.add(fact.docId);
      studentFactByDocKey.set(`${fact.docId}::${fact.key}`, fact);
    }
  }

  const resolvedRules = new Map<CriterionKey, ExtractedPolicyRule>();
  const resolvedFacts = new Map<CriterionKey, ExtractedStudentFact>();

  for (const rec of resolverOutput.live) {
    const criterionKey = mapFieldToCriterion(rec.field);
    if (!criterionKey) continue;

    const rule = policyRuleByDocKey.get(`${rec.id}::${criterionKey}`);
    if (rule && isPolicyLike(rec)) {
      if (rec.status_label === 'draft' || rec.status_label === 'withdrawn' || rec.status_label === 'expired') {
        continue;
      }
      const enrichedRule: ExtractedPolicyRule = {
        ...rule,
        ...(rec.operator && rec.operator !== 'not_in' ? { op: rec.operator } : {}),
        ...(rec.operator === 'not_in' ? { notIn: true } : {}),
        ...(rec.applies_to !== undefined ? { appliesTo: rec.applies_to } : {}),
        ...(rec.negated !== undefined ? { negated: rec.negated } : {}),
      };
      resolvedRules.set(criterionKey, enrichedRule);
      continue;
    }

    const fact = studentFactByDocKey.get(`${rec.id}::${criterionKey}`);
    if (fact) {
      resolvedFacts.set(criterionKey, fact);
    }
  }

  const conflicts: ConflictRecord[] = [];
  for (const c of resolverOutput.conflicts) {
    const criterionKey = mapFieldToCriterion(c.field);
    if (!criterionKey) continue;
    const isPolicyConflict =
      c.field.startsWith('min_') ||
      c.field.startsWith('max_') ||
      (extraction.question.companyName !== null &&
        norm(c.subject) === norm(extraction.question.companyName));

    conflicts.push({
      scope: isPolicyConflict ? 'policy' : 'student',
      key: criterionKey,
      docIds: c.ids,
      reason: `Conflicting ${isPolicyConflict ? 'policy rules' : 'student records'} of equal authority for ${c.field}`,
    });
  }

  const supersededIds = Array.from(new Set(resolverOutput.ignored.map((item) => item.id)));

  return {
    question: extraction.question,
    resolvedRules,
    resolvedFacts,
    conflicts,
    droppedUnofficialIds,
    supersededIds,
    relevantPolicyDocIds: Array.from(relevantPolicyDocIds),
    relevantFactDocIds: Array.from(relevantFactDocIds),
    resolverOutput,
  };
}
