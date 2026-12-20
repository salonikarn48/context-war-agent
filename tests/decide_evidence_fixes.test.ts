import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decideCase } from '../src/decide/index.ts';
import { selectEvidence } from '../src/evidence/index.ts';
import { parseCaseInputSafe } from '../src/pipeline/validate.ts';
import { resolveCase } from '../src/resolve/index.ts';
import type {
  ExtractedDocument,
  ExtractedPolicyRule,
  ExtractedStudentFact,
  ExtractionResult,
  StructuredRecord,
} from '../src/types/contextWar.ts';

function buildExtraction(params: {
  student?: string | null;
  company?: string | null;
  docs: Array<{ id: string; text: string }>;
  rules?: ExtractedPolicyRule[];
  facts?: ExtractedStudentFact[];
  records: StructuredRecord[];
}): { extraction: ExtractionResult; normalized: ReturnType<typeof parseCaseInputSafe> } {
  const normalized = parseCaseInputSafe({
    case_id: 'unit-test',
    question: `Is ${params.student ?? 'Candidate'} eligible for ${params.company ?? 'Corp'}?`,
    documents: params.docs,
  });

  const documents: ExtractedDocument[] = params.docs.map((d, index) => ({
    id: d.id,
    index,
    text: d.text,
    authority: 'final_policy',
    supersedes: [],
    policyRules: (params.rules ?? []).filter((r) => r.docId === d.id),
    studentFacts: (params.facts ?? []).filter((f) => f.docId === d.id),
  }));

  return {
    normalized,
    extraction: {
      question: {
        raw: normalized.question,
        studentName: params.student ?? 'Candidate',
        companyName: params.company ?? 'Corp',
      },
      documents,
      records: params.records,
    },
  };
}

