import type {
  DecisionResult,
  NormalizedCase,
  ResolutionResult,
} from '../types/contextWar.ts';

function orderByInput(ids: Iterable<string>, normalized: NormalizedCase): string[] {
  const unique = new Set<string>();
  for (const id of ids) {
    if (normalized.validDocIds.has(id)) {
      unique.add(id);
    }
  }

  const ordered: string[] = [];
  for (const doc of normalized.documents) {
    if (unique.has(doc.id)) {
      ordered.push(doc.id);
    }
  }
  return ordered;
}

export function selectEvidence(
  decisionResult: DecisionResult,
  resolution: ResolutionResult,
  normalized: NormalizedCase,
): string[] {
  const chosen = new Set<string>();

  // Only truly live authoritative records (never drafts, withdrawn, expired, unofficial, or noise).
  const authoritativeLiveIds = new Set<string>();
  const blockedStatusIds = new Set<string>();
  for (const r of resolution.resolverOutput.live) {
    if (
      r.authority === 'unofficial' ||
      r.kind === 'noise' ||
      r.status_label === 'draft' ||
      r.status_label === 'withdrawn' ||
      r.status_label === 'expired'
    ) {
      blockedStatusIds.add(r.id);
      continue;
    }
    authoritativeLiveIds.add(r.id);
  }

  const conflictIds = new Set(decisionResult.conflicts.flatMap((c) => c.docIds));

  // Hard guard: only live official records or equal-authority conflict records may be cited.
  // Never cite drafts, withdrawn/expired, unofficial messages, superseded records, other students, or other drives.
  const canCite = (id: string): boolean =>
    normalized.validDocIds.has(id) &&
    !blockedStatusIds.has(id) &&
    (authoritativeLiveIds.has(id) || conflictIds.has(id));

  const addIfAllowed = (ids: Iterable<string>) => {
    for (const id of ids) {
      if (canCite(id)) chosen.add(id);
    }
  };

  if (decisionResult.decision === 'ineligible') {
    // Cite the SMALLEST proof: choose the failing criterion requiring the fewest distinct IDs.
    const failing = decisionResult.evaluations.filter((e) => e.status === 'not_met');
    failing.sort((a, b) => {
      const sizeA = new Set([...a.policyDocIds, ...a.factDocIds].filter(canCite)).size;
      const sizeB = new Set([...b.policyDocIds, ...b.factDocIds].filter(canCite)).size;
      return sizeA - sizeB;
    });
    const best = failing[0];
    if (best) {
      addIfAllowed(best.policyDocIds);
      addIfAllowed(best.factDocIds);
    }
  } else if (decisionResult.decision === 'eligible') {
    // Cite only the live policy record(s) and live student record(s) proving every applicable criterion.
    for (const ev of decisionResult.evaluations) {
      if (ev.status === 'met') {
        addIfAllowed(ev.policyDocIds);
        addIfAllowed(ev.factDocIds);
      }
    }
  } else {
    // insufficient_info: cite smallest conflict group or smallest missing-gap proof.
    if (decisionResult.conflicts.length > 0) {
      const policyConflicts = decisionResult.conflicts.filter((c) => c.scope === 'policy');
      const studentConflicts = decisionResult.conflicts.filter((c) => c.scope === 'student');

      if (policyConflicts.length > 0) {
        // Pick the smallest policy conflict group (both conflicting policies).
        const sorted = [...policyConflicts].sort(
          (a, b) =>
            new Set(a.docIds.filter(canCite)).size - new Set(b.docIds.filter(canCite)).size,
        );
        addIfAllowed(sorted[0].docIds);
      } else if (studentConflicts.length > 0) {
        // Pick the smallest student conflict (live policy for that criterion + conflicting student records).
        const evalConflicts = decisionResult.evaluations.filter((e) => e.status === 'conflict');
        if (evalConflicts.length > 0) {
          evalConflicts.sort((a, b) => {
            const sizeA = new Set([...a.policyDocIds, ...a.factDocIds].filter(canCite)).size;
            const sizeB = new Set([...b.policyDocIds, ...b.factDocIds].filter(canCite)).size;
            return sizeA - sizeB;
          });
          addIfAllowed(evalConflicts[0].policyDocIds);
          addIfAllowed(evalConflicts[0].factDocIds);
        } else {
          const sorted = [...studentConflicts].sort(
            (a, b) =>
              new Set(a.docIds.filter(canCite)).size - new Set(b.docIds.filter(canCite)).size,
          );
          addIfAllowed(sorted[0].docIds);
        }
      }
    } else {
      const missingEvals = decisionResult.evaluations.filter((e) => e.status === 'missing');
      if (missingEvals.length > 0) {
        // Cite the smallest missing-criterion proof (policy + any ambiguous/gap student record).
        missingEvals.sort((a, b) => {
          const sizeA = new Set([...a.policyDocIds, ...a.factDocIds].filter(canCite)).size;
          const sizeB = new Set([...b.policyDocIds, ...b.factDocIds].filter(canCite)).size;
          return sizeA - sizeB;
        });
        addIfAllowed(missingEvals[0].policyDocIds);
        addIfAllowed(missingEvals[0].factDocIds);
      }

      // If no missing-criterion policy was added (e.g., policy missing entirely or only for another drive),
      // cite live official records matching drive/student — never drafts, withdrawn, or noise.
      if (chosen.size === 0) {
        const targetDrive = resolution.question.companyName?.trim().toLowerCase() ?? null;
        const targetStudent = resolution.question.studentName?.trim().toLowerCase() ?? null;
        for (const rec of resolution.resolverOutput.live) {
          const subject = rec.subject?.trim().toLowerCase() ?? null;
          if (
            (targetDrive && subject === targetDrive) ||
            (targetStudent && subject === targetStudent)
          ) {
            addIfAllowed([rec.id]);
          }
        }
      }
    }
  }

  let result = orderByInput(chosen, normalized).slice(0, 5);
  if (result.length === 0 && normalized.documents.length > 0) {
    // Prefer an authoritative live policy first.
    const livePolicy = resolution.resolverOutput.live.find(
      (r) => r.kind === 'policy' && authoritativeLiveIds.has(r.id),
    );
    if (livePolicy && normalized.validDocIds.has(livePolicy.id)) {
      result = [livePolicy.id];
    } else if (decisionResult.decision === 'insufficient_info') {
      // Fix 4: if the only policy is for another drive, cite the policy that exists.
      const otherDriveIgnored = resolution.resolverOutput.ignored.find(
        (item) =>
          normalized.validDocIds.has(item.id) &&
          /different drive/i.test(item.reason),
      );
      if (otherDriveIgnored) {
        result = [otherDriveIgnored.id];
      } else {
        // Prefer a withdrawn/expired policy notice if that explains why no policy is live.
        const withdrawnNotice = resolution.resolverOutput.ignored.find(
          (item) =>
            normalized.validDocIds.has(item.id) &&
            /withdrawn|expired|cancelled/i.test(item.reason),
        );
        if (withdrawnNotice) {
          result = [withdrawnNotice.id];
        } else {
          result = [normalized.documents[0].id];
        }
      }
    } else {
      result = [normalized.documents[0].id];
    }
  }
  return result;
}
