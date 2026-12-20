export type Decision = 'eligible' | 'ineligible' | 'insufficient_info';

export interface DocInput {
  id: string;
  text: string;
}

export interface LiveRecord {
  id: string;
  kind: 'policy' | 'student_fact' | 'correction' | 'noise';
  status_label: 'final' | 'draft' | 'withdrawn' | 'expired' | 'unknown';
  authority: 'official' | 'unofficial';
  subject: string | null;
  field: string;
  value: number | string | string[] | null;
  replaces: string | null;
  date: string | null;
  operator?: string | null;
  scale?: string | null;
  negated?: boolean;
  applies_to?: string | string[] | null;
  source_quote?: string | null;
}

export interface IgnoredEntry {
  id: string;
  reason: string;
}

export interface ConflictEntry {
  subject: string;
  field: string;
  ids: string[];
}

export interface ExplainResponse {
  decision: Decision;
  evidence: string[];
  live: LiveRecord[];
  ignored: IgnoredEntry[];
  conflicts: ConflictEntry[];
}

export interface CaseExample {
  key: string;
  name: string;
  summary: string;
  case_id: string;
  question: string;
  documents: DocInput[];
  expected: {
    decision: Decision;
    evidence: string[];
  };
}

export const BUILT_IN_EXAMPLES: CaseExample[] = [
  {
    key: 'demo',
    name: '1. Demo — Nexa / Asha',
    summary: 'Draft 7.5 vs final 7.0',
    case_id: 'demo-nexa-asha',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 7.5.' },
      { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
      { id: 'D5', text: 'Asha has no active backlogs.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D3', 'D5'] },
  },
  {
    key: 'correction-flip',
    name: '2. Correction flips answer',
    summary: 'Eligible → Ineligible via official correction',
    case_id: 'correction-flips',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.5.' },
      { id: 'D3', text: 'Asha has no active backlogs.' },
      { id: 'D4', text: 'Official correction: corrects D2. Asha CGPA is 6.8.' },
    ],
    expected: { decision: 'ineligible', evidence: ['D1', 'D4'] },
  },
  {
    key: 'correction-chain',
    name: '3. Correction chain',
    summary: 'D4 corrects D2, D5 corrects D4',
    case_id: 'correction-chain',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.5.' },
      { id: 'D3', text: 'Asha has no active backlogs.' },
      { id: 'D4', text: 'Official correction: corrects D2. Asha CGPA is 6.6.' },
      { id: 'D5', text: 'Official correction: corrects D4. Asha CGPA is 7.4.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D3', 'D5'] },
  },
  {
    key: 'rumor-whatsapp',
    name: '4. Rumor / WhatsApp ignored',
    summary: 'Unofficial friend message excluded',
    case_id: 'rumor-whatsapp',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
      { id: 'D3', text: 'Asha has no active backlogs.' },
      { id: 'D4', text: 'WhatsApp rumor: a friend heard Asha has 2 active backlogs.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D2', 'D3'] },
  },
  {
    key: 'similar-name',
    name: '5. Similar student name',
    summary: 'Zoya Khan vs Zoya Ali',
    case_id: 'zoya-khan-vs-ali',
    question: 'Is Zoya Khan eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Zoya Khan has a CGPA of 7.6.' },
      { id: 'D3', text: 'Zoya Khan has no active backlogs.' },
      { id: 'D4', text: 'Official correction: D2 is replaced. Zoya Ali has a CGPA of 5.9.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D2', 'D3'] },
  },
  {
    key: 'disqualifier-missing',
    name: '6. Disqualifier + missing info',
    summary: 'Ineligible despite missing CGPA',
    case_id: 'disqualifier-missing',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has 2 active backlogs.' },
    ],
    expected: { decision: 'ineligible', evidence: ['D1', 'D2'] },
  },
  {
    key: 'equal-conflict',
    name: '7. Equal-authority conflict',
    summary: 'Two conflicting official CGPA records',
    case_id: 'equal-conflict',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.4.' },
      { id: 'D3', text: 'Asha has a CGPA of 6.6.' },
      { id: 'D4', text: 'Asha has no active backlogs.' },
    ],
    expected: { decision: 'insufficient_info', evidence: ['D1', 'D2', 'D3'] },
  },
  {
    key: 'branch-restriction',
    name: '8. Branch restriction',
    summary: 'Mechanical vs CSE/IT only',
    case_id: 'branch-restriction',
    question: 'Is Ravi eligible for Orbit?',
    documents: [
      { id: 'D1', text: 'Orbit policy: only CSE and IT branches. CGPA >= 7.0.' },
      { id: 'D2', text: 'Ravi has a CGPA of 8.1.' },
      { id: 'D3', text: 'Ravi is in ME.' },
    ],
    expected: { decision: 'ineligible', evidence: ['D1', 'D3'] },
  },
  {
    key: 'hard-orion-kavya',
    name: '9. Hard case: 30 records, drafts, rumours, correction',
    summary: '30 records with draft policy, rumours, noise, and D20 superseding D3',
    case_id: 'hard-orion-kavya',
    question: 'Is Kavya eligible for the Orion Systems placement drive?',
    documents: [
      { id: 'D1', text: 'Final Policy - Orion Systems: CGPA >= 7.5 and zero active backlogs.' },
      { id: 'D2', text: 'MEMO (DRAFT): Orion proposed cutoff 8.0 CGPA, zero backlogs.' },
      { id: 'D3', text: 'Registrar | Kavya | CGPA | 7.2' },
      { id: 'D4', text: 'Generator maintenance scheduled in Block A from 1 PM to 3 PM.' },
      { id: 'D5', text: 'Canteen Menu Update: South Indian counter opens at 7:30 AM.' },
      { id: 'D6', text: 'Academic Record - Kavita: CGPA 6.1, 2 active backlogs.' },
      { id: 'D7', text: 'Slack message: someone heard Orion raised the cutoff to 8.5.' },
      { id: 'D8', text: 'Library reminder: Quiet hours begin at 8 PM during exam weeks.' },
      { id: 'D9', text: 'Exam Cell: Kavya has no active backlogs.' },
      { id: 'D10', text: 'Football team practice moved to Field 2.' },
      { id: 'D11', text: 'Hostel Office: Visitor register must be signed at reception.' },
      { id: 'D12', text: 'Academic Record - Rohan: CGPA 9.1, 0 active backlogs.' },
      { id: 'D13', text: 'WhatsApp forward: a friend says Kavya has 3 backlogs.' },
      { id: 'D14', text: 'IT Notice: VPN client upgrade required by month end.' },
      { id: 'D15', text: 'Debate society finals scheduled in Auditorium C.' },
      { id: 'D16', text: 'Shuttle B route diverted past the stadium on Friday.' },
      { id: 'D17', text: 'Final Policy - Nimbus Labs: CGPA >= 8.5 and zero active backlogs.' },
      { id: 'D18', text: 'Art club calligraphy session postponed to next Wednesday.' },
      { id: 'D19', text: 'Security Desk: Report lost lab coats to Gate 1 office.' },
      { id: 'D20', text: "Official correction: In supersession of D3, Kavya's CGPA is 7.6." },
      { id: 'D21', text: 'Chemistry store closed for inventory count on Tuesday.' },
      { id: 'D22', text: 'Cultural committee invites folk dance entries by Friday.' },
      { id: 'D23', text: 'Water cooler servicing finished in Hostel D wing.' },
      { id: 'D24', text: 'Book fair coupons available at the student council booth.' },
      { id: 'D25', text: 'Fire extinguisher inspection planned across academic blocks.' },
      { id: 'D26', text: 'Photography walk begins at sunrise near the lake gate.' },
      { id: 'D27', text: 'Printing kiosk toner replacement complete in Library annex.' },
      { id: 'D28', text: 'Health center will close early on Saturday at 1 PM.' },
      { id: 'D29', text: 'Parking permits must be visibly taped to the windshield.' },
      { id: 'D30', text: 'Lost and found: black umbrella recovered near Lecture Hall 4.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D9', 'D20'] },
  },
];