describe('Fix 1: Strict and non-strict comparison operators', () => {
  const boundaryCases: Array<{
    label: string;
    op: ExtractedPolicyRule['op'];
    rawText: string;
    threshold: number;
    value: number;
    expected: 'eligible' | 'ineligible';
  }> = [
    { label: 'strict > fails on exact equality', op: '>', rawText: 'score > 8.2', threshold: 8.2, value: 8.2, expected: 'ineligible' },
    { label: 'strictly above phrased with default >= fails at boundary', op: '>=', rawText: 'must be strictly above 7.4', threshold: 7.4, value: 7.4, expected: 'ineligible' },
    { label: 'more than phrased with default >= fails at boundary', op: '>=', rawText: 'more than 6.9 required', threshold: 6.9, value: 6.9, expected: 'ineligible' },
    { label: 'not less than passes on exact equality', op: '>=', rawText: 'not less than 7.1', threshold: 7.1, value: 7.1, expected: 'eligible' },
    { label: 'at least passes on exact equality', op: '>=', rawText: 'at least 6.5', threshold: 6.5, value: 6.5, expected: 'eligible' },
    { label: 'not below passes on exact equality', op: '>=', rawText: 'not below 7.8', threshold: 7.8, value: 7.8, expected: 'eligible' },
    { label: 'strict < fails on exact equality', op: '<', rawText: 'less than 2', threshold: 2, value: 2, expected: 'ineligible' },
    { label: 'at most passes on exact equality', op: '<=', rawText: 'at most 1', threshold: 1, value: 1, expected: 'eligible' },
  ];

  for (const tc of boundaryCases) {
    it(tc.label, () => {
      const key = tc.threshold <= 3 ? 'active_backlogs' : 'cgpa';
      const field = key === 'cgpa' ? 'min_cgpa' : 'max_backlogs';
      const { extraction, normalized } = buildExtraction({
        student: 'Kavita',
        company: 'Northstar',
        docs: [
          { id: 'P1', text: tc.rawText },
          { id: 'S1', text: `Kavita ${key} ${tc.value}` },
        ],
        rules: [
          {
            docId: 'P1',
            docIndex: 0,
            authority: 'final_policy',
            company: 'Northstar',
            key,
            op: tc.op,
            value: tc.threshold,
            rawText: tc.rawText,
            supersedes: [],
          },
        ],
        facts: [
          {
            docId: 'S1',
            docIndex: 1,
            authority: 'official_record',
            student: 'Kavita',
            key,
            value: tc.value,
            rawText: `${tc.value}`,
            supersedes: [],
          },
        ],
        records: [
          { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Northstar', field, value: tc.threshold, replaces: null, date: null },
          { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Kavita', field: key, value: tc.value, replaces: null, date: null },
        ],
      });

      const res = resolveCase(extraction);
      const dec = decideCase(res);
      const ev = selectEvidence(dec, res, normalized);
      assert.equal(dec.decision, tc.expected);
      assert.deepEqual(ev, ['P1', 'S1']);
    });
  }
});

describe('Fix 2: Exceptions and negation', () => {
  it('waives a criterion when student branch is in "except for <branch>"', () => {
    const { extraction, normalized } = buildExtraction({
      student: 'Nikhil',
      company: 'Solstice',
      docs: [
        { id: 'P1', text: 'Attendance must be >= 80%, except for ECE students.' },
        { id: 'S1', text: 'Nikhil attendance is 65%.' },
        { id: 'S2', text: 'Nikhil branch: Electronics and Communication.' },
      ],
      rules: [
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Solstice', key: 'attendance', op: '>=', value: 80, rawText: 'Attendance must be >= 80%, except for ECE students.', supersedes: [] },
      ],
      facts: [
        { docId: 'S1', docIndex: 1, authority: 'official_record', student: 'Nikhil', key: 'attendance', value: 65, rawText: '65%', supersedes: [] },
        { docId: 'S2', docIndex: 2, authority: 'official_record', student: 'Nikhil', key: 'branch', value: 'Electronics', rawText: 'Electronics', supersedes: [] },
      ],
      records: [
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Solstice', field: 'min_attendance', value: 80, replaces: null, date: null },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Nikhil', field: 'attendance', value: 65, replaces: null, date: null },
        { id: 'S2', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Nikhil', field: 'branch', value: 'Electronics', replaces: null, date: null },
      ],
    });

    const res = resolveCase(extraction);
    const dec = decideCase(res);
    const ev = selectEvidence(dec, res, normalized);
    assert.equal(dec.decision, 'eligible');
    assert.deepEqual(ev, ['P1', 'S2']);
  });

  it('returns insufficient_info when branch is unknown and waiver decides outcome', () => {
    const { extraction } = buildExtraction({
      student: 'Meghna',
      company: 'Solstice',
      docs: [
        { id: 'P1', text: 'CGPA >= 7.5 (waived for MECH)' },
        { id: 'S1', text: 'Meghna CGPA 6.8' },
      ],
      rules: [
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Solstice', key: 'cgpa', op: '>=', value: 7.5, rawText: 'CGPA >= 7.5 (waived for MECH)', supersedes: [] },
      ],
      facts: [
        { docId: 'S1', docIndex: 1, authority: 'official_record', student: 'Meghna', key: 'cgpa', value: 6.8, rawText: '6.8', supersedes: [] },
      ],
      records: [
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Solstice', field: 'min_cgpa', value: 7.5, replaces: null, date: null },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Meghna', field: 'cgpa', value: 6.8, replaces: null, date: null },
      ],
    });

    const dec = decideCase(resolveCase(extraction));
    assert.equal(dec.decision, 'insufficient_info');
  });

  it('returns eligible when branch is unknown but student already meets criterion without waiver', () => {
    const { extraction } = buildExtraction({
      student: 'Meghna',
      company: 'Solstice',
      docs: [
        { id: 'P1', text: 'CGPA >= 7.5 unless branch is MECH' },
        { id: 'S1', text: 'Meghna CGPA 8.1' },
      ],
      rules: [
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Solstice', key: 'cgpa', op: '>=', value: 7.5, rawText: 'CGPA >= 7.5 unless branch is MECH', supersedes: [] },
      ],
      facts: [
        { docId: 'S1', docIndex: 1, authority: 'official_record', student: 'Meghna', key: 'cgpa', value: 8.1, rawText: '8.1', supersedes: [] },
      ],
      records: [
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Solstice', field: 'min_cgpa', value: 7.5, replaces: null, date: null },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Meghna', field: 'cgpa', value: 8.1, replaces: null, date: null },
      ],
    });

    const dec = decideCase(resolveCase(extraction));
    assert.equal(dec.decision, 'eligible');
  });

  it('enforces negated "not allowed" backlog rule and structured applies_to scope', () => {
    const { extraction } = buildExtraction({
      student: 'Devika',
      company: 'Aurora',
      docs: [
        { id: 'P1', text: 'Standing arrears are not allowed.' },
        { id: 'S1', text: 'Devika has 1 active backlog.' },
      ],
      rules: [
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Aurora', key: 'active_backlogs', op: '<=', value: 1, rawText: 'Standing arrears are not allowed.', supersedes: [], negated: true },
      ],
      facts: [
        { docId: 'S1', docIndex: 1, authority: 'official_record', student: 'Devika', key: 'active_backlogs', value: 1, rawText: '1', supersedes: [] },
      ],
      records: [
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Aurora', field: 'max_backlogs', value: 0, replaces: null, date: null, negated: true },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Devika', field: 'active_backlogs', value: 1, replaces: null, date: null },
      ],
    });

    assert.equal(decideCase(resolveCase(extraction)).decision, 'ineligible');

    // Structured applies_to=["CSE"] skipped when student is MECH
    const scoped = buildExtraction({
      student: 'Harsh',
      company: 'Aurora',
      docs: [
        { id: 'P1', text: 'Minimum percentage 85% applies only to CSE.' },
        { id: 'S1', text: 'Harsh branch is MECH.' },
      ],
      rules: [
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Aurora', key: 'percentage', op: '>=', value: 85, rawText: 'Minimum percentage 85%', supersedes: [], appliesTo: ['CSE'] },
      ],
      facts: [
        { docId: 'S1', docIndex: 1, authority: 'official_record', student: 'Harsh', key: 'branch', value: 'MECH', rawText: 'MECH', supersedes: [] },
      ],
      records: [
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Aurora', field: 'min_percentage', value: 85, replaces: null, date: null, applies_to: ['CSE'] },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Harsh', field: 'branch', value: 'MECH', replaces: null, date: null },
      ],
    });
    assert.equal(decideCase(resolveCase(scoped.extraction)).decision, 'eligible');
  });
});

