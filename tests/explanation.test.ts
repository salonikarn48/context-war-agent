import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildExplanationSentence, type ExplainResponse } from '../src/ui/examples.ts';

describe('buildExplanationSentence', () => {
  it('explains branch disqualifier with allowed_branches policy and never pairs two policy rules', () => {
    const result: ExplainResponse = {
      decision: 'ineligible',
      evidence: ['D1', 'D4'],
      live: [
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'min_cgpa',
          value: 7,
          replaces: null,
          date: null,
          operator: '>=',
          scale: '10',
        },
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'max_backlogs',
          value: 0,
          replaces: null,
          date: null,
          operator: '==',
        },
        {
          id: 'D4',
          kind: 'student_fact',
          status_label: 'final',
          authority: 'official',
          subject: 'Dev',
          field: 'branch',
          value: 'ECE',
          replaces: null,
          date: null,
          operator: '==',
        },
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'allowed_branches',
          value: ['CSE', 'IT'],
          replaces: null,
          date: null,
          operator: 'in',
        },
      ],
      ignored: [],
      conflicts: [],
    };

    assert.equal(
      buildExplanationSentence(result),
      "Ineligible: Dev's branch is ECE (D4), which is not in the allowed branches (CSE or IT) in D1.",
    );
  });

  it('explains excluded branch (not_in) disqualifier accurately', () => {
    const result: ExplainResponse = {
      decision: 'ineligible',
      evidence: ['D1', 'D2'],
      live: [
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Nova',
          field: 'allowed_branches',
          value: ['ME', 'CE'],
          replaces: null,
          date: null,
          operator: 'not_in',
        },
        {
          id: 'D2',
          kind: 'student_fact',
          status_label: 'final',
          authority: 'official',
          subject: 'Aarav',
          field: 'branch',
          value: 'ME',
          replaces: null,
          date: null,
        },
      ],
      ignored: [],
      conflicts: [],
    };

    assert.equal(
      buildExplanationSentence(result),
      "Ineligible: Aarav's branch is ME (D2), which is excluded by the branch rule (ME or CE) in D1.",
    );
  });

  it('explains CGPA disqualifier including correction reference and strict > operator', () => {
    const result: ExplainResponse = {
      decision: 'ineligible',
      evidence: ['D1', 'D4'],
      live: [
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
          replaces: null,
          date: null,
          operator: '>',
        },
        {
          id: 'D4',
          kind: 'correction',
          status_label: 'final',
          authority: 'official',
          subject: 'Asha',
          field: 'cgpa',
          value: 7.0,
          replaces: 'D2',
          date: null,
        },
      ],
      ignored: [{ id: 'D2', reason: 'superseded by D4' }],
      conflicts: [],
    };

    assert.equal(
      buildExplanationSentence(result),
      "Ineligible: D4 corrects D2, so Asha's CGPA is 7 (D4), not above the required 7 in D1.",
    );
  });

  it('picks the actually failing backlog rule instead of a passing CGPA rule', () => {
    const result: ExplainResponse = {
      decision: 'ineligible',
      evidence: ['D1', 'D2', 'D3'],
      live: [
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'min_cgpa',
          value: 7.0,
          replaces: null,
          date: null,
          operator: '>=',
        },
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'max_backlogs',
          value: 0,
          replaces: null,
          date: null,
          operator: '==',
        },
        {
          id: 'D2',
          kind: 'student_fact',
          status_label: 'final',
          authority: 'official',
          subject: 'Riya',
          field: 'cgpa',
          value: 8.2,
          replaces: null,
          date: null,
        },
        {
          id: 'D3',
          kind: 'student_fact',
          status_label: 'final',
          authority: 'official',
          subject: 'Riya',
          field: 'active_backlogs',
          value: 1,
          replaces: null,
          date: null,
        },
      ],
      ignored: [],
      conflicts: [],
    };

    assert.equal(
      buildExplanationSentence(result),
      'Ineligible: Riya has 1 active backlog (D3), violating the limit of 0 in D1.',
    );
  });

  it('never mixes up two policy records when no student fact matches', () => {
    const result: ExplainResponse = {
      decision: 'ineligible',
      evidence: ['D1', 'D5'],
      live: [
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'min_cgpa',
          value: 7.0,
          replaces: null,
          date: null,
        },
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'max_backlogs',
          value: 0,
          replaces: null,
          date: null,
        },
      ],
      ignored: [],
      conflicts: [],
    };

    const sentence = buildExplanationSentence(result);
    assert.equal(sentence, 'Ineligible: proven disqualified using D1, D5.');
    assert.doesNotMatch(sentence, /Helix Corp's maximum active backlogs/);
  });

  it('reports missing allowed_branches / CGPA / backlog facts accurately for insufficient_info', () => {
    const result: ExplainResponse = {
      decision: 'insufficient_info',
      evidence: ['D1'],
      live: [
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'min_cgpa',
          value: 7.0,
          replaces: null,
          date: null,
        },
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'max_backlogs',
          value: 0,
          replaces: null,
          date: null,
        },
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Helix Corp',
          field: 'allowed_branches',
          value: ['CSE', 'IT'],
          replaces: null,
          date: null,
          operator: 'in',
        },
      ],
      ignored: [],
      conflicts: [],
    };

    assert.equal(
      buildExplanationSentence(result),
      'Insufficient info: missing an authoritative student record for CGPA, active backlogs, and branch required by D1.',
    );
  });

  it('keeps deduplicated ignored count matching the listed IDs on eligible decisions', () => {
    const result: ExplainResponse = {
      decision: 'eligible',
      evidence: ['D1', 'D9', 'D20'],
      live: [
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Orion Systems',
          field: 'min_cgpa',
          value: 7.5,
          replaces: null,
          date: null,
          operator: '>=',
        },
        {
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          authority: 'official',
          subject: 'Orion Systems',
          field: 'max_backlogs',
          value: 0,
          replaces: null,
          date: null,
          operator: '==',
        },
        {
          id: 'D9',
          kind: 'student_fact',
          status_label: 'final',
          authority: 'official',
          subject: 'Kavya',
          field: 'active_backlogs',
          value: 0,
          replaces: null,
          date: null,
        },
        {
          id: 'D20',
          kind: 'correction',
          status_label: 'final',
          authority: 'official',
          subject: 'Kavya',
          field: 'cgpa',
          value: 7.6,
          replaces: 'D3',
          date: null,
        },
      ],
      ignored: [
        { id: 'D2', reason: 'draft' },
        { id: 'D2', reason: 'draft' },
        { id: 'D3', reason: 'superseded by D20' },
      ],
      conflicts: [],
    };

    assert.equal(
      buildExplanationSentence(result),
      'Eligible under D1: CGPA 7.6 in D20 (superseding D3) meets ≥ 7.5; 0 active backlogs in D9 meets ≤ 0. Ignored 2 superseded or non-authoritative records (D2, D3).',
    );
  });
});