type CanonicalCriterion =
  | 'cgpa'
  | 'active_backlogs'
  | 'history_backlogs'
  | 'percentage'
  | 'tenth_percentage'
  | 'twelfth_percentage'
  | 'attendance'
  | 'branch'
  | 'graduation_year'
  | 'internship'
  | 'certification';

const POLICY_FIELD_NAMES = new Set<string>([
  'min_cgpa',
  'max_backlogs',
  'max_history_backlogs',
  'min_percentage',
  'min_tenth_percentage',
  'min_twelfth_percentage',
  'min_attendance',
  'allowed_branches',
  'internship_required',
  'certification_required',
  'registration_deadline',
]);

function isPolicyRecord(r: LiveRecord): boolean {
  return r.kind === 'policy' || POLICY_FIELD_NAMES.has(r.field);
}

function isStudentFactRecord(r: LiveRecord): boolean {
  return r.kind === 'student_fact' || (r.kind === 'correction' && !POLICY_FIELD_NAMES.has(r.field));
}

function toCanonicalCriterion(field: string): CanonicalCriterion | null {
  switch (field) {
    case 'min_cgpa':
    case 'cgpa':
      return 'cgpa';
    case 'max_backlogs':
    case 'active_backlogs':
      return 'active_backlogs';
    case 'max_history_backlogs':
    case 'history_backlogs':
      return 'history_backlogs';
    case 'min_percentage':
    case 'percentage':
      return 'percentage';
    case 'min_tenth_percentage':
    case 'tenth_percentage':
      return 'tenth_percentage';
    case 'min_twelfth_percentage':
    case 'twelfth_percentage':
      return 'twelfth_percentage';
    case 'min_attendance':
    case 'attendance':
      return 'attendance';
    case 'allowed_branches':
    case 'branch':
      return 'branch';
    case 'graduation_year':
      return 'graduation_year';
    case 'internship_required':
    case 'internship':
      return 'internship';
    case 'certification_required':
    case 'certification':
      return 'certification';
    default:
      return null;
  }
}