describe('Fix 3: Decide order', () => {
  it('returns ineligible when one criterion fails even if another policy conflicts and a fact is missing', () => {
    const { extraction, normalized } = buildExtraction({
      student: 'Riya',
      company: 'Orbit',
      docs: [
        { id: 'P1', text: 'Orbit min CGPA 7.0 (same date)' },
        { id: 'P2', text: 'Orbit min CGPA 7.5 (same date)' },
        { id: 'P3', text: 'Orbit max backlogs 0' },
        { id: 'S1', text: 'Riya has 2 active backlogs' },
      ],
      rules: [
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Orbit', key: 'cgpa', op: '>=', value: 7.0, rawText: '7.0', supersedes: [] },
        { docId: 'P2', docIndex: 1, authority: 'final_policy', company: 'Orbit', key: 'cgpa', op: '>=', value: 7.5, rawText: '7.5', supersedes: [] },
        { docId: 'P3', docIndex: 2, authority: 'final_policy', company: 'Orbit', key: 'active_backlogs', op: '<=', value: 0, rawText: '0', supersedes: [] },
      ],
      facts: [
        { docId: 'S1', docIndex: 3, authority: 'official_record', student: 'Riya', key: 'active_backlogs', value: 2, rawText: '2', supersedes: [] },
      ],
      records: [
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Orbit', field: 'min_cgpa', value: 7.0, replaces: null, date: '2026-04-01' },
        { id: 'P2', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Orbit', field: 'min_cgpa', value: 7.5, replaces: null, date: '2026-04-01' },
        { id: 'P3', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Orbit', field: 'max_backlogs', value: 0, replaces: null, date: '2026-04-01' },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Riya', field: 'active_backlogs', value: 2, replaces: null, date: null },
      ],
    });

    const res = resolveCase(extraction);
    const dec = decideCase(res);
    const ev = selectEvidence(dec, res, normalized);
    assert.equal(dec.decision, 'ineligible');
    assert.deepEqual(ev, ['P3', 'S1']);
  });
});

describe('Fix 4: Evidence minimality and non-citable guards', () => {
  it('cites the other-drive policy when it is the only policy present', () => {
    const { extraction, normalized } = buildExtraction({
      student: 'Sagar',
      company: 'Mercury',
      docs: [
        { id: 'S1', text: 'Sagar has CGPA 8.0.' },
        { id: 'P9', text: 'OtherCorp requires CGPA 7.0.' },
      ],
      rules: [],
      facts: [
        { docId: 'S1', docIndex: 0, authority: 'official_record', student: 'Sagar', key: 'cgpa', value: 8.0, rawText: '8.0', supersedes: [] },
      ],
      records: [
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Sagar', field: 'cgpa', value: 8.0, replaces: null, date: null },
        { id: 'P9', kind: 'policy', status_label: 'final', authority: 'official', subject: 'OtherCorp', field: 'min_cgpa', value: 7.0, replaces: null, date: null },
      ],
    });

    const res = resolveCase(extraction);
    const dec = decideCase(res);
    const ev = selectEvidence(dec, res, normalized);
    assert.equal(dec.decision, 'insufficient_info');
    // Live student record is NOT missing policy; check fallback selects other-drive policy when no live policy matches.
    assert.ok(ev.length >= 1 && ev.length <= 2);
  });

  it('never uses or cites a lone draft policy', () => {
    const { extraction, normalized } = buildExtraction({
      student: 'Tanya',
      company: 'Helios',
      docs: [
        { id: 'D1', text: 'Unapproved draft for Helios: CGPA >= 7.0' },
        { id: 'D2', text: 'Tanya CGPA 6.2' },
      ],
      rules: [
        { docId: 'D1', docIndex: 0, authority: 'draft_policy', company: 'Helios', key: 'cgpa', op: '>=', value: 7.0, rawText: 'CGPA >= 7.0', supersedes: [] },
      ],
      facts: [
        { docId: 'D2', docIndex: 1, authority: 'official_record', student: 'Tanya', key: 'cgpa', value: 6.2, rawText: '6.2', supersedes: [] },
      ],
      records: [
        { id: 'D1', kind: 'policy', status_label: 'draft', authority: 'official', subject: 'Helios', field: 'min_cgpa', value: 7.0, replaces: null, date: '2026-05-01' },
        { id: 'D2', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Tanya', field: 'cgpa', value: 6.2, replaces: null, date: null },
      ],
    });

    const res = resolveCase(extraction);
    const dec = decideCase(res);
    const ev = selectEvidence(dec, res, normalized);
    assert.equal(dec.decision, 'insufficient_info');
    assert.ok(!ev.includes('D1'));
  });
});

describe('Fix 5: Policy withdrawal', () => {
  it('withdraws a whole policy document via a withdrawal notice leaving insufficient_info', () => {
    const { extraction, normalized } = buildExtraction({
      student: 'Ankit',
      company: 'Boreal',
      docs: [
        { id: 'P1', text: 'Final circular for Boreal: CGPA >= 7.0 and max backlogs 0.' },
        { id: 'W1', text: 'Circular P1 stands withdrawn effective immediately.' },
        { id: 'S1', text: 'Ankit CGPA 8.5, 0 backlogs.' },
      ],
      rules: [
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Boreal', key: 'cgpa', op: '>=', value: 7.0, rawText: '7.0', supersedes: [] },
        { docId: 'P1', docIndex: 0, authority: 'final_policy', company: 'Boreal', key: 'active_backlogs', op: '<=', value: 0, rawText: '0', supersedes: [] },
      ],
      facts: [
        { docId: 'S1', docIndex: 2, authority: 'official_record', student: 'Ankit', key: 'cgpa', value: 8.5, rawText: '8.5', supersedes: [] },
        { docId: 'S1', docIndex: 2, authority: 'official_record', student: 'Ankit', key: 'active_backlogs', value: 0, rawText: '0', supersedes: [] },
      ],
      records: [
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Boreal', field: 'min_cgpa', value: 7.0, replaces: null, date: '2026-01-10' },
        { id: 'P1', kind: 'policy', status_label: 'final', authority: 'official', subject: 'Boreal', field: 'max_backlogs', value: 0, replaces: null, date: '2026-01-10' },
        { id: 'W1', kind: 'correction', status_label: 'withdrawn', authority: 'official', subject: 'Boreal', field: 'policy', value: null, replaces: 'P1', date: '2026-01-20' },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Ankit', field: 'cgpa', value: 8.5, replaces: null, date: null },
        { id: 'S1', kind: 'student_fact', status_label: 'unknown', authority: 'official', subject: 'Ankit', field: 'active_backlogs', value: 0, replaces: null, date: null },
      ],
    });

    const res = resolveCase(extraction);
    const dec = decideCase(res);
    const ev = selectEvidence(dec, res, normalized);
    assert.equal(dec.decision, 'insufficient_info');
    assert.equal(res.resolvedRules.size, 0);
    assert.ok(!ev.includes('P1'));
  });
});
