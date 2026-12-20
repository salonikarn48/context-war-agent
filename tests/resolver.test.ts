import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateContextWar } from '../src/pipeline/index.ts';
import { resolveRecords } from '../src/resolve/index.ts';
import type { StructuredRecord } from '../src/types/contextWar.ts';

function makeRecord(overrides: Partial<StructuredRecord> & Pick<StructuredRecord, 'id'>): StructuredRecord {
  return {
    kind: 'student_fact',
    status_label: 'unknown',
    authority: 'official',
    subject: 'Asha',
    field: 'cgpa',
    value: 7.2,
    replaces: null,
    date: null,
    ...overrides,
  };
}

describe('Resolver - Milestone 2', () => {
  it('1. final policy beats draft policy', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'draft',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.5,
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D2');
    assert.match(out.ignored[0].reason, /final policy D1/i);
  });

  it('2. draft dated later than final still loses', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
          date: '2025-03-01',
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'draft',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 8.0,
          date: '2025-04-15',
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D2');
    assert.match(out.ignored[0].reason, /draft/i);
  });

  it('2b. when two final policies have dates, the later one wins', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
          date: '2025-02-01',
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 6.5,
          date: '2025-03-10',
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D2']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored[0].id, 'D1');
  });

  it('3. correction chain: D12 corrects D7, D7 corrects D3 -> only D12 live', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D3', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.0 }),
      makeRecord({
        id: 'D7',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 7.4,
        replaces: 'D3',
      }),
      makeRecord({
        id: 'D12',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 6.8,
        replaces: 'D7',
      }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D12']);
    assert.equal(out.live[0].value, 6.8);
    assert.equal(out.conflicts.length, 0);
    assert.deepEqual(out.ignored.map((i) => i.id).sort(), ['D3', 'D7']);
  });

  it('4. correction about a different student is NOT applied', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D3', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({
        id: 'D8',
        kind: 'correction',
        subject: 'Ravi',
        field: 'cgpa',
        value: 6.1,
        replaces: 'D3',
      }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D3']);
    assert.equal(out.live[0].value, 7.2);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D8');
    assert.match(out.ignored[0].reason, /subject/i);
  });

  it('5. correction about a different field is NOT applied', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D3', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({
        id: 'D9',
        kind: 'correction',
        subject: 'Asha',
        field: 'active_backlogs',
        value: 2,
        replaces: 'D3',
      }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D3']);
    assert.equal(out.live[0].value, 7.2);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D9');
    assert.match(out.ignored[0].reason, /field/i);
  });

  it('6. unofficial message ("my friend said the cutoff is 6.0") is ignored', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
        }),
        makeRecord({
          id: 'D4',
          kind: 'noise',
          authority: 'unofficial',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 6.0,
          replaces: 'D1',
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D4');
    assert.match(out.ignored[0].reason, /unofficial/i);
  });

  it('7. policy for another drive is not used', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'final',
          subject: 'Zeta',
          field: 'min_cgpa',
          value: 9.0,
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D2');
    assert.match(out.ignored[0].reason, /different drive/i);
  });

  it('8. two official records with different CGPA for same student -> reported in conflicts', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D4', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D9', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 6.8 }),
    ]);

    assert.equal(out.live.length, 0);
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0], {
      subject: 'Asha',
      field: 'cgpa',
      ids: ['D4', 'D9'],
    });
  });

  it('9. cyclic corrections (D5 corrects D6, D6 corrects D5) do not crash', () => {
    const out = resolveRecords([
      makeRecord({
        id: 'D5',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 7.0,
        replaces: 'D6',
      }),
      makeRecord({
        id: 'D6',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 7.8,
        replaces: 'D5',
      }),
    ]);

    assert.equal(out.live.length, 0);
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D5', 'D6']);
    assert.ok(out.ignored.some((i) => /cyclic/i.test(i.reason)));
  });

  it('10. correction without explicit target links to most recent earlier same-subject, same-field record', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D1', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.0 }),
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.8, replaces: null }),
    ]);

    // D3 replaces the most recent earlier record (D2); untouched D1 (7.0) conflicts with D3 (6.8).
    assert.ok(out.ignored.some((i) => i.id === 'D2' && /D3/.test(i.reason)));
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D1', 'D3']);
  });

  it('10b. correction without explicit target replaces single earlier same-subject, same-field record cleanly', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.8, replaces: null }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D3']);
    assert.equal(out.conflicts.length, 0);
    assert.ok(out.ignored.some((i) => i.id === 'D2' && /D3/.test(i.reason)));
  });

  it('11. explicit target ID takes priority over implicit fallback', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D1', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.0 }),
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.8, replaces: 'D1' }),
    ]);

    // D3 explicitly replaced D1, so D2 was NOT replaced by fallback -> D2 and D3 conflict!
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D2', 'D3']);
    assert.ok(out.ignored.some((i) => i.id === 'D1'));
  });

  it('12. correction chain of length 2 (D3 -> D2 -> D1) keeps only head live', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D1', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 6.4 }),
      makeRecord({ id: 'D2', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 7.0, replaces: 'D1' }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 7.6, replaces: 'D2' }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D3']);
    assert.equal(out.live[0].value, 7.6);
    assert.equal(out.conflicts.length, 0);
    assert.ok(out.ignored.some((i) => i.id === 'D1' && /superseded by correction D3/i.test(i.reason)));
    assert.ok(out.ignored.some((i) => i.id === 'D2' && /superseded by correction D3/i.test(i.reason)));
  });

  it('13. correction chain of length 3 (D4 -> D3 -> D2 -> D1) keeps only head live', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D1', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 6.2 }),
      makeRecord({ id: 'D2', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.8, replaces: 'D1' }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 7.1, replaces: 'D2' }),
      makeRecord({ id: 'D4', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 7.9, replaces: 'D3' }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D4']);
    assert.equal(out.live[0].value, 7.9);
    assert.equal(out.conflicts.length, 0);
    for (const deadId of ['D1', 'D2', 'D3']) {
      assert.ok(
        out.ignored.some((i) => i.id === deadId && /superseded by correction D4/i.test(i.reason)),
        `expected ${deadId} to be superseded by D4`,
      );
    }
  });

  it('14. 3-node cyclic correction chain (D1 -> D2 -> D3 -> D1) does not crash', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D1', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.5, replaces: 'D3' }),
      makeRecord({ id: 'D2', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 7.0, replaces: 'D1' }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 7.5, replaces: 'D2' }),
    ]);

    assert.equal(out.live.length, 0);
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D1', 'D2', 'D3']);
    assert.ok(out.ignored.filter((i) => /cyclic/i.test(i.reason)).length === 3);
  });

  it('15. end-to-end supersession chain with shorthand company matching "<Company> Tech" policy', () => {
    const result = evaluateContextWar({
      question: 'Is Meera eligible for Helios?',
      documents: [
        { id: 'D1', text: 'Final Circular — Helios Tech\nAggregate GPA >= 7.2 | Arrears: 0' },
        { id: 'D2', text: 'Initial Extract | Meera | Aggregate GPA | 6.5 | Arrears | 0' },
        { id: 'D3', text: "In supersession of D2: Meera's aggregate GPA is adjusted to 7.0." },
        { id: 'D4', text: "In supersession of D3: After final verification, Meera's aggregate GPA is 7.5." },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.ok(result.evidence.includes('D1'), `expected D1 in ${JSON.stringify(result.evidence)}`);
    assert.ok(result.evidence.includes('D4'), `expected D4 in ${JSON.stringify(result.evidence)}`);
  });

  it('16. end-to-end length-3 correction chain using supersedes/replaces/corrects phrasing', () => {
    const result = evaluateContextWar({
      question: 'Is Rohan eligible for Zenith?',
      documents: [
        { id: 'D1', text: 'Final Policy — Zenith Tech\nCGPA >= 7.5 | Backlogs: 0' },
        { id: 'D2', text: 'Initial Extract | Rohan | CGPA | 6.4 | Backlogs | 0' },
        { id: 'D3', text: "Corrects D2: Rohan's CGPA is 6.9." },
        { id: 'D4', text: "Replaces D3: Rohan's CGPA is 7.2." },
        { id: 'D5', text: "Supersedes D4: Rohan's CGPA is 7.8." },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.ok(result.evidence.includes('D1'), `expected D1 in ${JSON.stringify(result.evidence)}`);
    assert.ok(result.evidence.includes('D5'), `expected D5 in ${JSON.stringify(result.evidence)}`);
  });

  it('17. agreeing duplicate prefers clean record over partially superseded record', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D15', kind: 'student_fact', subject: 'Riya', field: 'cgpa', value: 6.5 }),
      makeRecord({ id: 'D15', kind: 'student_fact', subject: 'Riya', field: 'active_backlogs', value: 0 }),
      makeRecord({ id: 'D20', kind: 'student_fact', subject: 'Riya', field: 'active_backlogs', value: 0 }),
      makeRecord({ id: 'D23', kind: 'correction', subject: 'Riya', field: 'cgpa', value: 7.5, replaces: 'D15' }),
    ]);

    assert.deepEqual(
      out.live.map((r) => [r.id, r.field, r.value]).sort(),
      [
        ['D20', 'active_backlogs', 0],
        ['D23', 'cgpa', 7.5],
      ],
    );
    assert.equal(out.conflicts.length, 0);
    assert.ok(out.ignored.some((i) => i.id === 'D15' && /duplicate record matching D20/i.test(i.reason)));
    assert.ok(!out.ignored.some((i) => i.id === 'D20'));
  });

  it('18. untouched field on partially superseded record remains live when no independent doc exists', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Riya', field: 'cgpa', value: 6.5 }),
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Riya', field: 'active_backlogs', value: 0 }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Riya', field: 'cgpa', value: 7.5, replaces: 'D2' }),
    ]);

    assert.deepEqual(
      out.live.map((r) => [r.id, r.field, r.value]).sort(),
      [
        ['D2', 'active_backlogs', 0],
        ['D3', 'cgpa', 7.5],
      ],
    );
    assert.equal(out.conflicts.length, 0);
  });

  it('19. untouched field on partially superseded record still conflicts when independent doc disagrees', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D15', kind: 'student_fact', subject: 'Riya', field: 'cgpa', value: 6.5 }),
      makeRecord({ id: 'D15', kind: 'student_fact', subject: 'Riya', field: 'active_backlogs', value: 0 }),
      makeRecord({ id: 'D20', kind: 'student_fact', subject: 'Riya', field: 'active_backlogs', value: 1 }),
      makeRecord({ id: 'D23', kind: 'correction', subject: 'Riya', field: 'cgpa', value: 7.5, replaces: 'D15' }),
    ]);

    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D15', 'D20']);
    assert.equal(out.conflicts[0].field, 'active_backlogs');
  });

  it('20. end-to-end single-field supersession cites clean supplementary-exam doc over partially superseded doc', () => {
    const result = evaluateContextWar({
      question: 'Is Kabir eligible for Vertex?',
      documents: [
        { id: 'D1', text: 'Final Notice — Vertex: Aggregate GPA >= 7.0; backlogs are not allowed.' },
        { id: 'D2', text: 'Registrar | Kabir | Aggregate GPA | 6.5 | Arrears | 0' },
        { id: 'D3', text: 'Exam Cell: Kabir has 0 supplementary exams pending.' },
        { id: 'D4', text: "In supersession of D2, Kabir's aggregate GPA is 7.5." },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D3', 'D4']);
  });

  it('21. later draft with shorthand company name never overrides earlier final policy with corporate suffix', () => {
    const result = evaluateContextWar({
      question: 'Does Dev qualify forCedar?'.replace('forCedar', 'for Cedar'),
      documents: [
        {
          id: 'D1',
          text: 'Ref: TPO/2026/101\nDate: 02/10/2026\nFINAL POLICY — Cedar Systems\nMinimum aggregate GPA: 7.6. Backlogs are not allowed.',
        },
        {
          id: 'D2',
          text: 'DRAFT DISCUSSION NOTE\nDate: 15-Mar-2026\nSubject: Cedar cutoff relaxation\nProposal under review: aggregate GPA >= 6.5 and zero arrears.',
        },
        {
          id: 'D3',
          text: 'Student Sheet — Dev\nAggregate GPA | 7.3\nStanding arrears | 0',
        },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D3']);
  });

  it('22. draft appearing after final policy (by both order and date) still loses', () => {
    const result = evaluateContextWar({
      question: 'Is Tara eligible for Maple?',
      documents: [
        {
          id: 'D1',
          text: 'Date: 2026-01-10\nFinal Policy — Maple: Minimum CGPA 7.5. Zero backlogs.',
        },
        {
          id: 'D2',
          text: 'Date: 2026-04-20\nProposed Policy (Draft) — Maple: CGPA >= 6.0. Zero backlogs.',
        },
        {
          id: 'D3',
          text: 'Registrar | Tara | CGPA | 7.2 | Backlogs | 0',
        },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D3']);
  });
});