function formatField(field: string): string {
  switch (field) {
    case 'min_cgpa':
      return 'minimum CGPA';
    case 'max_backlogs':
      return 'maximum active backlogs';
    case 'max_history_backlogs':
      return 'maximum history backlogs';
    case 'min_percentage':
      return 'minimum percentage';
    case 'min_tenth_percentage':
      return 'minimum 10th percentage';
    case 'min_twelfth_percentage':
      return 'minimum 12th percentage';
    case 'min_attendance':
      return 'minimum attendance';
    case 'allowed_branches':
      return 'allowed branches';
    case 'active_backlogs':
      return 'active backlogs';
    case 'history_backlogs':
      return 'history backlogs';
    case 'tenth_percentage':
      return '10th percentage';
    case 'twelfth_percentage':
      return '12th percentage';
    case 'cgpa':
      return 'CGPA';
    case 'percentage':
      return 'percentage';
    case 'attendance':
      return 'attendance';
    case 'branch':
      return 'branch';
    case 'graduation_year':
      return 'graduation year';
    default:
      return field.replace(/_/g, ' ');
  }
}

function missingLabelForCriterion(criterion: CanonicalCriterion): string {
  switch (criterion) {
    case 'cgpa':
      return 'CGPA';
    case 'active_backlogs':
      return 'active backlogs';
    case 'history_backlogs':
      return 'history backlogs';
    case 'percentage':
      return 'percentage';
    case 'tenth_percentage':
      return '10th percentage';
    case 'twelfth_percentage':
      return '12th percentage';
    case 'attendance':
      return 'attendance';
    case 'branch':
      return 'branch';
    case 'graduation_year':
      return 'graduation year';
    case 'internship':
      return 'internship';
    case 'certification':
      return 'certification';
  }
}

function formatVal(value: LiveRecord['value']): string {
  if (value === null || value === undefined) return 'unspecified';
  if (Array.isArray(value)) return value.join(' or ');
  return String(value);
}

function normalizeBranchCode(raw: string): string {
  const token = raw.trim().toUpperCase().replace(/\./g, '');
  if (token === 'COMPUTER SCIENCE' || token === 'COMPUTER SCIENCE AND ENGINEERING' || token === 'CS') {
    return 'CSE';
  }
  if (token === 'INFORMATION TECHNOLOGY' || token === 'INFO TECH') {
    return 'IT';
  }
  if (token === 'ELECTRONICS' || token === 'ELECTRONICS AND COMMUNICATION') {
    return 'ECE';
  }
  if (token === 'ELECTRICAL' || token === 'ELECTRICAL AND ELECTRONICS' || token === 'EE') {
    return 'EEE';
  }
  if (token === 'MECHANICAL' || token === 'MECH') {
    return 'ME';
  }
  if (token === 'CIVIL') {
    return 'CE';
  }
  if (token === 'CHEMICAL') {
    return 'CH';
  }
  return token;
}

