import type {
  ApiOutput,
  Decision,
  InputDocument,
  NormalizedCase,
} from '../types/contextWar.ts';

const MAX_DOCUMENTS = 200;
const MAX_DOC_TEXT_LENGTH = 20_000;
const MAX_QUESTION_LENGTH = 2_000;
const VALID_DECISIONS = new Set<Decision>(['eligible', 'ineligible', 'insufficient_info']);

/**
 * Normalizes unicode punctuation/whitespace (smart quotes, non-breaking spaces,
 * zero-width characters, en/em dashes, unicode >= / <=) and collapses spaces.
 */
export function normalizeText(raw: string): string {
  return raw
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function asNormalizedString(value: unknown, maxLength?: number): string {
  let str = '';
  if (typeof value === 'string') {
    str = normalizeText(value);
  } else if (typeof value === 'number' || typeof value === 'boolean') {
    str = String(value);
  }
  return maxLength ? str.slice(0, maxLength) : str;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeDocument(raw: unknown, index: number): InputDocument | null {
  if (typeof raw === 'string') {
    const text = normalizeText(raw).slice(0, MAX_DOC_TEXT_LENGTH);
    if (!text) return null;
    return { id: `D${index + 1}`, text };
  }

  if (!isRecord(raw)) return null;

  const id =
    asNormalizedString(raw.id) ||
    asNormalizedString(raw.doc_id) ||
    asNormalizedString(raw.docId) ||
    asNormalizedString(raw.document_id) ||
    `D${index + 1}`;

  const text = asNormalizedString(
    raw.text ?? raw.content ?? raw.body ?? raw.message ?? raw.statement,
    MAX_DOC_TEXT_LENGTH,
  );

  if (!text) return null;

  const source =
    asNormalizedString(raw.source ?? raw.author ?? raw.sender ?? raw.origin, 200) || undefined;
  const timestamp =
    asNormalizedString(raw.timestamp ?? raw.date ?? raw.created_at, 100) || undefined;

  return {
    id,
    text,
    ...(source ? { source } : {}),
    ...(timestamp ? { timestamp } : {}),
  };
}

/**
 * Tolerant input parser for POST /api/context-war.
 * Accepts documents under "documents" | "docs" | "records" | "context" | "items",
 * text under "text" | "content" | "body" | "message" | "statement",
 * and id under "id" | "doc_id" | "docId" | "document_id" (fallback: "D<index+1>").
 */
export function parseCaseInput(body: unknown): NormalizedCase {
  if (!isRecord(body)) {
    throw new Error('Request body must be a JSON object.');
  }

  const caseId =
    asNormalizedString(body.case_id ?? body.caseId ?? body.id, 200) || 'unknown_case';

  const question = asNormalizedString(
    body.question ?? body.query ?? body.prompt,
    MAX_QUESTION_LENGTH,
  );

  const rawDocs = body.documents ?? body.docs ?? body.records ?? body.context ?? body.items;
  if (!Array.isArray(rawDocs)) {
    throw new Error('Input must include a "documents" (or "docs"/"records"/"context") array.');
  }

  const documents: InputDocument[] = [];
  const validDocIds = new Set<string>();

  for (let i = 0; i < rawDocs.length && documents.length < MAX_DOCUMENTS; i++) {
    const normalized = normalizeDocument(rawDocs[i], i);
    if (!normalized) continue;
    if (validDocIds.has(normalized.id)) continue;
    validDocIds.add(normalized.id);
    documents.push(normalized);
  }

  if (documents.length === 0) {
    throw new Error('Input must contain at least one valid document with non-empty text.');
  }

  return {
    caseId,
    question,
    documents,
    validDocIds,
  };
}

/**
 * Non-throwing input parser returning an empty document list if input is invalid/missing.
 */
export function parseCaseInputSafe(body: unknown): NormalizedCase {
  try {
    return parseCaseInput(body);
  } catch {
    const caseId = isRecord(body)
      ? asNormalizedString(body.case_id ?? body.caseId ?? body.id, 200) || 'unknown_case'
      : 'unknown_case';
    const question = isRecord(body)
      ? asNormalizedString(body.question ?? body.query ?? body.prompt, MAX_QUESTION_LENGTH)
      : '';
    return {
      caseId,
      question,
      documents: [],
      validDocIds: new Set<string>(),
    };
  }
}

/**
 * Strict output validator that guarantees the response is ALWAYS valid:
 * - EXACTLY two keys: "decision" and "evidence"
 * - decision is one of "eligible" | "ineligible" | "insufficient_info"
 * - evidence contains distinct valid IDs from the input, capped at 5
 * - if evidence ends up empty, falls back to the live policy doc ID (if valid) or the first document ID
 */
export function validateApiOutput(
  candidateDecision: unknown,
  candidateEvidence: unknown,
  normalized: NormalizedCase,
  fallbackPolicyId?: string | null,
): ApiOutput {
  let decision: Decision = VALID_DECISIONS.has(candidateDecision as Decision)
    ? (candidateDecision as Decision)
    : 'insufficient_info';

  const seen = new Set<string>();
  const evidence: string[] = [];

  if (Array.isArray(candidateEvidence)) {
    for (const rawId of candidateEvidence) {
      if (typeof rawId !== 'string') continue;
      const id = rawId.trim();
      if (!normalized.validDocIds.has(id)) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      evidence.push(id);
      if (evidence.length === 5) break;
    }
  }

  // Safe fallback if no valid evidence IDs survived validation.
  if (evidence.length === 0) {
    if (fallbackPolicyId && normalized.validDocIds.has(fallbackPolicyId)) {
      evidence.push(fallbackPolicyId);
    } else if (normalized.documents[0]) {
      evidence.push(normalized.documents[0].id);
    }
    decision = 'insufficient_info';
  }

  return {
    decision,
    evidence,
  };
}
