import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateContextWar } from '../src/pipeline/index.ts';

describe('Decision and Evidence Hardening', () => {
  it('a. eligible at exact boundary: CGPA 7.0 vs min 7.0', () => {
    const result = evaluateContextWar({
      case_id: 'boundary-cgpa-exact',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.0.' },
        { id: 'D3', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D2', 'D3']);
  });

  it('b. ineligible from CGPA alone while backlog record is missing -> policy + CGPA record', () => {
    const result = evaluateContextWar({
      case_id: 'ineligible-cgpa-missing-backlog',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 6.4.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D2']);
  });

  it('c. ineligible from backlogs alone while CGPA conflicts at equal authority', () => {
    const result = evaluateContextWar({
      case_id: 'ineligible-backlog-cgpa-conflict',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.4.' },
        { id: 'D3', text: 'Asha has a CGPA of 6.6.' },
        { id: 'D4', text: 'Asha has 2 active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D4']);
  });

  it('d. both criteria fail -> proves only one failing criterion (2 IDs)', () => {
    const result = evaluateContextWar({
      case_id: 'both-fail-minimal',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 6.2.' },
        { id: 'D3', text: 'Asha has 3 active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.equal(result.evidence.length, 2);
    assert.ok(result.evidence.includes('D1'));
    assert.ok(result.evidence.includes('D2') || result.evidence.includes('D3'));
  });

  it('e. missing policy -> insufficient_info', () => {
    const result = evaluateContextWar({
      case_id: 'missing-policy',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Asha has a CGPA of 7.8.' },
        { id: 'D2', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'insufficient_info');
    assert.ok(result.evidence.length >= 1 && result.evidence.length <= 5);
  });

  it('f. policy conflict (two finals, same date, different thresholds) -> insufficient_info', () => {
    const result = evaluateContextWar({
      case_id: 'policy-conflict-same-date',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Final policy 2025-03-01: Nexa requires CGPA >= 7.0.' },
        { id: 'D2', text: 'Final policy 2025-03-01: Nexa requires CGPA >= 7.5.' },
        { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
      ],
    });

    assert.equal(result.decision, 'insufficient_info');
    assert.deepEqual(result.evidence, ['D1', 'D2']);
  });

  it('g. policy split across two documents -> eligible with 4 IDs', () => {
    const result = evaluateContextWar({
      case_id: 'split-policy',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0.' },
        { id: 'D2', text: 'Nexa policy: zero active backlogs allowed.' },
        { id: 'D3', text: 'Asha has a CGPA of 7.4.' },
        { id: 'D4', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D2', 'D3', 'D4']);
    assert.equal(result.evidence.length, 4);
  });

  it('h. correction flips eligible -> ineligible and cites correction, not old record', () => {
    const result = evaluateContextWar({
      case_id: 'correction-flips-decision',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.6.' },
        { id: 'D3', text: 'Asha has no active backlogs.' },
        { id: 'D4', text: 'Official correction: corrects D2. Asha CGPA is 6.5.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D4']);
    assert.ok(!result.evidence.includes('D2'));
  });

  it('i. unrelated and noise documents never appear in evidence', () => {
    const result = evaluateContextWar({
      case_id: 'no-noise-in-evidence',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 8.0.' },
        { id: 'D3', text: 'Zeta requires CGPA >= 9.0.' },
        { id: 'D4', text: 'Ravi has a CGPA of 5.5 and 3 active backlogs.' },
        { id: 'D5', text: 'I heard Asha has 4 backlogs.' },
        { id: 'D6', text: 'Campus cafeteria opens at 8 AM.' },
        { id: 'D7', text: 'Asha has a CGPA of 7.5.' },
        { id: 'D8', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D7', 'D8']);
  });

  it('j. evidence has no duplicates and never exceeds 5', () => {
    const result = evaluateContextWar({
      case_id: 'evidence-dedup-cap',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0.' },
        { id: 'D2', text: 'Nexa requires CGPA >= 7.5.' },
        { id: 'D3', text: 'Nexa requires CGPA >= 8.0.' },
        { id: 'D4', text: 'Nexa requires CGPA >= 8.5.' },
        { id: 'D5', text: 'Nexa requires CGPA >= 9.0.' },
        { id: 'D6', text: 'Nexa requires CGPA >= 9.5.' },
        { id: 'D7', text: 'Asha has a CGPA of 7.2.' },
      ],
    });

    assert.equal(result.decision, 'insufficient_info');
    assert.ok(result.evidence.length >= 1 && result.evidence.length <= 5);
    assert.equal(new Set(result.evidence).size, result.evidence.length);
  });

  it('k. Case F -> ineligible, evidence ["D1","D6"]', () => {
    const result = evaluateContextWar({
      case_id: 'case-f',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires a CGPA of at least 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 7.5.' },
        { id: 'D3', text: 'Asha CGPA stands at 7.2.' },
        { id: 'D4', text: 'Asha has cleared all arrears.' },
        { id: 'D5', text: 'I heard Asha has 2 active backlogs.' },
        { id: 'D6', text: 'Registrar update: Asha has an active backlog in DBMS.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D6']);
  });
});