function parseBranchList(value: LiveRecord['value']): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/\s*(?:,|\/|\bor\b|\band\b|\|)\s*/i)
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

function formatList(items: string[], conjunction: 'or' | 'and' = 'or'): string {
  if (items.length === 0) return 'unspecified';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} ${conjunction} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, ${conjunction} ${items[items.length - 1]}`;
}

function normalizeScale(scale?: string | null): '4' | '10' | 'pct' | null {
  if (!scale) return null;
  const s = scale.trim().toLowerCase();
  if (s === '4' || s === '4.0' || s.startsWith('4-')) return '4';
  if (s === '10' || s === '10.0' || s.startsWith('10-')) return '10';
  if (s === 'pct' || s === 'percent' || s === 'percentage' || s === '%') return 'pct';
  return null;
}

function defaultOperatorForCriterion(criterion: CanonicalCriterion): string {
  switch (criterion) {
    case 'active_backlogs':
    case 'history_backlogs':
      return '<=';
    case 'branch':
      return 'in';
    case 'graduation_year':
      return '==';
    default:
      return '>=';
  }
}

function operatorSymbol(op: string): string {
  switch (op) {
    case '>=':
      return '≥';
    case '<=':
      return '≤';
    case '==':
      return '=';
    default:
      return op;
  }
}

function compareNumeric(actual: number, op: string, target: number): boolean {
  switch (op) {
    case '>=':
      return actual >= target;
    case '>':
      return actual > target;
    case '<=':
      return actual <= target;
    case '<':
      return actual < target;
    case '==':
      return actual === target;
    default:
      return actual >= target;
  }
}

function toFiniteNumber(value: LiveRecord['value']): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/%$/, '');
    if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

function formatNumericWithScale(
  value: number,
  criterion: CanonicalCriterion,
  scale?: string | null,
): string {
  const norm = normalizeScale(scale);
  if (
    criterion === 'percentage' ||
    criterion === 'tenth_percentage' ||
    criterion === 'twelfth_percentage' ||
    criterion === 'attendance' ||
    norm === 'pct'
  ) {
    return `${value}%`;
  }
  if (norm === '4') return `${value}/4`;
  return String(value);
}

type EvalStatus = 'met' | 'not_met' | 'unknown';

interface EvaluatedPair {
  policyCriterion: CanonicalCriterion;
  factCriterion: CanonicalCriterion;
  policy: LiveRecord;
  fact: LiveRecord;
  status: EvalStatus;
  operator: string;
  convertedNote: string | null;
  exactMatch: boolean;
}

function evaluatePair(
  policy: LiveRecord,
  fact: LiveRecord,
): EvaluatedPair | null {
  const policyCriterion = toCanonicalCriterion(policy.field);
  const factCriterion = toCanonicalCriterion(fact.field);
  if (!policyCriterion || !factCriterion) return null;

  const isCrossCgpaPct =
    (policyCriterion === 'cgpa' && factCriterion === 'percentage') ||
    (policyCriterion === 'percentage' && factCriterion === 'cgpa');
  const exactMatch = policyCriterion === factCriterion;
  if (!exactMatch && !isCrossCgpaPct) return null;

  const op = (policy.operator ?? defaultOperatorForCriterion(policyCriterion)).trim();

  if (policyCriterion === 'branch' && factCriterion === 'branch') {
    const list = parseBranchList(policy.value);
    const studentRaw = typeof fact.value === 'string' ? fact.value.trim() : formatVal(fact.value);
    if (list.length === 0 || !studentRaw || studentRaw === 'unspecified') {
      return {
        policyCriterion,
        factCriterion,
        policy,
        fact,
        status: 'unknown',
        operator: op,
        convertedNote: null,
        exactMatch: true,
      };
    }
    const normStudent = normalizeBranchCode(studentRaw);
    const normList = list.map(normalizeBranchCode);
    const inList = normList.includes(normStudent);
    const isExcluded = op === 'not_in' || policy.negated === true;
    const met = isExcluded ? !inList : inList;
    return {
      policyCriterion,
      factCriterion,
      policy,
      fact,
      status: met ? 'met' : 'not_met',
      operator: isExcluded ? 'not_in' : 'in',
      convertedNote: null,
      exactMatch: true,
    };
  }

  const rawPolicyNum = toFiniteNumber(policy.value);
  const rawFactNum = toFiniteNumber(fact.value);
  if (rawPolicyNum === null || rawFactNum === null) {
    return {
      policyCriterion,
      factCriterion,
      policy,
      fact,
      status: 'unknown',
      operator: op,
      convertedNote: null,
      exactMatch,
    };
  }

  const pScale = normalizeScale(policy.scale);
  const fScale = normalizeScale(fact.scale);
  let comparableFact = rawFactNum;
  let convertedNote: string | null = null;

  if (policyCriterion === 'cgpa' && factCriterion === 'cgpa') {
    if (pScale === '10' && fScale === '4') {
      comparableFact = (rawFactNum / 4) * 10;
      convertedNote = `${comparableFact.toFixed(2)}/10`;
    } else if (pScale === '4' && fScale === '10') {
      comparableFact = (rawFactNum / 10) * 4;
      convertedNote = `${comparableFact.toFixed(2)}/4`;
    } else if (pScale !== fScale && (pScale === '4' || fScale === '4')) {
      return {
        policyCriterion,
        factCriterion,
        policy,
        fact,
        status: 'unknown',
        operator: op,
        convertedNote: null,
        exactMatch,
      };
    }
  } else if (policyCriterion === 'percentage' && factCriterion === 'cgpa') {
    if (fScale === '10') {
      comparableFact = rawFactNum * 10;
      convertedNote = `${comparableFact.toFixed(1)}%`;
    } else if (fScale === '4') {
      comparableFact = (rawFactNum / 4) * 100;
      convertedNote = `${comparableFact.toFixed(1)}%`;
    } else {
      return {
        policyCriterion,
        factCriterion,
        policy,
        fact,
        status: 'unknown',
        operator: op,
        convertedNote: null,
        exactMatch,
      };
    }
  } else if (policyCriterion === 'cgpa' && factCriterion === 'percentage') {
    if (pScale === '10') {
      comparableFact = rawFactNum / 10;
      convertedNote = `${comparableFact.toFixed(2)}/10`;
    } else if (pScale === '4') {
      comparableFact = (rawFactNum / 100) * 4;
      convertedNote = `${comparableFact.toFixed(2)}/4`;
    } else {
      return {
        policyCriterion,
        factCriterion,
        policy,
        fact,
        status: 'unknown',
        operator: op,
        convertedNote: null,
        exactMatch,
      };
    }
  }

  // Handle negated backlog rule like "backlogs are not allowed" with value 0/1
  const effectiveOp =
    policyCriterion === 'active_backlogs' || policyCriterion === 'history_backlogs'
      ? op === '==' && rawPolicyNum === 0
        ? '<='
        : op
      : op;

  const met = compareNumeric(comparableFact, effectiveOp, rawPolicyNum);
  return {
    policyCriterion,
    factCriterion,
    policy,
    fact,
    status: met ? 'met' : 'not_met',
    operator: effectiveOp,
    convertedNote,
    exactMatch,
  };
}

function collectEvaluatedPairs(records: LiveRecord[]): EvaluatedPair[] {
  const policies = records.filter(isPolicyRecord);
  const facts = records.filter(isStudentFactRecord);
  const pairs: EvaluatedPair[] = [];
  const seen = new Set<string>();

  for (const policy of policies) {
    for (const fact of facts) {
      if (policy === fact) continue;
      const evaluated = evaluatePair(policy, fact);
      if (!evaluated) continue;
      const key = `${policy.id}:${policy.field}:${fact.id}:${fact.field}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push(evaluated);
    }
  }

  return pairs;
}

