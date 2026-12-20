export type Decision = 'eligible' | 'ineligible' | 'insufficient_info';

export interface InputDocument {
  id: string;
  text: string;
  source?: string;
  timestamp?: string;
}

export interface NormalizedCase {
  caseId: string;
  question: string;
  documents: InputDocument[];
  validDocIds: Set<string>;
}

export interface ApiOutput {
  decision: Decision;
  evidence: string[];
}

export type AuthorityLevel =
  | 'unofficial'
  | 'draft_policy'
  | 'final_policy'
  | 'policy_correction'
  | 'official_record'
  | 'official_correction';

export type CriterionKey =
  | 'cgpa'
  | 'active_backlogs'
  | 'history_backlogs'
  | 'percentage'
  | 'tenth_percentage'
  | 'twelfth_percentage'
  | 'attendance'
  | 'graduation_year'
  | 'branch'
  | 'internship'
  | 'certification'
  | 'deadline'
  | 'unparsed_requirement';

export type ComparisonOp = '>=' | '>' | '<=' | '<' | '==' | 'in';

export type FieldValue = number | string | string[];

export interface ExtractedPolicyRule {
  docId: string;
  docIndex: number;
  authority: 'draft_policy' | 'final_policy' | 'policy_correction';
  company: string | null;
  key: CriterionKey;
  op: ComparisonOp;
  value: FieldValue;
  rawText: string;
  supersedes: string[];
  scale?: '4' | '10' | 'pct';
  appliesTo?: string | string[] | null;
  negated?: boolean;
  exemptBranches?: string[];
  branchOverride?: { branches: string[]; op: ComparisonOp; value: number };
  notIn?: boolean;
}

export interface ExtractedStudentFact {
  docId: string;
  docIndex: number;
  authority: 'official_record' | 'official_correction';
  student: string | null;
  key: CriterionKey;
  value: number | string;
  rawText: string;
  supersedes: string[];
  scale?: '4' | '10' | 'pct';
}

export interface ExtractedDocument {
  id: string;
  index: number;
  text: string;
  authority: AuthorityLevel;
  supersedes: string[];
  policyRules: ExtractedPolicyRule[];
  studentFacts: ExtractedStudentFact[];
  effectiveFrom?: string | null;
  validUntil?: string | null;
}

export interface ParsedQuestion {
  raw: string;
  studentName: string | null;
  companyName: string | null;
  asOfDate?: string | null;
}

export type RecordKind = 'policy' | 'student_fact' | 'correction' | 'noise';

export type PolicyStatusLabel = 'final' | 'draft' | 'withdrawn' | 'expired' | 'unknown';

export type RecordAuthority = 'official' | 'unofficial';

export type ExtractionSource = 'regex' | 'llm' | 'hybrid';

export type RecordOperator = ComparisonOp | 'not_in';

export interface StructuredRecord {
  id: string;
  kind: RecordKind;
  status_label: PolicyStatusLabel;
  authority: RecordAuthority;
  subject: string | null;
  field: string;
  value: FieldValue | null;
  replaces: string | null;
  date: string | null;
  effectiveFrom?: string | null;
  validUntil?: string | null;
  operator?: RecordOperator | null;
  scale?: string | null;
  effective_from?: string | null;
  effective_to?: string | null;
  applies_to?: string | string[] | null;
  negated?: boolean;
  source_quote?: string | null;
}

export interface IgnoredRecord {
  id: string;
  reason: string;
}

export interface ResolverConflict {
  subject: string;
  field: string;
  ids: string[];
}

export interface ResolverOutput {
  live: StructuredRecord[];
  ignored: IgnoredRecord[];
  conflicts: ResolverConflict[];
}

export interface ExtractionResult {
  question: ParsedQuestion;
  documents: ExtractedDocument[];
  records: StructuredRecord[];
  extractionSource?: ExtractionSource;
  llmLatencyMs?: number;
  llmError?: string | null;
  llmDropped?: number;
}

export interface ConflictRecord {
  scope: 'policy' | 'student';
  key: CriterionKey;
  docIds: string[];
  reason: string;
}

export interface ResolutionResult {
  question: ParsedQuestion;
  resolvedRules: Map<CriterionKey, ExtractedPolicyRule>;
  resolvedFacts: Map<CriterionKey, ExtractedStudentFact>;
  conflicts: ConflictRecord[];
  droppedUnofficialIds: string[];
  supersededIds: string[];
  relevantPolicyDocIds: string[];
  relevantFactDocIds: string[];
  resolverOutput: ResolverOutput;
}

export type CriterionStatus = 'met' | 'not_met' | 'missing' | 'conflict';

export interface CriterionEvaluation {
  key: CriterionKey;
  status: CriterionStatus;
  rule: ExtractedPolicyRule;
  fact?: ExtractedStudentFact;
  policyDocIds: string[];
  factDocIds: string[];
  reason: string;
}

export interface DecisionResult {
  decision: Decision;
  evaluations: CriterionEvaluation[];
  conflicts: ConflictRecord[];
  reason: string;
}
