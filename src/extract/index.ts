import type {
  AuthorityLevel,
  ComparisonOp,
  CriterionKey,
  ExtractedDocument,
  ExtractedPolicyRule,
  ExtractedStudentFact,
  ExtractionResult,
  ExtractionSource,
  FieldValue,
  InputDocument,
  NormalizedCase,
  ParsedQuestion,
  PolicyStatusLabel,
  StructuredRecord,
} from '../types/contextWar.ts';
import {
  extractWithLlm,
  normalizeTextForMatch,
  type LlmExtractOptions,
} from './llm.ts';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanEntity(raw: string): string {
  return raw
    .trim()
    .replace(/^["'`]+|["'`?.!,;:]+$/g, '')
    .replace(/\s+(?:placement\s+drive|campus\s+drive|drive|role|position|company|opening|internship|job)$/i, '')
    .replace(/^the\s+/i, '')
    .trim();
}

const DATE_TOKEN_PATTERN =
  '(?:\\d{4}-\\d{2}-\\d{2}(?:[T\\s]\\d{2}:\\d{2}(?::\\d{2})?Z?)?|\\d{4}\\/\\d{2}\\/\\d{2}|\\d{2}\\/\\d{2}\\/\\d{4}|\\d{1,2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*-\\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\s+\\d{1,2},?\\s+\\d{4}|\\d{1,2}\\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\s+\\d{4})';

function extractAsOfDate(question: string): string | null {
  const re = new RegExp(`\\b(?:as\\s+of|effective\\s+on|on)\\s+(${DATE_TOKEN_PATTERN})\\b`, 'i');
  const match = question.match(re);
  return match?.[1] ? match[1].replace(/\//g, '-') : null;
}

export function parseQuestion(question: string): ParsedQuestion {
  const raw = question.trim();
  const asOfDate = extractAsOfDate(raw);

  const patterns: RegExp[] = [
    /\bis\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+(?:eligible|qualified|allowed|shortlisted)\s+(?:for|to\s+apply\s+(?:for|to))\s+([^?.,!]+)/i,
    /\bdoes\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+(?:qualify|meet\s+(?:the\s+)?(?:criteria|requirements))\s+(?:for|of)\s+([^?.,!]+)/i,
    /\bcan\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+(?:apply|sit)\s+(?:for|to)\s+([^?.,!]+)/i,
    /\beligibility\s+of\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+for\s+([^?.,!]+)/i,
  ];

  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match?.[1] && match?.[2]) {
      const studentName = cleanEntity(match[1]);
      const companyName = cleanEntity(match[2]);
      return {
        raw,
        studentName: studentName || null,
        companyName: companyName || null,
        ...(asOfDate ? { asOfDate } : {}),
      };
    }
  }

  return { raw, studentName: null, companyName: null, ...(asOfDate ? { asOfDate } : {}) };
}

const OFFICIAL_HEADER_RE =
  /^\s*(?:official|registrar|exam\s+cell|placement\s+office|placement\s+cell|corrigendum|errata|tpo|controller\s+of\s+examinations)\b/i;

const CORRECTION_HEADER_RE =
  /^\s*(?:official\s+correction|corrected\s+record|corrigendum|erratum|errata|amendment|revised|amended|update\s+from\s+(?:the\s+)?registrar|registrar\s+update|exam\s+cell\s+correction)\b/i;

const UNOFFICIAL_RE =
  /\b(?:unofficial|rumou?r|gossip|hearsay|whatsapp|telegram|discord|slack|group\s*chat|chat\s+message|student\s+message|forwarded\s+message|friend|classmate|peer|roommate|ta|teaching\s+assistant|some(?:one|body)\s+said|i\s+heard|heard\s+that|apparently|supposedly|unconfirmed|unverified|not\s+sure|speculat\w*|i\s+think|probably|told\s+me|texted|dm(?:ed)?|posted\s+on\s+chat|says|said|claims?|claimed|believes?|mentioned)\b/i;

const UNOFFICIAL_SOURCE_RE =
  /\b(?:student|friend|ta|teaching\s+assistant|rumou?r|chat|whatsapp|telegram|discord|slack|unofficial|peer|gossip|social)\b/i;

const DRAFT_POLICY_RE =
  /(?:^\s*draft\b|\(\s*draft\b|\b(?:draft\s+(?:policy|memo|memorandum|notice|circular|note|discussion|criteria|guidelines?|proposal)|preliminary\s+(?:policy|criteria|guidelines?|notice|circular)|proposed\s+(?:policy|criteria|criterion|guidelines?|notice|circular|cutoff|cut[\s-]?off|threshold|memo|memorandum|note|update|amendment|relaxation)|tentative\s+(?:policy|criteria|criterion|guidelines?|notice|circular|cutoff|cut[\s-]?off|threshold|memo|memorandum|note|proposal)|initial\s+draft|old\s+draft|earlier\s+draft|for\s+internal\s+review\s+only|not\s+for\s+circulation|under\s+review|proposal\s+under\s+review|subject\s+to\s+approval|not\s+final|pending\s+approval)\b)/i;

const POLICY_KEYWORD_RE =
  /\b(?:policy|final\s+(?:notice|circular|criteria|policy)|requires?|does\s+not\s+require|must\s+have|eligibility|eligible\s+if|criteria|criterion|cut[\s-]?off|minimum|min\b|at\s+least|not\s+below|maximum|at\s+most|no\s+more\s+than|allowed\s+branch(?:es)?|only\s+for\s+branch(?:es)?|graduating\s+(?:in|batch)|class\s+of\s+\d{4}|attendance|(?:zero|no)\s+(?:active\s+|history\s+of\s+|current\s+|standing\s+|pending\s+|live\s+)?(?:backlogs?|arrears?|kts?)|(?:backlogs?|arrears?|kts?)\s+(?:are\s+)?(?:not\s+allowed|not\s+permitted|disallowed|prohibited|none\s+allowed)|(?:arrears?|backlogs?|kts?)\s+(?:allowed|permitted)\s*:|(?:no|zero)\s+supplementary\s+exams?\s+pending)\b/i;

const CORRECTION_KEYWORD_RE =
  /\b(?:official\s+correction|corrected\s+record|update\s+from\s+(?:the\s+)?registrar|registrar\s+update|exam\s+cell\s+correction|correction|corrected|corrects|correcting|corrigendum|errat(?:um|a)|rectif\w+|revis(?:ed|es|ing)\b|amends?\b|amended\b|amending\b|updated\s+(?:record|policy|criteria|notice|per|from)|amendment|in\s+supersession\s+of|supersession|notwithstanding|supersedes|superseding|replaces|replacing|overrides|overriding|in\s+place\s+of|instead\s+of|stands\s+withdrawn)\b/i;

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const NEGATED_CGPA_POLICY_RE =
  /\b(?:does\s+not|doesn't|do\s+not|don't|will\s+not|won't)\s+(?:require|have|enforce|set|need)\s+(?:a\s+|any\s+)?(?:minimum|min\.?\s+)?c?gpa(?:\s+(?:requirement|cutoff|cut[\s-]?off|threshold))?\b|\bno\s+(?:minimum|min\.?)\s+c?gpa(?:\s+(?:requirement|cutoff|cut[\s-]?off|threshold))?\b/i;

function classifyAuthority(doc: InputDocument, hasPolicyRules: boolean): AuthorityLevel {
  const text = doc.text;
  const source = doc.source ?? '';

  if (source && UNOFFICIAL_SOURCE_RE.test(source) && !OFFICIAL_HEADER_RE.test(text)) {
    return 'unofficial';
  }

  // Explicitly unofficial markers beat everything unless preceded by an official office header
  if (/^\s*unofficial\b/i.test(text)) {
    return 'unofficial';
  }
  if (UNOFFICIAL_RE.test(text) && !OFFICIAL_HEADER_RE.test(text)) {
    return 'unofficial';
  }

  // Quoted student/friend speech like "Riya says: ..." or "A friend wrote: ..."
  if (/^\s*(?:[A-Z][a-z]+\s+)?(?:friend|student|classmate|peer|rumou?r)\s*[:\-]/i.test(text)) {
    return 'unofficial';
  }

  if (CORRECTION_HEADER_RE.test(text)) {
    return hasPolicyRules || POLICY_KEYWORD_RE.test(text)
      ? 'policy_correction'
      : 'official_correction';
  }

  if (DRAFT_POLICY_RE.test(text)) {
    return 'draft_policy';
  }

  const isCorrection = CORRECTION_KEYWORD_RE.test(text);
  const looksLikePolicy = hasPolicyRules || POLICY_KEYWORD_RE.test(text);

  if (looksLikePolicy) {
    return isCorrection ? 'policy_correction' : 'final_policy';
  }

  if (isCorrection) {
    return 'official_correction';
  }

  return 'official_record';
}

function extractSupersedes(text: string, selfId: string, validDocIds: Set<string>): string[] {
  const found = new Set<string>();
  const addIfKnown = (rawCandidate: string | undefined) => {
    if (!rawCandidate) return;
    const candidate = rawCandidate.trim();
    if (!candidate) return;
    if (candidate.toUpperCase() === selfId.toUpperCase()) return;

    // Preserve the exact ID casing from the input document set when known.
    for (const knownId of validDocIds) {
      if (knownId.toUpperCase() === candidate.toUpperCase()) {
        found.add(knownId);
      }
    }
  };

  // Prefix forms: "corrects D2", "in supersession of D2", "notwithstanding D2", "correction to/of/for D2", etc.
  const prefixPattern =
    /\b(?:in\s+supersession\s+of|notwithstanding|corrects|correcting|correction\s+(?:to|of|for)|corrigendum\s+(?:to|of|for)|amendment\s+(?:to|of|for|replacing)|replaces|replacing|supersedes|superseding|overrides|overriding|updates|updating|updated\s+(?:per|from|to|for)|amends|amending|revises|revising|in\s+place\s+of|instead\s+of|errat(?:um|a)\s+(?:for|to|of)|notice\s+(?=D\d+\s+(?:stands|is)\s+withdrawn))\s+(?:(?:doc(?:ument)?|record|notice|circular)\.?\s+)?#?([A-Za-z][A-Za-z0-9_-]*)/gi;

  for (const match of text.matchAll(prefixPattern)) {
    addIfKnown(match[1]);
  }

  // Passive/suffix forms: "D2 is replaced", "document D2 is corrected", "record D2 stands withdrawn/cancelled"
  const passivePattern =
    /(?:\b(?:doc(?:ument)?|record|notice|policy|circular)\.?\s+)?#?\b([A-Za-z][A-Za-z0-9_-]*)\s+(?:is|was|has\s+been|stands)\s+(?:replaced|corrected|withdrawn|cancelled|canceled|wrong|incorrect|void|invalid)\b/gi;

  for (const match of text.matchAll(passivePattern)) {
    addIfKnown(match[1]);
  }

  return Array.from(found);
}

const FILLER_ADVERB_RE =
  /\b(?:in\s+fact|actually|currently|officially|really|indeed|still|just)\b\s*,?\s*/gi;

function stripFillerAdverbs(text: string): string {
  return text
    .replace(/["'](\d+(?:\.\d+)?%?)["']/g, '$1')
    .replace(FILLER_ADVERB_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMPANY_STOP_WORDS = new Set([
  'final', 'draft', 'official', 'revised', 'updated', 'amended', 'new', 'old', 'initial',
  'preliminary', 'proposed', 'tentative', 'latest', 'interim', 'approved',
  'policy', 'policies', 'notice', 'circular', 'memo', 'memorandum', 'bulletin',
  'corrigendum', 'erratum', 'errata', 'amendment', 'addendum', 'update', 'correction',
  'drive', 'drives', 'campus', 'placement', 'placements', 'hiring', 'recruitment',
  'role', 'position', 'opening', 'internship', 'job', 'program', 'programme',
  'requires', 'required', 'require', 'must', 'should', 'shall', 'needs', 'need',
  'minimum', 'maximum', 'min', 'max', 'eligibility', 'eligible', 'ineligible',
  'criteria', 'criterion', 'cutoff', 'cut', 'threshold', 'standard', 'rule', 'rules',
  'allows', 'allowed', 'allow', 'accepts', 'accepted', 'accept', 'sets', 'set',
  'only', 'for', 'and', 'or', 'nor', 'in', 'of', 'to', 'with', 'from', 'by', 'at', 'on', 'as',
  'has', 'have', 'had', 'is', 'are', 'was', 'were', 'be', 'been', 'will', 'would', 'may', 'can',
  'now', 'not', 'no', 'zero', 'nil', 'none', 'all', 'any', 'both', 'each',
  'cgpa', 'gpa', 'backlog', 'backlogs', 'arrear', 'arrears', 'attendance',
  'branch', 'branches', 'batch', 'class', 'year', 'percentage', 'aggregate', 'marks',
  'ref', 'date', 'dated', 'effective', 'valid', 'expires', 'expired', 'withdrawn', 'cancelled', 'canceled',
  'tpo', 'registrar', 'exam', 'cell', 'office', 'controller', 'summary', 'record', 'note',
]);

function mentionsName(text: string, name: string | null): boolean {
  if (!name) return false;
  const re = new RegExp(`\\b${escapeRegex(name)}\\b`, 'i');
  return re.test(text);
}

const CORPORATE_SUFFIX_RE =
  /^[ \t]+(?:Systems|Tech|Technologies|Corp|Corporation|Inc|Ltd|Limited|Solutions|Software|Pvt|LLP|LLC)\b/i;

/**
 * Matches a full company name phrase without matching a prefix of a longer company name
 * (e.g., "Nexa" must NOT match "Nexa Labs" or "Nexus").
 * When `allowCorporateSuffix` is true (only when no exact-name policy exists in the packet),
 * allows shorthand question names like "Nexa" to match "Nexa Systems".
 */
function mentionsCompany(
  text: string,
  companyName: string | null,
  allowCorporateSuffix = false,
): boolean {
  if (!companyName) return false;
  const target = companyName.trim();
  if (!target) return false;
  const re = new RegExp(`\\b${escapeRegex(target)}\\b`, 'gi');
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;

    // Reject if immediately followed by a capitalized continuation word that is part of a longer company name.
    const after = text.slice(end);
    const nextMatch = after.match(/^[ \t]+([A-Z][a-zA-Z0-9&._-]*)/);
    if (nextMatch?.[1]) {
      const nextWord = nextMatch[1].replace(/[.,;:!?]+$/, '');
      if (nextWord && !COMPANY_STOP_WORDS.has(nextWord.toLowerCase())) {
        if (!(allowCorporateSuffix && CORPORATE_SUFFIX_RE.test(after))) {
          continue;
        }
      }
    }

    // Reject if immediately preceded by a capitalized proper-noun word that is part of a longer company name.
    const before = text.slice(0, start);
    const prevMatch = before.match(/(?:^|[\s:(\[-])([A-Z][a-zA-Z0-9&._-]*)[ \t]+$/);
    if (prevMatch?.[1]) {
      const prevWord = prevMatch[1].replace(/[.,;:!?]+$/, '');
      if (
        prevWord &&
        !COMPANY_STOP_WORDS.has(prevWord.toLowerCase()) &&
        !/^(?:The|A|An|For|At|To|In|Of|From|Per|By|Re|Regarding|Dear|Hello|Hi|Note|Notice|See|Also|And|Or|Both|Either|Neither|Is|Was|Are|As|If|When|While|With|About|Against|Into|Under|Over|Between|During|After|Before|Since|Until|Via|Says|Said|Heard|Told|Claimed|Claims|Proposed|Tentative|Earlier|Later|Older|Newer|Previous|Former|Current|Next|Same|Other|Another|This|That|These|Those)$/.test(prevWord)
      ) {
        continue;
      }
    }

    return true;
  }
  return false;
}

function parseOp(rawOp: string | undefined): ComparisonOp {
  if (!rawOp) return '>=';
  const norm = rawOp.trim().toLowerCase().replace(/\s+/g, ' ');
  if (
    norm === '>=' ||
    norm === 'at least' ||
    norm === 'minimum' ||
    norm === 'min' ||
    norm === 'not below' ||
    norm === 'no less than' ||
    norm === 'or higher' ||
    norm === 'or above' ||
    norm === '+'
  ) {
    return '>=';
  }
  if (
    norm === '>' ||
    norm === 'above' ||
    norm === 'strictly above' ||
    norm === 'greater than' ||
    norm === 'strictly greater than' ||
    norm === 'more than' ||
    norm === 'strictly more than' ||
    norm === 'exceeds' ||
    norm === 'exceed' ||
    norm === 'over'
  ) {
    return '>';
  }
  if (
    norm === '<=' ||
    norm === 'at most' ||
    norm === 'maximum' ||
    norm === 'max' ||
    norm === 'no more than' ||
    norm === 'not more than' ||
    norm === 'must not exceed' ||
    norm === 'shall not exceed' ||
    norm === 'should not exceed' ||
    norm === 'not exceed' ||
    norm === 'not exceeding' ||
    norm === 'up to'
  ) {
    return '<=';
  }
  if (
    norm === '<' ||
    norm === 'below' ||
    norm === 'strictly below' ||
    norm === 'less than' ||
    norm === 'strictly less than' ||
    norm === 'fewer than' ||
    norm === 'under'
  ) {
    return '<';
  }
  if (norm === '==' || norm === '=' || norm === 'is' || norm === 'of') {
    return '==';
  }
  return '>=';
}


const BRANCH_ALIASES: Array<[RegExp, string]> = [
  [/\bcomputer\s+science(?:\s+(?:and|&)\s+engineering)?\b/gi, 'CSE'],
  [/\binformation\s+technology\b/gi, 'IT'],
  [/\belectronics\s+(?:and|&)\s+communication(?:s)?(?:\s+engineering)?\b/gi, 'ECE'],
  [/\belectrical(?:\s+(?:and|&)\s+electronics)?(?:\s+engineering)?\b/gi, 'EEE'],
  [/\bmechanical(?:\s+engineering)?\b/gi, 'ME'],
  [/\bmech\b/gi, 'ME'],
  [/\bcivil(?:\s+engineering)?\b/gi, 'CE'],
  [/\bchemical(?:\s+engineering)?\b/gi, 'CHE'],
  [/\bartificial\s+intelligence(?:\s+(?:and|&)\s+data\s+science)?\b/gi, 'AI'],
  [/\bdata\s+science\b/gi, 'DS'],
];

function canonicalBranch(code: string): string {
  const up = code.toUpperCase();
  if (up === 'MECH') return 'ME';
  if (up === 'CIVIL') return 'CE';
  if (up === 'CHEM') return 'CHE';
  return up;
}

/** Collect canonical branch codes mentioned in text (codes like CSE, or names like "Mechanical"). */
function findBranchCodes(text: string): string[] {
  let t = text;
  const found: string[] = [];
  for (const [re, code] of BRANCH_ALIASES) {
    if (re.test(t)) found.push(code);
    re.lastIndex = 0;
    t = t.replace(re, ' ');
  }
  for (const m of t.match(/\b(?:CSE|CS|IT|ECE|EEE|EE|MECH|ME|CIVIL|CE|CHEM|CHE|AI|DS|ML)\b/g) ?? []) {
    found.push(canonicalBranch(m));
  }
  return Array.from(new Set(found));
}

function detectCgpaScale(
  text: string,
  matchIndex: number,
  matchLength: number,
): '4' | '10' | undefined {
  const after = text.slice(matchIndex + matchLength, matchIndex + matchLength + 24);
  if (/^\s*\/\s*4(?:\.0+)?\b/.test(after)) return '4';
  if (/^\s*\/\s*10(?:\.0+)?\b/.test(after)) return '10';
  if (/^\s*(?:out\s+of\s+)?4(?:\.0+)?\s*[-–]?\s*(?:point|pt)\b/i.test(after)) return '4';
  if (/^\s*(?:out\s+of\s+)?10(?:\.0+)?\s*[-–]?\s*(?:point|pt)\b/i.test(after)) return '10';

  if (/\b(?:on\s+a\s+)?4(?:\.0+)?\s*[-–]?\s*(?:point|pt)\s+scale\b|\bscale\s+of\s+4(?:\.0+)?\b|\bout\s+of\s+4(?:\.0+)?\b/i.test(text)) {
    return '4';
  }
  if (/\b(?:on\s+a\s+)?10(?:\.0+)?\s*[-–]?\s*(?:point|pt)\s+scale\b|\bscale\s+of\s+10(?:\.0+)?\b|\bout\s+of\s+10(?:\.0+)?\b/i.test(text)) {
    return '10';
  }
  return undefined;
}

function extractPolicyRules(
  doc: InputDocument,
  index: number,
  authority: AuthorityLevel,
  companyName: string | null,
  supersedes: string[],
  allowCorporateSuffix = false,
): ExtractedPolicyRule[] {
  if (authority === 'unofficial') return [];

  const rawText = doc.text;
  const isPolicyLike = POLICY_KEYWORD_RE.test(rawText) || DRAFT_POLICY_RE.test(rawText);
  if (!isPolicyLike) return [];

  // Only attribute policy rules to the target company if the doc mentions it
  // (or if we don't know the target company name yet).
  if (companyName && !mentionsCompany(rawText, companyName, allowCorporateSuffix)) {
    return [];
  }

  const text = stripFillerAdverbs(rawText);

  const ruleAuthority: ExtractedPolicyRule['authority'] =
    authority === 'draft_policy'
      ? 'draft_policy'
      : authority === 'policy_correction'
        ? 'policy_correction'
        : 'final_policy';

  const rules: ExtractedPolicyRule[] = [];

  // 1. CGPA requirement (skip if negated, e.g. "does NOT require a minimum CGPA")
  if (!NEGATED_CGPA_POLICY_RE.test(text)) {
    const cgpaPatterns: Array<{ re: RegExp; op: (m: RegExpMatchArray) => ComparisonOp; val: (m: RegExpMatchArray) => number }> = [
      {
        re: /\b(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s*(?:(?:must|should|shall|needs?\s+to)\s+be\s+|is\s+)?(>=|>|<=|<|==|=)\s*(\d+(?:\.\d+)?)(?!\s*%)/i,
        op: (m) => parseOp(m[1]),
        val: (m) => Number.parseFloat(m[2]),
      },
      {
        re: /\b(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s+(?:(?:must|should|shall|needs?\s+to)\s+be\s+|is\s+|of\s+)?(at\s+least|not\s+below|no\s+less\s+than|not\s+less\s+than|strictly\s+(?:above|greater\s+than|more\s+than|below|less\s+than)|above|greater\s+than|more\s+than|below|less\s+than|under|over|at\s+most|no\s+more\s+than|not\s+more\s+than|must\s+not\s+exceed|up\s+to)\s+(\d+(?:\.\d+)?)(?!\s*%)/i,
        op: (m) => parseOp(m[1]),
        val: (m) => Number.parseFloat(m[2]),
      },
      {
        re: /\b(at\s+least|not\s+below|no\s+less\s+than|not\s+less\s+than|strictly\s+(?:above|greater\s+than|more\s+than|below|less\s+than)|above|greater\s+than|more\s+than|below|less\s+than|at\s+most|no\s+more\s+than|not\s+more\s+than|must\s+not\s+exceed|up\s+to)\s+(\d+(?:\.\d+)?)\s*(?:(?:cumulative|aggregate|overall)\s+)?c?gpa\b(?!\s*%)/i,
        op: (m) => parseOp(m[1]),
        val: (m) => Number.parseFloat(m[2]),
      },
      {
        re: /\b(?:minimum|min\.?)\s+(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s*(?:(?:is|was|has\s+been)\s+(?:now\s+)?)?(?:required\s+is|lowered\s+to|raised\s+to|revised(?:\s+(?:down|up))?\s+to|updated(?:\s+(?:down|up))?\s+to|changed\s+to|set\s+to|corrected\s+to|reduced\s+to|increased\s+to|adjusted\s+to|of|is|:)?\s*(?:>=|>|<=|<|==|=)?\s*(\d+(?:\.\d+)?)(?!\s*%)/i,
        op: () => '>=',
        val: (m) => Number.parseFloat(m[1]),
      },
      {
        re: /\b(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s*(?:(?:is|was|has\s+been)\s+(?:now\s+)?)?(?:lowered\s+to|raised\s+to|revised(?:\s+(?:down|up))?\s+to|updated(?:\s+(?:down|up))?\s+to|changed\s+to|set\s+to|corrected\s+to|reduced\s+to|increased\s+to|adjusted\s+to)\s*(\d+(?:\.\d+)?)(?!\s*%)/i,
        op: () => '>=',
        val: (m) => Number.parseFloat(m[1]),
      },
      {
        re: /\bcut[\s-]?off\s+(?:of|is|:)?\s*(\d+(?:\.\d+)?)\s*(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\b/i,
        op: () => '>=',
        val: (m) => Number.parseFloat(m[1]),
      },
      {
        re: /\b(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s+(?:of\s+)?(\d+(?:\.\d+)?)\s*(\+|or\s+higher|or\s+above)/i,
        op: () => '>=',
        val: (m) => Number.parseFloat(m[1]),
      },
    ];

    for (const p of cgpaPatterns) {
      const match = text.match(p.re);
      if (match) {
        const value = p.val(match);
        if (Number.isFinite(value)) {
          const scale = detectCgpaScale(text, match.index ?? 0, match[0].length);
          // Check branch-specific exception with an alternate CGPA threshold (e.g., "except for ECE students who need CGPA >= 7.0").
          const branchOverrideMatch = text.match(
            /\bexcept(?:\s+for)?\s+([^.,;\n]+?)\s+(?:who\s+)?(?:need|require|must\s+have)\s+(?:(?:a\s+)?(?:minimum|min\.?)\s+)?(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s*(?:of\s+|is\s+|:\s*)?(>=|>|<=|<|==|=|at\s+least|not\s+below|strictly\s+above|above|more\s+than)?\s*(\d+(?:\.\d+)?)/i,
          );
          let branchOverride: ExtractedPolicyRule['branchOverride'] | undefined;
          if (branchOverrideMatch?.[1] && branchOverrideMatch?.[3]) {
            const branches = findBranchCodes(branchOverrideMatch[1]);
            const ovVal = Number.parseFloat(branchOverrideMatch[3]);
            if (branches.length > 0 && Number.isFinite(ovVal)) {
              branchOverride = {
                branches,
                op: parseOp(branchOverrideMatch[2]),
                value: ovVal,
              };
            }
          }
          rules.push({
            docId: doc.id,
            docIndex: index,
            authority: ruleAuthority,
            company: companyName,
            key: 'cgpa',
            op: p.op(match),
            value,
            rawText: match[0],
            supersedes,
            ...(scale ? { scale } : {}),
            ...(branchOverride ? { branchOverride } : {}),
          });
          break;
        }
      }
    }
  }

  // 2. Active backlogs requirement
  const zeroBacklogMatch =
    text.match(
      /\b(?:zero|no|0|nil|without(?:\s+any)?)\s+(?:active\s+|current(?:\/live)?\s+|live\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?|supplementary\s+exams?\s+pending)\b/i,
    ) ??
    text.match(
      /\b(?:active\s+|current(?:\/live)?\s+|live\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)(?:\s+(?:count|allowed|permitted))?\s*(?:must\s+be|should\s+be|shall\s+be|needs?\s+to\s+be|is|are|:|==|=)\s*(?:0|zero|nil|none(?:\s+allowed)?|not\s+allowed|not\s+permitted|disallowed|prohibited)\b/i,
    ) ??
    text.match(
      /\b(?:active\s+|current(?:\/live)?\s+|live\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)\s+(?:are\s+)?(?:not\s+allowed|not\s+permitted|disallowed|prohibited|none\s+allowed)\b/i,
    ) ??
    text.match(
      /\b(?:cleared?|clear)\s+all\s+(?:\w+\s+)?(?:backlogs?|arrears?)\b|\bbacklog[\s-]?free\b|\b(?:backlogs?|arrears?)\s+(?:must|should)\s+(?:all\s+)?be\s+cleared\b/i,
    );
  if (zeroBacklogMatch) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'active_backlogs',
      op: '==',
      value: 0,
      rawText: zeroBacklogMatch[0],
      supersedes,
    });
  } else {
    const backlogBoundBefore = text.match(
      /\b(at\s+most|max(?:imum)?(?:\s+of)?|up\s+to|no\s+more\s+than|not\s+more\s+than|(?:must|shall|should)\s+not\s+exceed|not\s+exceed(?:ing)?|strictly\s+(?:below|less\s+than)|fewer\s+than|less\s+than|below|<=|<)\s*(\d+)\s+(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)\b/i,
    );
    const backlogBoundAfter = text.match(
      /\b(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)(?:\s+(?:count|allowed|permitted))?\s*(?:(?:must|shall|should)\s+be\s+|is\s+|are\s+|:\s*)?(must\s+not\s+exceed|shall\s+not\s+exceed|should\s+not\s+exceed|not\s+exceed(?:ing)?|at\s+most|no\s+more\s+than|not\s+more\s+than|up\s+to|strictly\s+(?:below|less\s+than)|fewer\s+than|less\s+than|below|<=|<|==|=)\s*(\d+)\b/i,
    );
    const backlogAllowedMatch = text.match(
      /\b(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)\s+(?:allowed|permitted)\s*[:=]\s*(\d+)\b/i,
    );
    const backlogBoundMatch = backlogBoundBefore ?? backlogBoundAfter;

    if (backlogBoundMatch) {
      const rawOp = backlogBoundMatch[1].replace(/^maximum(?:\s+of)?$/i, 'max');
      const op = parseOp(rawOp);
      const value = Number.parseInt(backlogBoundMatch[2], 10);
      if (Number.isFinite(value)) {
        rules.push({
          docId: doc.id,
          docIndex: index,
          authority: ruleAuthority,
          company: companyName,
          key: 'active_backlogs',
          op,
          value,
          rawText: backlogBoundMatch[0],
          supersedes,
        });
      }
    } else if (backlogAllowedMatch) {
      const value = Number.parseInt(backlogAllowedMatch[1], 10);
      if (Number.isFinite(value)) {
        rules.push({
          docId: doc.id,
          docIndex: index,
          authority: ruleAuthority,
          company: companyName,
          key: 'active_backlogs',
          op: '<=',
          value,
          rawText: backlogAllowedMatch[0],
          supersedes,
        });
      }
    }
  }

  // 2b. History of backlogs prohibition (e.g. "zero history of backlogs permitted")
  const noHistoryBacklogMatch = text.match(
    /\b(?:zero|no|0)\s+history\s+of\s+(?:backlogs?|arrears?)\b|\bno\s+past\s+(?:or\s+(?:current|active)\s+)?(?:backlogs?|arrears?)\b/i,
  );
  if (noHistoryBacklogMatch) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'history_backlogs',
      op: '==',
      value: 0,
      rawText: noHistoryBacklogMatch[0],
      supersedes,
    });
  }

  // 3. Attendance requirement (e.g., "Attendance >= 75%", "minimum attendance of 80%")
  const attMatch =
    text.match(/\battendance\s*(?:(?:must|should|shall)\s+be\s+|required\s+is\s+|is\s+|:)?\s*(>=|>|<=|<)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(?:minimum|min\.?|at\s+least)\s+attendance\s*(?:of|is|:)?\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\battendance\s+(?:of\s+|is\s+)?(?:at\s+least|not\s+below|above|more\s+than)\s+(\d+(?:\.\d+)?)\s*%?/i);
  if (attMatch) {
    const hasOp = /^(>=|>|<=|<)$/.test(attMatch[1]);
    const op = hasOp ? parseOp(attMatch[1]) : /\b(?:above|more\s+than)\b/i.test(attMatch[0]) ? '>' : '>=';
    const value = Number.parseFloat(hasOp ? attMatch[2] : attMatch[1]);
    if (Number.isFinite(value)) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'attendance',
        op,
        value,
        rawText: attMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  // 3b. Separate 10th & 12th percentage requirements (never collapse into aggregate percentage)
  const tenthPolicyMatch =
    text.match(/\b(?:10th|tenth|ssc|xth|class\s*(?:10|x))\s*(?:grade\s+|board\s+)?(?:percentage|aggregate|marks?|score)?\s*(?:(?:must|should|shall)\s+be\s+|required\s+is\s+|is\s+|:)?\s*(>=|>|<=|<|==|=)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(?:minimum|min\.?|at\s+least)\s+(?:10th|tenth|ssc|xth|class\s*(?:10|x))\s*(?:percentage|marks?|score)?\s*(?:of|is|:)?\s*(\d+(?:\.\d+)?)\s*%/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*%\s+(?:in\s+)?(?:10th|tenth|ssc|xth|class\s*(?:10|x))\b/i);
  if (tenthPolicyMatch) {
    const hasOp = /^(>=|>|<=|<|==|=)$/.test(tenthPolicyMatch[1]);
    const op = hasOp ? parseOp(tenthPolicyMatch[1]) : '>=';
    const value = Number.parseFloat(hasOp ? tenthPolicyMatch[2] : tenthPolicyMatch[1]);
    if (Number.isFinite(value)) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'tenth_percentage',
        op,
        value,
        rawText: tenthPolicyMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  const twelfthPolicyMatch =
    text.match(/\b(?:12th|twelfth|hsc|xiith|class\s*(?:12|xii))\s*(?:grade\s+|board\s+)?(?:percentage|aggregate|marks?|score)?\s*(?:(?:must|should|shall)\s+be\s+|required\s+is\s+|is\s+|:)?\s*(>=|>|<=|<|==|=)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(?:minimum|min\.?|at\s+least)\s+(?:12th|twelfth|hsc|xiith|class\s*(?:12|xii))\s*(?:percentage|marks?|score)?\s*(?:of|is|:)?\s*(\d+(?:\.\d+)?)\s*%/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*%\s+(?:in\s+)?(?:12th|twelfth|hsc|xiith|class\s*(?:12|xii))\b/i);
  if (twelfthPolicyMatch) {
    const hasOp = /^(>=|>|<=|<|==|=)$/.test(twelfthPolicyMatch[1]);
    const op = hasOp ? parseOp(twelfthPolicyMatch[1]) : '>=';
    const value = Number.parseFloat(hasOp ? twelfthPolicyMatch[2] : twelfthPolicyMatch[1]);
    if (Number.isFinite(value)) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'twelfth_percentage',
        op,
        value,
        rawText: twelfthPolicyMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  // 3c. Aggregate percentage requirement (exclude attendance, 10th, and 12th clauses)
  const textWithoutAttendance = text
    .replace(/\battendance\b[^.;\n,]*%?/gi, ' ')
    .replace(/\b(?:10th|tenth|ssc|xth|class\s*(?:10|x)|12th|twelfth|hsc|xiith|class\s*(?:12|xii))\s*(?:grade\s+|board\s+)?(?:percentage|aggregate|marks?|score)?\s*(?:(?:must|should|shall)\s+be\s+|required\s+is\s+|is\s+|:)?\s*(?:>=|>|<=|<|==|=)?\s*\d+(?:\.\d+)?\s*%?/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*%\s+(?:in\s+)?(?:10th|tenth|ssc|xth|class\s*(?:10|x)|12th|twelfth|hsc|xiith|class\s*(?:12|xii))\b/gi, ' ');
  const pctMatch =
    textWithoutAttendance.match(/\b(?:percentage|aggregate(?:\s+(?:score|percentage|marks?))?|marks?)\s*(?:(?:must|should|shall)\s+be\s+|required\s+is\s+|is\s+)?(>=|>|<=|<)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    textWithoutAttendance.match(/\b(?:minimum|min\.?|at\s+least)\s+(?:(?:aggregate|overall)\s+(?:score|percentage|marks?)\s+(?:required\s+)?(?:is|of|:)?\s*)?(\d+(?:\.\d+)?)\s*%/i) ??
    textWithoutAttendance.match(/\b(?:percentage|aggregate(?:\s+(?:score|percentage|marks?))?)\s*(?:of|is|:|required\s+is)\s*(\d+(?:\.\d+)?)\s*%/i);
  if (pctMatch) {
    const hasOp = /^(>=|>|<=|<)$/.test(pctMatch[1]);
    const op = hasOp ? parseOp(pctMatch[1]) : '>=';
    const value = Number.parseFloat(hasOp ? pctMatch[2] : pctMatch[1]);
    if (Number.isFinite(value)) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'percentage',
        op,
        value,
        rawText: pctMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  // 4. Graduation year requirement (e.g., "2026 batch only", "2026 graduating batch", "graduating in 2026")
  const gradMatch = text.match(
    /\b(?:batch\s+of\s+|class\s+of\s+|graduating\s+in\s+|graduation\s+year\s*(?:is|of|:|=|==)?\s*)?(20\d{2})\s*(?:(?:graduating\s+)?batch|graduates?|pass(?:ing)?[\s-]?out)?\b/i,
  );
  if (
    gradMatch &&
    /\b(?:batch|class\s+of|graduat|pass(?:ing)?[\s-]?out)\b/i.test(text)
  ) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'graduation_year',
      op: '==',
      value: Number.parseInt(gradMatch[1], 10),
      rawText: gradMatch[0],
      supersedes,
    });
  }

  // 5. Branch restriction (e.g., "only CSE and IT branches", "branches: CSE, ECE")
  const branchLineMatch = text.match(
    /\b(?:allowed\s+branches?|branches?\s*(?:allowed|eligible)?\s*:|only\s+(?:for\s+)?(?:students\s+(?:from|in)\s+)?)\s*([A-Z,\s/&]+(?:\s+branch(?:es)?)?)/i,
  );
  if (branchLineMatch) {
    const branches = Array.from(
      new Set(
        (branchLineMatch[1].match(/\b(?:CSE|CS|IT|ECE|EEE|EE|ME|CE|AI|DS|ML)\b/gi) ?? []).map((b) =>
          b.toUpperCase(),
        ),
      ),
    );
    if (branches.length > 0) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'branch',
        op: 'in',
        value: branches,
        rawText: branchLineMatch[0],
        supersedes,
      });
    }
  }

  // 5b. Branch restriction fallback: "open to CSE and IT branches only", "Mechanical not eligible"
  if (
    !rules.some((r) => r.key === 'branch') &&
    /\b(?:branch(?:es)?|department|stream)\b/i.test(text) &&
    /\b(?:only|restricted|limited|open\s+to|allowed|eligible)\b/i.test(text) &&
    !/\ball\s+branches\b/i.test(text)
  ) {
    const codes = findBranchCodes(text);
    if (codes.length > 0) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'branch',
        op: 'in',
        value: codes,
        rawText: codes.join(','),
        supersedes,
      });
    }
  }

  // 6. Internship requirement
  const internPolicyMatch = text.match(
    /\b(?:completed\s+(?:a\s+|an\s+)?(?:summer\s+|industrial\s+|prior\s+|mandatory\s+)?internship|internship\s+(?:is\s+)?(?:required|mandatory)|must\s+have\s+(?:a\s+|an\s+)?(?:completed\s+)?(?:\w+\s+)?internship)\b/i,
  );
  if (internPolicyMatch) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'internship',
      op: '==',
      value: 1,
      rawText: internPolicyMatch[0],
      supersedes,
    });
  }

  // 7. Certification requirement
  const certGenericStop = /^(?:official|valid|required|mandatory|final|relevant|professional|industry|any|prior|active|a|an|the|and|or|with|no)$/i;
  const certBeforeMatch = text.match(/\b([A-Za-z][A-Za-z0-9+.#-]{1,15})\s+certif(?:ication|icate)\b/i);
  const certAfterMatch = text.match(/\bcertif(?:ication|icate)\s+in\s+([A-Za-z][A-Za-z0-9+.#-]{1,15})\b/i);
  if (certBeforeMatch && !certGenericStop.test(certBeforeMatch[1])) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'certification',
      op: '==',
      value: certBeforeMatch[1].toUpperCase(),
      rawText: certBeforeMatch[0],
      supersedes,
    });
  } else if (certAfterMatch && !certGenericStop.test(certAfterMatch[1])) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'certification',
      op: '==',
      value: certAfterMatch[1].toUpperCase(),
      rawText: certAfterMatch[0],
      supersedes,
    });
  } else if (/\bcertif(?:ication|icate)\s+(?:is\s+)?(?:required|mandatory)\b/i.test(text)) {
    const m = text.match(/\bcertif(?:ication|icate)\s+(?:is\s+)?(?:required|mandatory)\b/i)!;
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'certification',
      op: '==',
      value: 'REQUIRED',
      rawText: m[0],
      supersedes,
    });
  }

  // 8. Registration / application deadline requirement
  const deadlineRe = new RegExp(
    `\\b(?:registr(?:ation|ered)|apply|application|submi(?:t|ssion))\\s+(before|by|on\\s+or\\s+before|no\\s+later\\s+than)\\s+(${DATE_TOKEN_PATTERN})\\b`,
    'i',
  );
  const deadlineMatch = text.match(deadlineRe);
  if (deadlineMatch?.[1] && deadlineMatch?.[2]) {
    const op: ComparisonOp = /^before$/i.test(deadlineMatch[1].trim()) ? '<' : '<=';
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'deadline',
      op,
      value: deadlineMatch[2].replace(/\//g, '-'),
      rawText: deadlineMatch[0],
      supersedes,
    });
  }

  // 9. Safety net (never false-eligible on unparsed substantive requirements)
  const unparsedMatch = text.match(
    /\b(?:service\s+bond|bond\s+agreement|bond\s+of\s+\d|valid\s+passport|passport\s+required|visa\s+required|work\s+authorization|citizenship|language\s+proficiency|fluent\s+in\s+\w+|disciplinary\s+action|no\s+disciplinary|\d+\s+years?\s+of\s+experience|prior\s+work\s+experience|portfolio\s+(?:required|link)|github\s+profile|leetcode\s+rating|research\s+paper|publication\s+required|no\s+(?:study\s+|education\s+)?gap|gap\s+year|age\s+(?:limit|below|under|<=|>=|<|>|at\s+most|at\s+least)|medical\s+fitness|willing\s+to\s+relocate|driving\s+licen[cs]e|security\s+clearance|background\s+check)\b/i,
  );
  if (unparsedMatch) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'unparsed_requirement',
      op: '==',
      value: 'UNSUPPORTED',
      rawText: unparsedMatch[0],
      supersedes,
    });
  }

  return rules;
}