function formatPossessive(name: string | null): string {
  const subject = name?.trim() || 'the student';
  return `${subject}'s`;
}

function formatIneligiblePair(pair: EvaluatedPair): string {
  const { policyCriterion, factCriterion, policy, fact, operator, convertedNote } = pair;
  const replaceNote = fact.replaces ? `${fact.id} corrects ${fact.replaces}, so ` : '';
  const subject = fact.subject?.trim() || 'the student';
  const subjectPoss = formatPossessive(fact.subject);

  if (policyCriterion === 'branch') {
    const rawList = parseBranchList(policy.value);
    const listText = formatList(rawList, 'or');
    const studentBranch = typeof fact.value === 'string' ? fact.value.trim() : formatVal(fact.value);
    if (operator === 'not_in') {
      return `Ineligible: ${replaceNote}${subjectPoss} branch is ${studentBranch} (${fact.id}), which is excluded by the branch rule (${listText}) in ${policy.id}.`;
    }
    return `Ineligible: ${replaceNote}${subjectPoss} branch is ${studentBranch} (${fact.id}), which is not in the allowed branches (${listText}) in ${policy.id}.`;
  }

  if (policyCriterion === 'active_backlogs') {
    const count = toFiniteNumber(fact.value);
    const noun = count === 1 ? 'active backlog' : 'active backlogs';
    return `Ineligible: ${replaceNote}${subject} has ${formatVal(fact.value)} ${noun} (${fact.id}), violating the limit of ${formatVal(policy.value)} in ${policy.id}.`;
  }

  if (policyCriterion === 'history_backlogs') {
    const count = toFiniteNumber(fact.value);
    const noun = count === 1 ? 'past backlog' : 'past backlogs';
    return `Ineligible: ${replaceNote}${subject} has ${formatVal(fact.value)} ${noun} (${fact.id}), violating the history backlog limit of ${formatVal(policy.value)} in ${policy.id}.`;
  }

  if (policyCriterion === 'graduation_year') {
    return `Ineligible: ${replaceNote}${subjectPoss} graduation year is ${formatVal(fact.value)} (${fact.id}), which does not match the required ${formatVal(policy.value)} in ${policy.id}.`;
  }

  const rawFactNum = toFiniteNumber(fact.value);
  const rawPolicyNum = toFiniteNumber(policy.value);
  const factDisplay =
    rawFactNum !== null ? formatNumericWithScale(rawFactNum, factCriterion, fact.scale) : formatVal(fact.value);
  const policyDisplay =
    rawPolicyNum !== null
      ? formatNumericWithScale(rawPolicyNum, policyCriterion, policy.scale)
      : formatVal(policy.value);
  const factWithConv = convertedNote ? `${factDisplay} (${convertedNote} in ${fact.id})` : `${factDisplay} (${fact.id})`;
  const label = missingLabelForCriterion(factCriterion);

  let comparisonPhrase = `below the required ${policyDisplay}`;
  if (operator === '>') {
    comparisonPhrase = `not above the required ${policyDisplay}`;
  } else if (operator === '<=') {
    comparisonPhrase = `above the allowed maximum of ${policyDisplay}`;
  } else if (operator === '<') {
    comparisonPhrase = `not below the required limit of ${policyDisplay}`;
  } else if (operator === '==') {
    comparisonPhrase = `not equal to the required ${policyDisplay}`;
  }

  return `Ineligible: ${replaceNote}${subjectPoss} ${label} is ${factWithConv}, ${comparisonPhrase} in ${policy.id}.`;
}

