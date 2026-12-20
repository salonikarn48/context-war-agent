import { decideCase } from '../decide/index.ts';
import { selectEvidence } from '../evidence/index.ts';
import {
  extractCase,
  extractCaseHybrid,
  type LlmExtractOptions,
} from '../extract/index.ts';
import { resolveCase } from '../resolve/index.ts';
import type {
  ApiOutput,
  ExtractionSource,
  IgnoredRecord,
  ResolverConflict,
  StructuredRecord,
} from '../types/contextWar.ts';
import {
  parseCaseInput,
  parseCaseInputSafe,
  validateApiOutput,
} from './validate.ts';

export interface ExplainOutput extends ApiOutput {
  live: StructuredRecord[];
  ignored: IgnoredRecord[];
  conflicts: ResolverConflict[];
  extraction_source?: ExtractionSource;
  llm_latency_ms?: number;
  llm_error?: string | null;
  llm_dropped?: number;
}

export function explainContextWar(rawInput: unknown): ExplainOutput {
  const normalized = parseCaseInputSafe(rawInput);

  if (normalized.documents.length === 0) {
    return {
      decision: 'insufficient_info',
      evidence: [],
      live: [],
      ignored: [],
      conflicts: [],
      extraction_source: 'regex',
      llm_latency_ms: 0,
    };
  }

  try {
    const extraction = extractCase(normalized);
    const resolution = resolveCase(extraction);
    const decisionResult = decideCase(resolution);
    const rawEvidence = selectEvidence(decisionResult, resolution, normalized);

    const livePolicyId =
      resolution.resolverOutput.live.find((r) => r.kind === 'policy')?.id ?? null;
    const validated = validateApiOutput(
      decisionResult.decision,
      rawEvidence,
      normalized,
      livePolicyId,
    );

    return {
      decision: validated.decision,
      evidence: validated.evidence,
      live: resolution.resolverOutput.live,
      ignored: resolution.resolverOutput.ignored,
      conflicts: resolution.resolverOutput.conflicts,
      extraction_source: 'regex',
      llm_latency_ms: 0,
    };
  } catch {
    const fallback = validateApiOutput('insufficient_info', [], normalized);
    return {
      decision: fallback.decision,
      evidence: fallback.evidence,
      live: [],
      ignored: [],
      conflicts: [],
      extraction_source: 'regex',
      llm_latency_ms: 0,
    };
  }
}

export async function explainContextWarAsync(
  rawInput: unknown,
  options: LlmExtractOptions = {},
): Promise<ExplainOutput> {
  const normalized = parseCaseInputSafe(rawInput);

  if (normalized.documents.length === 0) {
    return {
      decision: 'insufficient_info',
      evidence: [],
      live: [],
      ignored: [],
      conflicts: [],
      extraction_source: 'regex',
      llm_latency_ms: 0,
    };
  }

  try {
    const extraction = await extractCaseHybrid(normalized, options);
    const resolution = resolveCase(extraction);
    const decisionResult = decideCase(resolution);
    const rawEvidence = selectEvidence(decisionResult, resolution, normalized);

    const livePolicyId =
      resolution.resolverOutput.live.find((r) => r.kind === 'policy')?.id ?? null;
    const validated = validateApiOutput(
      decisionResult.decision,
      rawEvidence,
      normalized,
      livePolicyId,
    );

    return {
      decision: validated.decision,
      evidence: validated.evidence,
      live: resolution.resolverOutput.live,
      ignored: resolution.resolverOutput.ignored,
      conflicts: resolution.resolverOutput.conflicts,
      extraction_source: extraction.extractionSource ?? 'regex',
      llm_latency_ms: extraction.llmLatencyMs ?? 0,
      llm_error: extraction.llmError ?? null,
      llm_dropped: extraction.llmDropped ?? 0,
    };
  } catch (err) {
    const fallback = validateApiOutput('insufficient_info', [], normalized);
    return {
      decision: fallback.decision,
      evidence: fallback.evidence,
      live: [],
      ignored: [],
      conflicts: [],
      extraction_source: 'regex',
      llm_latency_ms: 0,
      llm_error: err instanceof Error ? err.message : 'pipeline_error',
      llm_dropped: 0,
    };
  }
}

export function evaluateContextWar(rawInput: unknown): ApiOutput {
  const explained = explainContextWar(rawInput);
  // Guarantee EXACTLY these two keys and nothing else.
  return {
    decision: explained.decision,
    evidence: explained.evidence,
  };
}

export async function evaluateContextWarAsync(
  rawInput: unknown,
  options: LlmExtractOptions = {},
): Promise<ApiOutput> {
  const explained = await explainContextWarAsync(rawInput, options);
  // Guarantee EXACTLY these two keys and nothing else.
  return {
    decision: explained.decision,
    evidence: explained.evidence,
  };
}

export { parseCaseInput, parseCaseInputSafe, validateApiOutput };