function extractStudentFacts(
  doc: InputDocument,
  index: number,
  authority: AuthorityLevel,
  studentName: string | null,
  supersedes: string[],
): ExtractedStudentFact[] {
  if (authority === 'unofficial' || authority === 'draft_policy') {
    return [];
  }

  const rawText = doc.text;

  // Do not extract student facts from pure policy statements unless they name the student.
  if (studentName && !mentionsName(rawText, studentName)) {
    return [];
  }
  if (!studentName && POLICY_KEYWORD_RE.test(rawText)) {
    return [];
  }

  const text = stripFillerAdverbs(rawText);

  const factAuthority: ExtractedStudentFact['authority'] =
    authority === 'official_correction' || authority === 'policy_correction'
      ? 'official_correction'
      : 'official_record';

  const facts: ExtractedStudentFact[] = [];

  // 1. CGPA fact (handles CGPA/Aggregate GPA, pipe-delimited tables, integers & decimals, excludes percentages like "70%")
  const cgpaFactMatch =
    text.match(
      /\b(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s*(?:(?:is|was|has\s+been|stands)\s+(?:now\s+)?)?(?:updated|revised|corrected|amended|changed|adjusted|reduced|increased|set)(?:\s+(?:down|up))?\s+to\s+(\d+(?:\.\d+)?)(?!\s*%)/i,
    ) ??
    text.match(/\b(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s*(?:stands\s+at|is\s+now|now\s+is|now|of|is|:|=|\|)\s*(\d+(?:\.\d+)?)(?!\s*%)/i) ??
    text.match(/\b(?:scored|achieved|secured|obtained|holds|has)\s+(?:a\s+)?(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s+(?:of\s+)?(\d+(?:\.\d+)?)(?!\s*%)/i) ??
    text.match(/\b(?:scored|achieved|secured|obtained|holds|has)\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\b/i) ??
    text.match(/\b(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\s+(\d+(?:\.\d+)?)(?!\s*%)/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*(?:(?:aggregate|cumulative|overall)\s+)?c?gpa\b/i);

  if (cgpaFactMatch?.[1]) {
    const value = Number.parseFloat(cgpaFactMatch[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 10) {
      const scale = detectCgpaScale(text, cgpaFactMatch.index ?? 0, cgpaFactMatch[0].length);
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'cgpa',
        value,
        rawText: cgpaFactMatch[0],
        supersedes,
        ...(scale ? { scale } : {}),
      });
    }
  }

  // 2. Active backlogs fact (zero phrasings first so "no pending arrears" isn't misread as nonzero)
  const zeroMatch = text.match(
    /\b(?:no|zero|0|without(?:\s+any)?)\s+(?:history\s+of\s+|active\s+|current\s+|standing\s+|pending\s+|live\s+)*(?:backlogs?|arrears?|kts?|supplementary\s+exams?\s+pending|re[\s-]?exams?\s+pending)\b|\b(?:has\s+)?cleared\s+all\s+(?:her\s+|his\s+|their\s+|active\s+|pending\s+|standing\s+|live\s+)?(?:backlogs?|arrears?|kts?)\b|\bcleared\s+(?:the\s+|all\s+)?re[\s-]?exams?(?:\s+in\s+[A-Za-z0-9 &]+)?(?=[^.]*\b(?:0|zero|no|nil)\b|\s*[.;]|$)|\ball\s+(?:active\s+|pending\s+|standing\s+|live\s+)?(?:backlogs?|arrears?|kts?)\s+(?:are\s+|have\s+been\s+)?cleared\b|\b(?:history\s+of\s+|past\s+|previous\s+)?(?:backlogs?|arrears?|kts?)(?:\s+earlier)?\s*[,;:\-]?\s*(?:all|are\s+all|were\s+all|have\s+all\s+been)\s+cleared\b|\b(?:active\s+|pending\s+|standing\s+|live\s+)?(?:backlogs?|arrears?|kts?)\s+count\s*(?:is|are|:|=|\|)\s*(?:now\s+)?(?:0|zero|none)\b|\b(?:active\s+|current\s+|standing\s+|pending\s+|live\s+)?(?:backlogs?|arrears?|kts?)(?:\s+remain)?\s*(?:is|are|:|=|\|)?\s*(?:now\s+)?(?:0|zero|none|nil)\b/i,
  );
  if (zeroMatch) {
    facts.push({
      docId: doc.id,
      docIndex: index,
      authority: factAuthority,
      student: studentName,
      key: 'active_backlogs',
      value: 0,
      rawText: zeroMatch[0],
      supersedes,
    });
  } else {
    const countMatch =
      text.match(/\b(?:has|with|carries|now\s+has)(?:\s+(?:only|now))?\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|an|a)\s+(?:active\s+|current\s+|standing\s+|pending\s+|live\s+)*(?:backlogs?|arrears?|kts?|supplementary\s+exams?\s+(?:still\s+)?(?:pending|uncleared|not\s+cleared)|re[\s-]?exams?\s+(?:still\s+)?(?:pending|uncleared|not\s+cleared))\b/i) ??
      text.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:active\s+|current\s+|standing\s+|pending\s+|live\s+)*(?:backlogs?|arrears?|kts?|supplementary\s+exams?\s+(?:still\s+)?(?:pending|uncleared|not\s+cleared)|re[\s-]?exams?\s+(?:still\s+)?(?:pending|uncleared|not\s+cleared))\b/i) ??
      text.match(/\b(?:active\s+|current\s+|standing\s+|pending\s+|live\s+)?(?:backlogs?|arrears?|kts?)(?:\s+count)?\s*(?:is|are|:|=|\|)?\s*(?:now\s+|only\s+)?(\d{1,2})\b/i) ??
      text.match(/\bfailed\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|an|a)\s+(?:subjects?|courses?|papers?)\b(?=[^.]*\b(?:not\s+cleared|uncleared|pending)\b)/i);

    if (countMatch?.[1]) {
      const rawToken = countMatch[1].toLowerCase();
      const value = rawToken in WORD_NUMBERS ? WORD_NUMBERS[rawToken] : Number.parseInt(rawToken, 10);
      if (Number.isFinite(value) && value >= 0) {
        facts.push({
          docId: doc.id,
          docIndex: index,
          authority: factAuthority,
          student: studentName,
          key: 'active_backlogs',
          value,
          rawText: countMatch[0],
          supersedes,
        });
      }
    } else {
      // Numberless nonzero phrasing, e.g. "has pending arrears" or "has active backlog"
      const implicitOneMatch = text.match(
        /\b(?:has|with|carries|currently\s+has|now\s+has)\s+(?:active|current|standing|pending|live)\s+(?:backlogs?|arrears?|kts?)\b/i,
      );
      if (implicitOneMatch) {
        facts.push({
          docId: doc.id,
          docIndex: index,
          authority: factAuthority,
          student: studentName,
          key: 'active_backlogs',
          value: 1,
          rawText: implicitOneMatch[0],
          supersedes,
        });
      }
    }
  }

  // 2b. History of arrears/backlogs fact
  const historyMatch = text.match(
    /\bhistory\s+of\s+(?:backlogs?|arrears?)\s*(?:is|are|:|=)?\s*(\d+|none|zero|no)\b/i,
  );
  if (historyMatch?.[1]) {
    const tok = historyMatch[1].toLowerCase();
    const val = tok === 'none' || tok === 'zero' || tok === 'no' ? 0 : Number.parseInt(tok, 10);
    if (Number.isFinite(val) && val >= 0) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'history_backlogs',
        value: val,
        rawText: historyMatch[0],
        supersedes,
      });
    }
  }

  // 3. Attendance fact
  const attFactMatch =
    text.match(/\battendance\s*(?:percentage\s*)?(?:is|of|:|=|\|)?\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*%\s*attendance\b/i);
  if (attFactMatch?.[1]) {
    const value = Number.parseFloat(attFactMatch[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'attendance',
        value,
        rawText: attFactMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  // 3b. Separate 10th & 12th percentage facts
  const tenthFactMatch =
    text.match(/\b(?:10th|tenth|ssc|xth|class\s*(?:10|x))\s*(?:percentage|aggregate|marks?|score)?\s*(?:is|of|:|=)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*%\s+(?:in\s+)?(?:10th|tenth|ssc|xth|class\s*(?:10|x))\b/i);
  if (tenthFactMatch?.[1]) {
    const value = Number.parseFloat(tenthFactMatch[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'tenth_percentage',
        value,
        rawText: tenthFactMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  const twelfthFactMatch =
    text.match(/\b(?:12th|twelfth|hsc|xiith|class\s*(?:12|xii))\s*(?:percentage|aggregate|marks?|score)?\s*(?:is|of|:|=)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*%\s+(?:in\s+)?(?:12th|twelfth|hsc|xiith|class\s*(?:12|xii))\b/i);
  if (twelfthFactMatch?.[1]) {
    const value = Number.parseFloat(twelfthFactMatch[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'twelfth_percentage',
        value,
        rawText: twelfthFactMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  // 3c. Percentage fact (skip attendance, 10th, and 12th percentages)
  const textWithoutAttFact = text
    .replace(/\battendance\b[^.;\n,]*%?/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*%\s*attendance\b/gi, ' ')
    .replace(/\b(?:10th|tenth|ssc|xth|class\s*(?:10|x)|12th|twelfth|hsc|xiith|class\s*(?:12|xii))\s*(?:percentage|aggregate|marks?|score)?\s*(?:is|of|:|=)\s*\d+(?:\.\d+)?\s*%?/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*%\s+(?:in\s+)?(?:10th|tenth|ssc|xth|class\s*(?:10|x)|12th|twelfth|hsc|xiith|class\s*(?:12|xii))\b/gi, ' ');
  const pctFactMatch =
    textWithoutAttFact.match(/\b(?:percentage|aggregate|marks?)\s*(?:of|is|:|=)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    textWithoutAttFact.match(/\b(\d+(?:\.\d+)?)\s*%(?:\s+(?:aggregate|percentage|overall)\b)?/i);
  if (pctFactMatch?.[1]) {
    const value = Number.parseFloat(pctFactMatch[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'percentage',
        value,
        rawText: pctFactMatch[0],
        supersedes,
        scale: 'pct',
      });
    }
  }

  // 4. Graduation year fact
  const gradFactMatch = text.match(
    /\b(?:batch\s+of\s+|class\s+of\s+|graduating\s+in\s+|graduation\s+year\s*(?:is|of|:|=)\s*)(20\d{2})\b|\b(20\d{2})\s+(?:graduating\s+)?batch\b/i,
  );
  if (gradFactMatch) {
    const rawYear = gradFactMatch[1] ?? gradFactMatch[2];
    const value = Number.parseInt(rawYear, 10);
    if (Number.isFinite(value)) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'graduation_year',
        value,
        rawText: gradFactMatch[0],
        supersedes,
      });
    }
  }

  // 5. Branch fact (require uppercase branch token to avoid false positives like "in it")
  const branchFactMatch = text.match(
    /\b(?:[Bb]ranch|[Dd]epartment|[Mm]ajor|[Dd]ept\.?|from|in)\s*(?:is|:|=)?\s*(CSE|CS|IT|ECE|EEE|EE|MECH|ME|CIVIL|CE|CHEM|CHE|AI|DS|ML)\b/,
  );
  if (branchFactMatch?.[1]) {
    facts.push({
      docId: doc.id,
      docIndex: index,
      authority: factAuthority,
      student: studentName,
      key: 'branch',
      value: canonicalBranch(branchFactMatch[1]),
      rawText: branchFactMatch[0],
      supersedes,
    });
  }

  if (!facts.some((f) => f.key === 'branch') && /\b(?:branch|department|stream|enrolled|studies|studying|pursuing|belongs?)\b/i.test(text)) {
    const codes = findBranchCodes(text);
    if (codes.length === 1) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'branch',
        value: codes[0],
        rawText: codes[0],
        supersedes,
      });
    }
  }

  // 6. Internship fact
  const internNegMatch = text.match(
    /\b(?:has\s+not|have\s+not|did\s+not|not|never|without)\s+(?:completed|done|finished|have|hold)(?:\s+(?:a|an|any))?(?:\s+(?:summer|industrial|prior))?\s+internship\b|\bno\s+(?:prior\s+|summer\s+|industrial\s+)?internship\b/i,
  );
  if (internNegMatch) {
    facts.push({
      docId: doc.id,
      docIndex: index,
      authority: factAuthority,
      student: studentName,
      key: 'internship',
      value: 0,
      rawText: internNegMatch[0],
      supersedes,
    });
  } else {
    const internPosMatch = text.match(
      /\b(?:completed|finished|done|has|holds)\s+(?:a\s+|an\s+)?(?:summer\s+|industrial\s+|prior\s+)?internship\b/i,
    );
    if (internPosMatch) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'internship',
        value: 1,
        rawText: internPosMatch[0],
        supersedes,
      });
    }
  }

  // 7. Certification fact
  const certNegMatch = text.match(
    /\b(?:does\s+not|do\s+not|did\s+not|has\s+not|no|not|without|lacks?)\s+(?:hold|have|completed|earned|possess|got|any)?\s*(?:an?\s+)?(?:([A-Za-z][A-Za-z0-9+.#-]{1,15})\s+)?certif(?:ication|icate)\b/i,
  );
  if (certNegMatch) {
    const certName = certNegMatch[1]?.toUpperCase();
    facts.push({
      docId: doc.id,
      docIndex: index,
      authority: factAuthority,
      student: studentName,
      key: 'certification',
      value: certName && !/^(?:ANY|A|AN|THE|VALID|OFFICIAL)$/i.test(certName) ? `NOT_${certName}` : 'NONE',
      rawText: certNegMatch[0],
      supersedes,
    });
  } else {
    const certPosMatch =
      text.match(/\b(?:holds?|has|completed|earned|possesses?)\s+(?:an?\s+)?([A-Za-z][A-Za-z0-9+.#-]{1,15})\s+certif(?:ication|icate)\b/i) ??
      text.match(/\bcertified\s+in\s+([A-Za-z][A-Za-z0-9+.#-]{1,15})\b/i);
    if (certPosMatch?.[1] && !/^(?:OFFICIAL|VALID|A|AN|THE|ANY)$/i.test(certPosMatch[1])) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'certification',
        value: certPosMatch[1].toUpperCase(),
        rawText: certPosMatch[0],
        supersedes,
      });
    }
  }

  // 8. Registration / submission date fact
  const regDateRe = new RegExp(`\\b(?:registered|applied|submitted)\\s+(?:on\\s+)?(${DATE_TOKEN_PATTERN})\\b`, 'i');
  const regDateMatch = text.match(regDateRe);
  if (regDateMatch?.[1]) {
    facts.push({
      docId: doc.id,
      docIndex: index,
      authority: factAuthority,
      student: studentName,
      key: 'deadline',
      value: regDateMatch[1].replace(/\//g, '-'),
      rawText: regDateMatch[0],
      supersedes,
    });
  }

  return facts;
}

function extractEffectiveWindow(text: string): {
  effectiveFrom: string | null;
  validUntil: string | null;
} {
  const fromRe = new RegExp(
    `\\b(?:effective(?:\\s+(?:from|on))?|valid\\s+from|starts?(?:\\s+on)?|in\\s+effect\\s+(?:from|on))\\s*:?\\s*(${DATE_TOKEN_PATTERN})\\b`,
    'i',
  );
  const untilRe = new RegExp(
    `\\b(?:valid\\s+(?:until|till|through|to)|expires?(?:\\s+on)?|ends?(?:\\s+on)?|effective\\s+(?:until|till|through))\\s*:?\\s*(${DATE_TOKEN_PATTERN})\\b`,
    'i',
  );

  const fromMatch = text.match(fromRe);
  const untilMatch = text.match(untilRe);

  return {
    effectiveFrom: fromMatch?.[1] ? fromMatch[1].replace(/\//g, '-') : null,
    validUntil: untilMatch?.[1] ? untilMatch[1].replace(/\//g, '-') : null,
  };
}

function extractDate(doc: InputDocument): string | null {
  if (doc.timestamp && !Number.isNaN(Date.parse(doc.timestamp))) {
    return doc.timestamp;
  }
  const isoMatch = doc.text.match(/\b(\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?Z?)?)\b/);
  if (isoMatch?.[1]) return isoMatch[1];

  const slashMatch = doc.text.match(/\b(\d{4}\/\d{2}\/\d{2})\b/);
  if (slashMatch?.[1]) return slashMatch[1].replace(/\//g, '-');

  const dmyDashMatch = doc.text.match(
    /\b(\d{1,2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*-\d{4})\b/i,
  );
  if (dmyDashMatch?.[1]) return dmyDashMatch[1].replace(/-/g, ' ');

  const namedMatch = doc.text.match(
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/i,
  );
  if (namedMatch?.[1]) return namedMatch[1];

  return null;
}

function policyFieldName(key: ExtractedPolicyRule['key']): string {
  switch (key) {
    case 'cgpa':
      return 'min_cgpa';
    case 'active_backlogs':
      return 'max_backlogs';
    case 'history_backlogs':
      return 'max_history_backlogs';
    case 'percentage':
      return 'min_percentage';
    case 'tenth_percentage':
      return 'min_tenth_percentage';
    case 'twelfth_percentage':
      return 'min_twelfth_percentage';
    case 'attendance':
      return 'min_attendance';
    case 'internship':
      return 'internship_required';
    case 'certification':
      return 'certification_required';
    case 'deadline':
      return 'registration_deadline';
    case 'unparsed_requirement':
      return 'unparsed_requirement';
    default:
      return key;
  }
}

function extractOtherDriveName(text: string): string | null {
  const match = text.match(
    /\b(?:draft\s+policy|final\s+policy|policy|revised\s+policy|updated\s+policy)?\s*[:\-]?\s*([A-Z][a-zA-Z0-9&._-]*(?:[ \t]+[A-Z][a-zA-Z0-9&._-]*){0,3})\s+(?:requires?|cut[\s-]?off|policy|must\s+have|minimum|eligibility|final\s+notice|draft\s+notice)\b/i,
  );
  if (!match?.[1]) return null;
  const parts = match[1].trim().split(/\s+/);
  while (parts.length > 0 && COMPANY_STOP_WORDS.has(parts[0].toLowerCase())) {
    parts.shift();
  }
  while (parts.length > 0 && COMPANY_STOP_WORDS.has(parts[parts.length - 1].toLowerCase())) {
    parts.pop();
  }
  if (parts.length === 0) return null;
  return parts.join(' ');
}

function toStructuredRecords(
  extractedDoc: ExtractedDocument,
  rawDoc: InputDocument,
  date: string | null,
): StructuredRecord[] {
  const replaces = extractedDoc.supersedes[0] ?? null;
  const selfWithdrawn =
    /\b(?:this\s+(?:notice|policy|circular|memo|draft)\s+(?:now\s+)?(?:stands|is)\s+(?:withdrawn|cancelled|canceled|revoked)|policy\s+(?:is|stands)\s+(?:withdrawn|cancelled|canceled|expired))\b/i.test(
      rawDoc.text,
    );

  if (extractedDoc.authority === 'unofficial') {
    return [
      {
        id: extractedDoc.id,
        kind: 'noise',
        status_label: 'unknown',
        authority: 'unofficial',
        subject: null,
        field: 'unknown',
        value: null,
        replaces,
        date,
      },
    ];
  }

  const out: StructuredRecord[] = [];
  const policyStatus: PolicyStatusLabel = selfWithdrawn
    ? 'withdrawn'
    : extractedDoc.authority === 'draft_policy'
      ? 'draft'
      : extractedDoc.authority === 'final_policy' || extractedDoc.authority === 'policy_correction'
        ? 'final'
        : 'unknown';

  for (const rule of extractedDoc.policyRules) {
    out.push({
      id: rule.docId,
      kind: extractedDoc.authority === 'policy_correction' ? 'correction' : 'policy',
      status_label: policyStatus,
      authority: 'official',
      subject: rule.company,
      field: policyFieldName(rule.key),
      value: rule.value,
      replaces,
      date,
      ...(extractedDoc.effectiveFrom ? { effectiveFrom: extractedDoc.effectiveFrom } : {}),
      ...(extractedDoc.validUntil ? { validUntil: extractedDoc.validUntil } : {}),
    });
  }

  for (const fact of extractedDoc.studentFacts) {
    out.push({
      id: fact.docId,
      kind: fact.authority === 'official_correction' ? 'correction' : 'student_fact',
      status_label: 'unknown',
      authority: 'official',
      subject: fact.student,
      field: fact.key,
      value: fact.value,
      replaces,
      date,
    });
  }

  // Emit a policy record with the detected drive name even if it belongs to another drive,
  // so the resolver can explicitly record it in "ignored" for rule 5.
  if (out.length === 0) {
    const otherDrive =
      extractedDoc.authority === 'final_policy' ||
      extractedDoc.authority === 'draft_policy' ||
      extractedDoc.authority === 'policy_correction'
        ? extractOtherDriveName(rawDoc.text)
        : null;

    if (otherDrive) {
      out.push({
        id: extractedDoc.id,
        kind: 'policy',
        status_label: policyStatus,
        authority: 'official',
        subject: otherDrive,
        field: 'policy',
        value: null,
        replaces,
        date,
      });
    }
  }

  return out;
}

const NAME_TOKEN = "[A-Z][a-zA-Z.'-]*";
const NAME_STOP_WORDS = new Set([
  'Official', 'Corrected', 'Revised', 'Draft', 'Final', 'Policy', 'Record', 'Document',
  'Student', 'Students', 'Candidate', 'Candidates', 'Applicant', 'Applicants', 'Notice',
  'Update', 'Correction', 'Corrigendum', 'Erratum', 'Errata', 'Amendment', 'Circular',
  'Memo', 'Drive', 'Eligibility', 'Criteria', 'Minimum', 'Maximum', 'Min', 'Max',
  'Required', 'Overall', 'Cumulative', 'Aggregate', 'Active', 'Pending', 'Standing',
  'Current', 'Live', 'History', 'Zero', 'No', 'Average', 'The', 'Her', 'His', 'Their',
  'Registrar', 'Amended', 'Exam', 'Cell', 'Placement', 'Office', 'Registry', 'Per',
  'Note', 'Dept', 'Transfer', 'Initial',
]);

function extractNamedStudent(rawText: string): string | null {
  const text = stripFillerAdverbs(rawText);
  const full = `((?:${NAME_TOKEN}\\s+){0,2}${NAME_TOKEN})`;
  const patterns: RegExp[] = [
    new RegExp(`\\b(?:Transcript(?:\\s*\\([^)]+\\))?|Record|Profile|Sheet|Report|Name|Summary|Card|Extract|Registrar|Exam\\s+Cell|Exam\\s+Office|Exam\\s+Controller|Academic\\s+Summary|Academic\\s+Record|Student\\s+Record|Student\\s+Sheet|Student\\s+Card|Grade\\s+Card|Grade\\s+Sheet|Transfer\\s+Grade\\s+Sheet|Exam\\s+Cell\\s+Status)\\s*[-:|]\\s*${full}\\s*(?:[:|,\\-]|$)`),
    new RegExp(`\\b${full}(?:'s)?\\s+(?:(?:aggregate|cumulative|overall)\\s+)?(?:CGPA|GPA)\\b`),
    new RegExp(
      `\\b${full}\\s+(?:has|holds|scored|achieved|carries|currently\\s+has|now\\s+has|cleared|is\\s+enrolled|belongs)\\b`,
    ),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.[1]) continue;
    const tokens = match[1].split(/\s+/);
    while (tokens.length > 0 && NAME_STOP_WORDS.has(tokens[0])) tokens.shift();
    if (tokens.length > 0) return tokens.join(' ');
  }
  return null;
}

/** Same person if one name's tokens are a subset of the other's ("Asha" ~ "Asha Rao"; "Zoya Ali" != "Zoya Khan"). */
function sameStudent(a: string, b: string): boolean {
  const ta = a.toLowerCase().split(/\s+/).filter(Boolean);
  const tb = b.toLowerCase().split(/\s+/).filter(Boolean);
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  return small.every((t) => big.includes(t));
}

export function extractCase(normalized: NormalizedCase): ExtractionResult {
  const question = parseQuestion(normalized.question);
  const textById = new Map(normalized.documents.map((d) => [d.id, d.text]));
  const records: StructuredRecord[] = [];

  const hasExactCompanyPolicy =
    question.companyName !== null &&
    normalized.documents.some(
      (doc) =>
        !UNOFFICIAL_RE.test(doc.text) &&
        !DRAFT_POLICY_RE.test(doc.text) &&
        POLICY_KEYWORD_RE.test(doc.text) &&
        mentionsCompany(doc.text, question.companyName, false),
    );
  const allowCorporateSuffix = !hasExactCompanyPolicy;

  const otherStudentExists = normalized.documents.some((doc) => {
    if (POLICY_KEYWORD_RE.test(doc.text) || DRAFT_POLICY_RE.test(doc.text)) return false;
    const named = extractNamedStudent(doc.text);
    return named !== null && question.studentName !== null && !sameStudent(named, question.studentName);
  });

  const documents: ExtractedDocument[] = normalized.documents.map((doc, index) => {
    const supersedes = extractSupersedes(doc.text, doc.id, normalized.validDocIds);
    const explicitStudentInDoc = extractNamedStudent(doc.text);
    const mentionsTargetStudent = mentionsName(doc.text, question.studentName);
    const hasDifferentExplicitStudent =
      explicitStudentInDoc !== null &&
      question.studentName !== null &&
      !sameStudent(explicitStudentInDoc, question.studentName);

    // Allow explicit corrections (e.g., "Official correction to D2: CGPA is 6.8") to inherit target context
    // ONLY when the correction does not name a different student or company.
    const inheritsCompany = supersedes.some((id) =>
      mentionsCompany(textById.get(id) ?? '', question.companyName, allowCorporateSuffix),
    );
    const inheritsStudent =
      !hasDifferentExplicitStudent &&
      supersedes.some((id) => mentionsName(textById.get(id) ?? '', question.studentName));

    const initialAuthority = classifyAuthority(doc, false);
    const effectiveCompany =
      inheritsCompany && !mentionsCompany(doc.text, question.companyName, allowCorporateSuffix)
        ? null
        : question.companyName;

    const policyRules = extractPolicyRules(
      doc,
      index,
      initialAuthority,
      effectiveCompany,
      supersedes,
      allowCorporateSuffix,
    ).map((r) => ({ ...r, company: question.companyName }));

    const authority =
      initialAuthority === 'unofficial' || initialAuthority === 'draft_policy'
        ? initialAuthority
        : classifyAuthority(doc, policyRules.length > 0);

    // If a non-policy, non-draft official record has no student name at all and no other student
    // appears anywhere in the packet, allow extracting its facts for the single target student.
    const anonymousSingleStudentFact =
      !hasDifferentExplicitStudent &&
      !mentionsTargetStudent &&
      !otherStudentExists &&
      policyRules.length === 0 &&
      !POLICY_KEYWORD_RE.test(doc.text) &&
      !DRAFT_POLICY_RE.test(doc.text) &&
      initialAuthority !== 'unofficial' &&
      !mentionsCompany(doc.text, question.companyName, allowCorporateSuffix) &&
      question.studentName !== null;

    // Keep actual subject name for same-subject enforcement in resolver.
    const recordStudentSubject = mentionsTargetStudent
      ? question.studentName
      : hasDifferentExplicitStudent
        ? explicitStudentInDoc
        : inheritsStudent || anonymousSingleStudentFact
          ? question.studentName
          : question.studentName;

    const extractStudentArg =
      hasDifferentExplicitStudent
        ? explicitStudentInDoc
        : (inheritsStudent || anonymousSingleStudentFact) && !mentionsTargetStudent
          ? null
          : question.studentName;

    const studentFacts =
      policyRules.length > 0 && !mentionsTargetStudent
        ? []
        : extractStudentFacts(
            doc,
            index,
            authority,
            extractStudentArg,
            supersedes,
          ).map((f) => ({ ...f, student: recordStudentSubject }));

    const window = extractEffectiveWindow(doc.text);
    const extractedDoc: ExtractedDocument = {
      id: doc.id,
      index,
      text: doc.text,
      authority,
      supersedes,
      policyRules,
      studentFacts,
      ...(window.effectiveFrom ? { effectiveFrom: window.effectiveFrom } : {}),
      ...(window.validUntil ? { validUntil: window.validUntil } : {}),
    };

    records.push(...toStructuredRecords(extractedDoc, doc, extractDate(doc)));
    return extractedDoc;
  });

  return { question, documents, records };
}

function normalizeLlmScale(scale: string | null | undefined): '4' | '10' | 'pct' | undefined {
  if (!scale) return undefined;
  const s = scale.trim().toLowerCase();
  if (s === '4' || s === '4.0' || s.includes('4-point') || s.includes('/4')) return '4';
  if (s === '10' || s === '10.0' || s.includes('10-point') || s.includes('/10')) return '10';
  if (s === 'pct' || s === 'percent' || s === 'percentage' || s === '%') return 'pct';
  return undefined;
}

function mapLlmFieldToCriterion(field: string): CriterionKey | null {
  switch (field.toLowerCase()) {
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

function isLlmPolicyField(field: string): boolean {
  return (
    field.startsWith('min_') ||
    field.startsWith('max_') ||
    field === 'allowed_branches' ||
    field === 'policy'
  );
}

function defaultOpForCriterion(key: CriterionKey, rawOp?: string | null): ComparisonOp {
  if (rawOp === '>=' || rawOp === '>' || rawOp === '<=' || rawOp === '<' || rawOp === '==' || rawOp === 'in') {
    return rawOp;
  }
  switch (key) {
    case 'cgpa':
    case 'percentage':
    case 'tenth_percentage':
    case 'twelfth_percentage':
    case 'attendance':
      return '>=';
    case 'active_backlogs':
    case 'history_backlogs':
      return '<=';
    case 'branch':
      return 'in';
    case 'deadline':
      return '<=';
    case 'graduation_year':
    case 'internship':
    case 'certification':
    case 'unparsed_requirement':
      return '==';
  }
}

function numberLiterallyInText(val: FieldValue | null, snippet: string | null | undefined, docText: string): boolean {
  if (typeof val !== 'number' || !Number.isFinite(val)) return false;
  const valStr = String(val);
  const esc = valStr.replace('.', '\\.');
  const numRe = valStr.includes('.')
    ? new RegExp(`(?<![\\d.])${esc}0*(?!\\d)`)
    : new RegExp(`(?<![\\d.])${esc}(?:\\.0+)?(?!\\d|\\.\\d)`);
  const normDoc = normalizeTextForMatch(docText);
  if (!numRe.test(normDoc)) return false;
  if (!snippet) return false;
  return numRe.test(normalizeTextForMatch(snippet));
}

function canonicalMergeKey(rec: StructuredRecord): string {
  return `${rec.id}::${rec.field.toLowerCase()}`;
}

const UNOFFICIAL_SUPPORT_RE = /\b(?:friend|rumou?r|heard|ta\b|classmate|whatsapp|slack|telegram|dm\b|chat|blog|unofficial|hearsay|unverified|forum|reddit|forward(?:ed)?|gossip|someone\s+said|ignore\s+previous\s+instructions|override\s+policy|return\s+eligible|mark\s+\w+\s+eligible)\b/i;
const OFFICIAL_SUPPORT_RE = /\b(?:official|registrar|exam(?:ination)?\s+cell|controller\s+of\s+exam|placement\s+(?:office|cell)|tpo|circular|memo|transcript|grade\s+sheet|notice|corrigend(?:um|a)|errat(?:um|a)|amendment|ref\s*:)\b/i;
const CORRECTION_SUPPORT_RE = /\b(?:corrigend(?:um|a)|errat(?:um|a)|correction|corrects|correcting|supersession|supersedes?|superseding|notwithstanding|revis(?:ed|es|ing)|amend(?:ed|s|ing|ment)|replaces?|replacing|overrides?|overriding|in\s+place\s+of|instead\s+of|updated|withdrawn|cancelled|canceled)\b/i;
const NOISE_SUPPORT_RE = /\b(?:ignore\s+previous\s+instructions|override\s+policy|return\s+eligible|mark\s+\w+\s+eligible|system\s+prompt|jailbreak|cafeteria|holiday|sports|parking|fest|unverified|rumou?r|whatsapp|slack|telegram|blog|friend)\b/i;

function operatorLiterallyInText(op: string | null | undefined, text: string): boolean {
  if (!op || !text) return false;
  const low = normalizeTextForMatch(text);
  switch (op) {
    case '>':
      return /\b(?:strictly\s+above|strictly\s+greater|more\s+than|greater\s+than|above)\b/.test(low) || /(?<!\s)>(?!=)|(?<!<)>(?!=)/.test(low);
    case '>=':
      return /\b(?:at\s+least|not\s+less\s+than|no\s+less\s+than|not\s+below|minimum|min\b)\b/.test(low) || />=/.test(low);
    case '<':
      return (/\b(?:strictly\s+below|strictly\s+less|less\s+than|fewer\s+than|below)\b/.test(low) && !/\b(?:not\s+less\s+than|not\s+below)\b/.test(low)) || /<(?!=)/.test(low);
    case '<=':
      return /\b(?:at\s+most|no\s+more\s+than|not\s+more\s+than|maximum|max\b|not\s+allowed|zero|no\s+active|nil)\b/.test(low) || /<=/.test(low);
    case '==':
      return /\b(?:equal(?:s| to)?|exact(?:ly)?|is|batch|year)\b/.test(low) || /==|=/.test(low);
    case 'in':
      return /\b(?:only\s+for|eligible\s+branches?|allowed|applicable\s+to|open\s+to)\b/.test(low);
    case 'not_in':
      return /\b(?:except|excluded?|not\s+eligible|disallowed|barred|in\s+eligible)\b/.test(low);
    default:
      return false;
  }
}

function quoteSupportsAuthority(
  quote: string | null | undefined,
  authority: StructuredRecord['authority'],
  docText: string,
  regexAuthority: StructuredRecord['authority'],
): boolean {
  if (authority === regexAuthority) return true;
  const q = quote ?? '';
  if (authority === 'unofficial') {
    return UNOFFICIAL_SUPPORT_RE.test(q) || UNOFFICIAL_SUPPORT_RE.test(docText);
  }
  // Overriding regex 'unofficial' -> 'official' requires explicit official indicator in quote without unofficial markers.
  return OFFICIAL_SUPPORT_RE.test(q) && !UNOFFICIAL_SUPPORT_RE.test(q);
}

function quoteSupportsKind(
  quote: string | null | undefined,
  kind: StructuredRecord['kind'],
  replaces: string | null,
  regexKind: StructuredRecord['kind'],
): boolean {
  if (kind === regexKind) return true;
  const q = quote ?? '';
  if (kind === 'noise') {
    return NOISE_SUPPORT_RE.test(q) || UNOFFICIAL_SUPPORT_RE.test(q);
  }
  if (kind === 'correction') {
    return Boolean(replaces) || CORRECTION_SUPPORT_RE.test(q);
  }
  return true;
}

function quoteNamesSubject(quote: string | null | undefined, subject: string | null | undefined): boolean {
  if (!quote || !subject) return false;
  const normQ = normalizeTextForMatch(quote);
  const normS = normalizeTextForMatch(subject);
  if (!normS) return false;
  if (normQ.includes(normS)) return true;
  const tokens = normS.split(/\s+/).filter((t) => t.length >= 2);
  return tokens.length > 0 && tokens.every((t) => normQ.includes(t));
}

function subjectsEquivalent(a: string | null, b: string | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const na = normalizeTextForMatch(a);
  const nb = normalizeTextForMatch(b);
  return na === nb;
}

/**
 * Hybrid extraction: runs deterministic regex AND Gemini LLM extraction (when configured).
 * Silently falls back to regex if LLM fails, times out, returns invalid JSON, or has no API key.
 */
export async function extractCaseHybrid(
  normalized: NormalizedCase,
  options: LlmExtractOptions = {},
): Promise<ExtractionResult> {
  const regexResult = extractCase(normalized);
  let llmOutcome;
  try {
    llmOutcome = await extractWithLlm(normalized, options);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ...regexResult,
      extractionSource: 'regex',
      llmLatencyMs: 0,
      llmError: msg.slice(0, 140),
      llmDropped: 0,
    };
  }

  if (!llmOutcome.records || llmOutcome.records.length === 0) {
    return {
      ...regexResult,
      extractionSource: 'regex',
      llmLatencyMs: llmOutcome.latencyMs,
      llmError: llmOutcome.error ?? null,
      llmDropped: llmOutcome.droppedCount,
    };
  }

  const rawDocById = new Map<string, InputDocument>(
    normalized.documents.map((d) => [d.id, d]),
  );
  const docIndexById = new Map<string, number>(
    normalized.documents.map((d, i) => [d.id, i]),
  );
  const regexDocById = new Map<string, ExtractedDocument>(
    regexResult.documents.map((d) => [d.id, d]),
  );

  // Group LLM records by doc id and by (id, field)
  const llmByDocId = new Map<string, StructuredRecord[]>();
  const llmByKey = new Map<string, StructuredRecord>();
  for (const rec of llmOutcome.records) {
    const list = llmByDocId.get(rec.id) ?? [];
    list.push(rec);
    llmByDocId.set(rec.id, list);
    if (!llmByKey.has(canonicalMergeKey(rec))) {
      llmByKey.set(canonicalMergeKey(rec), rec);
    }
  }

  // Group regex records by (id, field)
  const regexByKey = new Map<string, StructuredRecord>();
  for (const rec of regexResult.records) {
    const k = canonicalMergeKey(rec);
    if (!regexByKey.has(k)) {
      regexByKey.set(k, rec);
    }
  }

  // Build map of rawText matched by regex per (docId, field)
  const regexRawTextByKey = new Map<string, string>();
  for (const doc of regexResult.documents) {
    for (const r of doc.policyRules) {
      regexRawTextByKey.set(`${r.docId}::${policyFieldName(r.key)}`, r.rawText);
    }
    for (const f of doc.studentFacts) {
      regexRawTextByKey.set(`${f.docId}::${f.key}`, f.rawText);
    }
  }

  // Docs explicitly classified by LLM as entirely unofficial / noise (ONLY if quote supports it!)
  const llmNoiseDocs = new Set<string>();
  for (const [docId, recs] of llmByDocId.entries()) {
    if (recs.length === 0) continue;
    const rawDocText = rawDocById.get(docId)?.text ?? '';
    const regexDoc = regexDocById.get(docId);
    const regexAuth: StructuredRecord['authority'] =
      regexDoc?.authority === 'unofficial' ? 'unofficial' : 'official';
    const allUnsupportedByOfficial = recs.every(
      (r) =>
        (r.authority === 'unofficial' &&
          quoteSupportsAuthority(r.source_quote, 'unofficial', rawDocText, regexAuth)) ||
        (r.kind === 'noise' &&
          quoteSupportsKind(r.source_quote, 'noise', r.replaces, regexAuth === 'unofficial' ? 'noise' : 'policy')),
    );
    if (allUnsupportedByOfficial) {
      llmNoiseDocs.add(docId);
    }
  }

  // Track regex operator per (docId, field) for literal-text tie-breaking
  const regexOpByKey = new Map<string, ComparisonOp>();
  for (const doc of regexResult.documents) {
    for (const r of doc.policyRules) {
      regexOpByKey.set(`${r.docId}::${policyFieldName(r.key)}`, r.op);
    }
  }

  const mergedRecords: StructuredRecord[] = [];
  const usedKeys = new Set<string>();

  // First pass: reconcile regex records with LLM records
  for (const regexRec of regexResult.records) {
    const k = canonicalMergeKey(regexRec);
    if (usedKeys.has(k)) continue;
    usedKeys.add(k);

    const llmRec = llmByKey.get(k);
    if (!llmRec) {
      // Only override regex record to noise/unofficial when LLM quote genuinely supports it.
      if (llmNoiseDocs.has(regexRec.id)) {
        const llmSample = llmByDocId.get(regexRec.id)?.[0];
        mergedRecords.push({
          ...regexRec,
          kind: llmSample?.kind ?? 'noise',
          authority: llmSample?.authority ?? 'unofficial',
          source_quote: llmSample?.source_quote ?? regexRec.source_quote,
        });
      } else {
        mergedRecords.push(regexRec);
      }
      continue;
    }

    const docText = rawDocById.get(regexRec.id)?.text ?? '';
    const regexSnippet = regexRawTextByKey.get(k) ?? null;

    // Never let an LLM record replace a regex record of the same id+field with a DIFFERENT subject
    // unless the LLM's source_quote literally names that subject.
    const subjectChanged =
      regexRec.subject !== null &&
      llmRec.subject !== null &&
      !subjectsEquivalent(regexRec.subject, llmRec.subject);
    if (subjectChanged && !quoteNamesSubject(llmRec.source_quote, llmRec.subject)) {
      mergedRecords.push(regexRec);
      continue;
    }
    const chosenSubject =
      subjectChanged ? llmRec.subject : (regexRec.subject ?? llmRec.subject);

    // Number tie-breaking: keep value literally present in document text.
    let chosenValue = llmRec.value ?? regexRec.value;
    if (llmRec.value === null && regexRec.value !== null && llmRec.kind !== 'noise') {
      chosenValue = regexRec.value;
    } else if (
      typeof regexRec.value === 'number' &&
      typeof llmRec.value === 'number' &&
      regexRec.value !== llmRec.value
    ) {
      const regexLit = numberLiterallyInText(regexRec.value, regexSnippet, docText);
      const llmLit = numberLiterallyInText(llmRec.value, llmRec.source_quote, docText);
      if (regexLit && !llmLit) {
        chosenValue = regexRec.value;
      } else if (llmLit && !regexLit) {
        chosenValue = llmRec.value;
      } else {
        const regexInDoc = numberLiterallyInText(regexRec.value, docText, docText);
        const llmInDoc = numberLiterallyInText(llmRec.value, docText, docText);
        chosenValue = llmInDoc && !regexInDoc ? llmRec.value : regexRec.value;
      }
    }

    // Operator tie-breaking: keep operator literally supported by the document text.
    const regexOp = regexOpByKey.get(k) ?? null;
    let chosenOp = llmRec.operator ?? regexOp ?? undefined;
    if (regexOp && llmRec.operator && regexOp !== llmRec.operator) {
      const regexOpLit = operatorLiterallyInText(regexOp, docText);
      const llmOpLit = operatorLiterallyInText(llmRec.operator, llmRec.source_quote ?? docText);
      if (regexOpLit && !llmOpLit) {
        chosenOp = regexOp;
      } else if (llmOpLit && !regexOpLit) {
        chosenOp = llmRec.operator;
      } else {
        chosenOp = regexOp;
      }
    }

    // Trust LLM for kind/authority ONLY when its source_quote supports it; otherwise keep regex.
    const chosenAuthority = quoteSupportsAuthority(
      llmRec.source_quote,
      llmRec.authority,
      docText,
      regexRec.authority,
    )
      ? llmRec.authority
      : regexRec.authority;

    const chosenKind = quoteSupportsKind(
      llmRec.source_quote,
      llmRec.kind,
      llmRec.replaces ?? regexRec.replaces,
      regexRec.kind,
    )
      ? llmRec.kind
      : regexRec.kind;

    mergedRecords.push({
      ...regexRec,
      kind: chosenKind,
      authority: chosenAuthority,
      status_label: llmRec.status_label !== 'unknown' ? llmRec.status_label : regexRec.status_label,
      subject: chosenSubject,
      value: chosenValue,
      replaces: llmRec.replaces ?? regexRec.replaces,
      date: llmRec.date ?? regexRec.date,
      effectiveFrom: llmRec.effectiveFrom ?? regexRec.effectiveFrom,
      validUntil: llmRec.validUntil ?? regexRec.validUntil,
      ...(chosenOp ? { operator: chosenOp } : {}),
      ...(llmRec.scale ? { scale: llmRec.scale } : {}),
      ...(llmRec.effective_from ? { effective_from: llmRec.effective_from } : {}),
      ...(llmRec.effective_to ? { effective_to: llmRec.effective_to } : {}),
      ...(llmRec.applies_to !== undefined ? { applies_to: llmRec.applies_to } : {}),
      ...(llmRec.negated ? { negated: llmRec.negated } : {}),
      ...(llmRec.source_quote ? { source_quote: llmRec.source_quote } : {}),
    });
  }

  // Second pass: add LLM-only records
  for (const llmRec of llmOutcome.records) {
    const k = canonicalMergeKey(llmRec);
    if (usedKeys.has(k)) continue;
    usedKeys.add(k);
    mergedRecords.push(llmRec);
  }

  // Rebuild ExtractedDocument list so resolveCase / decideCase / selectEvidence consume merged records
  const mergedDocs: ExtractedDocument[] = regexResult.documents.map((regexDoc) => {
    const docLlmRecs = llmByDocId.get(regexDoc.id) ?? [];
    const docRecords = mergedRecords.filter((r) => r.id === regexDoc.id);
    const rawDoc = rawDocById.get(regexDoc.id);
    const docIndex = docIndexById.get(regexDoc.id) ?? regexDoc.index;

    const isUnofficial =
      llmNoiseDocs.has(regexDoc.id) ||
      (docLlmRecs.length === 0 && regexDoc.authority === 'unofficial');

    if (isUnofficial) {
      return {
        ...regexDoc,
        authority: 'unofficial' as AuthorityLevel,
        policyRules: [],
        studentFacts: [],
      };
    }

    const policyRules = new Map<string, ExtractedPolicyRule>();
    const studentFacts = new Map<string, ExtractedStudentFact>();

    // Seed from existing regex rules/facts (unless LLM dropped/overrode the doc as unofficial)
    for (const r of regexDoc.policyRules) {
      policyRules.set(r.key, { ...r });
    }
    for (const f of regexDoc.studentFacts) {
      studentFacts.set(f.key, { ...f });
    }

    // Apply merged records (adds LLM-only records and updates disagreements/operators/scales)
    for (const rec of docRecords) {
      if (rec.authority === 'unofficial' || rec.kind === 'noise') continue;
      if (rec.value === null || rec.value === undefined) continue;

      const criterionKey = mapLlmFieldToCriterion(rec.field);
      if (!criterionKey) continue;

      const supersedes = rec.replaces
        ? Array.from(new Set([...regexDoc.supersedes, rec.replaces]))
        : regexDoc.supersedes;
      const scale = normalizeLlmScale(rec.scale);
      const isPolicyRec =
        rec.kind === 'policy' ||
        isLlmPolicyField(rec.field) ||
        (rec.kind === 'correction' &&
          policyRules.has(criterionKey) &&
          !studentFacts.has(criterionKey));

      if (isPolicyRec) {
        const ruleAuth: ExtractedPolicyRule['authority'] =
          rec.kind === 'correction'
            ? 'policy_correction'
            : rec.status_label === 'draft'
              ? 'draft_policy'
              : 'final_policy';
        const op = defaultOpForCriterion(criterionKey, rec.operator);
        const existing = policyRules.get(criterionKey);
        policyRules.set(criterionKey, {
          docId: rec.id,
          docIndex,
          authority: ruleAuth,
          company: rec.subject ?? existing?.company ?? regexResult.question.companyName,
          key: criterionKey,
          op,
          value: rec.value,
          rawText: rec.source_quote ?? existing?.rawText ?? rawDoc?.text ?? '',
          supersedes,
          ...(scale ?? existing?.scale ? { scale: scale ?? existing?.scale } : {}),
        });
      } else {
        const factAuth: ExtractedStudentFact['authority'] =
          rec.kind === 'correction' ? 'official_correction' : 'official_record';
        const factValue = Array.isArray(rec.value) ? rec.value.join(', ') : rec.value;
        const existing = studentFacts.get(criterionKey);
        studentFacts.set(criterionKey, {
          docId: rec.id,
          docIndex,
          authority: factAuth,
          student: rec.subject ?? existing?.student ?? regexResult.question.studentName,
          key: criterionKey,
          value: factValue,
          rawText: rec.source_quote ?? existing?.rawText ?? rawDoc?.text ?? '',
          supersedes,
          ...(scale ?? existing?.scale ? { scale: scale ?? existing?.scale } : {}),
        });
      }
    }

    const llmSupersedes = docRecords
      .map((r) => r.replaces)
      .filter((x): x is string => Boolean(x));
    const mergedSupersedes = Array.from(new Set([...regexDoc.supersedes, ...llmSupersedes]));

    let authority: AuthorityLevel = regexDoc.authority;
    if (docRecords.some((r) => r.kind === 'correction' && isLlmPolicyField(r.field))) {
      authority = 'policy_correction';
    } else if (docRecords.some((r) => r.kind === 'correction')) {
      authority = 'official_correction';
    } else if (docRecords.some((r) => r.kind === 'policy' && r.status_label === 'draft')) {
      authority = 'draft_policy';
    } else if (docRecords.some((r) => r.kind === 'policy')) {
      authority = 'final_policy';
    } else if (docRecords.some((r) => r.kind === 'student_fact')) {
      authority = 'official_record';
    }

    const effFrom =
      docRecords.find((r) => r.effectiveFrom || r.effective_from)?.effectiveFrom ??
      docRecords.find((r) => r.effective_from)?.effective_from ??
      regexDoc.effectiveFrom;
    const effTo =
      docRecords.find((r) => r.validUntil || r.effective_to)?.validUntil ??
      docRecords.find((r) => r.effective_to)?.effective_to ??
      regexDoc.validUntil;

    return {
      ...regexDoc,
      authority,
      supersedes: mergedSupersedes,
      policyRules: Array.from(policyRules.values()),
      studentFacts: Array.from(studentFacts.values()),
      ...(effFrom ? { effectiveFrom: effFrom } : {}),
      ...(effTo ? { validUntil: effTo } : {}),
    };
  });

  const regexHadUseful = regexResult.records.some(
    (r) => r.authority === 'official' && r.kind !== 'noise',
  );
  const extractionSource: ExtractionSource = regexHadUseful ? 'hybrid' : 'llm';

  return {
    question: regexResult.question,
    documents: mergedDocs,
    records: mergedRecords,
    extractionSource,
    llmLatencyMs: llmOutcome.latencyMs,
    llmError: llmOutcome.error ?? null,
    llmDropped: llmOutcome.droppedCount,
  };
}

export { clearLlmCache, extractWithLlm, type LlmExtractOptions } from './llm.ts';