function formatEligiblePair(pair: EvaluatedPair): string {
  const { policyCriterion, factCriterion, fact, policy, operator, convertedNote } = pair;
  const repl = fact.replaces ? ` (superseding ${fact.replaces})` : '';

  if (policyCriterion === 'branch') {
    const branch = typeof fact.value === 'string' ? fact.value.trim() : formatVal(fact.value);
    return operator === 'not_in'
      ? `branch ${branch} in ${fact.id}${repl} is not excluded`
      : `branch ${branch} in ${fact.id}${repl} is allowed`;
  }

  if (policyCriterion === 'active_backlogs') {
    return `${formatVal(fact.value)} active backlogs in ${fact.id}${repl} meets ${operatorSymbol(operator)} ${formatVal(policy.value)}`;
  }

  if (policyCriterion === 'history_backlogs') {
    return `${formatVal(fact.value)} history backlogs in ${fact.id}${repl} meets ${operatorSymbol(operator)} ${formatVal(policy.value)}`;
  }

  const rawFactNum = toFiniteNumber(fact.value);
  const rawPolicyNum = toFiniteNumber(policy.value);
  const factDisplay =
    rawFactNum !== null ? formatNumericWithScale(rawFactNum, factCriterion, fact.scale) : formatVal(fact.value);
  const policyDisplay =
    rawPolicyNum !== null
      ? formatNumericWithScale(rawPolicyNum, policyCriterion, policy.scale)
      : formatVal(policy.value);
  const factLabel = convertedNote ? `${factDisplay} (${convertedNote})` : factDisplay;
  return `${missingLabelForCriterion(factCriterion)} ${factLabel} in ${fact.id}${repl} meets ${operatorSymbol(operator)} ${policyDisplay}`;
}

/**
 * Builds a concise, human-readable "Why this decision" explanation strictly
 * on the client from the /api/context-war/explain payload (no LLM calls).
 */
export function buildExplanationSentence(result: ExplainResponse): string {
  const { decision, evidence, live, ignored, conflicts } = result;
  const evSet = new Set(evidence);
  const citedLive = live.filter((r) => evSet.has(r.id));

  if (decision === 'ineligible') {
    const citedPairs = collectEvaluatedPairs(citedLive);
    const failedPairs = citedPairs
      .filter((p) => p.status === 'not_met')
      .sort((a, b) => Number(b.exactMatch) - Number(a.exactMatch));

    if (failedPairs.length > 0) {
      return formatIneligiblePair(failedPairs[0]);
    }

    // Check across all live records only if both records are actually cited in evidence
    // (handled above), so never pair two policy records as a fallback.
    const sameCriterionPair = citedPairs.find((p) => p.exactMatch);
    if (sameCriterionPair) {
      return formatIneligiblePair(sameCriterionPair);
    }

    return `Ineligible: proven disqualified using ${evidence.join(', ')}.`;
  }

  if (decision === 'eligible') {
    const metPairs = collectEvaluatedPairs(citedLive).filter((p) => p.status === 'met');
    const seenCriteria = new Set<string>();
    const metParts: string[] = [];
    for (const pair of metPairs) {
      if (seenCriteria.has(pair.policyCriterion)) continue;
      seenCriteria.add(pair.policyCriterion);
      metParts.push(formatEligiblePair(pair));
    }

    const uniqueIgnoredIds = Array.from(new Set(ignored.map((i) => i.id)));
    const ignoredNote =
      uniqueIgnoredIds.length > 0
        ? ` Ignored ${uniqueIgnoredIds.length} superseded or non-authoritative ${uniqueIgnoredIds.length === 1 ? 'record' : 'records'} (${uniqueIgnoredIds.join(', ')}).`
        : '';

    if (metParts.length > 0) {
      const policyIds = Array.from(
        new Set(citedLive.filter(isPolicyRecord).map((r) => r.id)),
      );
      const policyPhrase = policyIds.length > 0 ? ` under ${policyIds.join(', ')}` : '';
      return `Eligible${policyPhrase}: ${metParts.join('; ')}.${ignoredNote}`;
    }

    return `Eligible: all authoritative criteria are satisfied by ${evidence.join(', ')}.${ignoredNote}`;
  }

  // insufficient_info
  if (conflicts.length > 0) {
    const first = conflicts[0];
    return `Insufficient info: equal-authority conflict on ${formatPossessive(first.subject)} ${formatField(first.field)} between ${first.ids.join(' and ')}.`;
  }

  const livePolicies = live.filter(isPolicyRecord);
  const livePolicyIds = Array.from(new Set(livePolicies.map((r) => r.id)));
  if (livePolicyIds.length === 0) {
    return 'Insufficient info: no authoritative final policy was found for the requested drive.';
  }

  const liveFactCriteria = new Set<CanonicalCriterion>();
  for (const r of live) {
    if (!isStudentFactRecord(r)) continue;
    const c = toCanonicalCriterion(r.field);
    if (c) liveFactCriteria.add(c);
  }

  const missingFields: string[] = [];
  const seenMissing = new Set<CanonicalCriterion>();
  for (const policy of livePolicies) {
    const c = toCanonicalCriterion(policy.field);
    if (!c || seenMissing.has(c)) continue;
    if (liveFactCriteria.has(c)) continue;
    // Cross-scale CGPA <-> percentage counts as present if scale is explicit
    if (
      (c === 'cgpa' && liveFactCriteria.has('percentage')) ||
      (c === 'percentage' && liveFactCriteria.has('cgpa'))
    ) {
      continue;
    }
    seenMissing.add(c);
    missingFields.push(missingLabelForCriterion(c));
  }

  if (missingFields.length > 0) {
    return `Insufficient info: missing an authoritative student record for ${formatList(missingFields, 'and')} required by ${livePolicyIds.join(', ')}.`;
  }

  return `Insufficient info: not enough unambiguous official evidence to decide (citing ${evidence.join(', ') || 'none'}).`;
}
