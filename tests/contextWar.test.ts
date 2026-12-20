import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateContextWar, parseCaseInput, validateApiOutput } from '../src/pipeline/index.ts';

describe('Context War - Milestone 1', () => {
  it('passes the demo case with exact decision and minimal evidence', () => {
    const result = evaluateContextWar({
      case_id: 'demo-nexa-asha',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 7.5.' },
        { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
        { id: 'D5', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.deepEqual(Object.keys(result).sort(), ['decision', 'evidence']);
    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D3', 'D5']);
  });

  it('returns ineligible with minimal proof even when other criteria are missing', () => {
    const result = evaluateContextWar({
      case_id: 'disqualifier-first',
      question: 'Is Ravi eligible for Acme?',
      documents: [
        { id: 'D1', text: 'Acme requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Ravi has 2 active backlogs.' },
        { id: 'D3', text: 'Draft policy: Acme requires CGPA >= 8.0.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D2']);
  });

  it('lets official correction replace an earlier student record', () => {
    const result = evaluateContextWar({
      case_id: 'official-correction',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.4.' },
        { id: 'D3', text: 'Asha has no active backlogs.' },
        { id: 'D4', text: 'Official correction: corrects D2. Asha has a CGPA of 6.8.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D4']);
  });

  it('ignores unofficial messages and rumors', () => {
    const result = evaluateContextWar({
      case_id: 'ignore-rumor',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
        { id: 'D3', text: 'Asha has no active backlogs.' },
        { id: 'D4', text: 'WhatsApp rumor: a friend heard Asha has 2 active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D2', 'D3']);
  });

  it('returns insufficient_info when required evidence is missing', () => {
    const result = evaluateContextWar({
      case_id: 'missing-fact',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
      ],
    });

    assert.equal(result.decision, 'insufficient_info');
    assert.deepEqual(result.evidence, ['D1']);
  });

  it('returns insufficient_info on conflicting records of equal authority', () => {
    const result = evaluateContextWar({
      case_id: 'equal-conflict',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
        { id: 'D3', text: 'Asha has a CGPA of 6.8.' },
        { id: 'D4', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'insufficient_info');
    assert.deepEqual(result.evidence, ['D1', 'D2', 'D3']);
  });

  it('supports tolerant input field names like "docs" and "content"', () => {
    const result = evaluateContextWar({
      caseId: 'tolerant-fields',
      query: 'Does Asha qualify for Nexa?',
      docs: [
        { doc_id: 'D1', content: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { doc_id: 'D2', body: 'Draft policy: Nexa requires CGPA >= 7.5.' },
        { doc_id: 'D3', message: 'Asha has a CGPA of 7.2.' },
        { doc_id: 'D5', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D3', 'D5']);
  });

  it('validates output strictly: dedupes, drops unknown IDs, caps at 5, and falls back safely', () => {
    const normalized = parseCaseInput({
      case_id: 'validator-check',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'One' },
        { id: 'D2', text: 'Two' },
        { id: 'D3', text: 'Three' },
        { id: 'D4', text: 'Four' },
        { id: 'D5', text: 'Five' },
        { id: 'D6', text: 'Six' },
      ],
    });

    const capped = validateApiOutput(
      'eligible',
      ['D1', 'D1', 'UNKNOWN', 'D2', 'D3', 'D4', 'D5', 'D6'],
      normalized,
    );
    assert.deepEqual(Object.keys(capped).sort(), ['decision', 'evidence']);
    assert.equal(capped.decision, 'eligible');
    assert.deepEqual(capped.evidence, ['D1', 'D2', 'D3', 'D4', 'D5']);

    const fallback = validateApiOutput('bogus_decision', ['UNKNOWN'], normalized);
    assert.equal(fallback.decision, 'insufficient_info');
    assert.deepEqual(fallback.evidence, ['D1']);
  });

  it('links "Official correction: D2 is replaced. Asha CGPA is 6.8." -> ineligible ["D1","D4"]', () => {
    const result = evaluateContextWar({
      case_id: 'bugfix-d2-replaced',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires a CGPA of at least 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
        { id: 'D3', text: 'Asha has no active backlogs.' },
        { id: 'D4', text: 'Official correction: D2 is replaced. Asha CGPA is 6.8.' },
      ],
    });

    assert.equal(result.decision, 'ineligible');
    assert.deepEqual(result.evidence, ['D1', 'D4']);
  });

  it('ignores correction about a different student ("Ravi CGPA is 6.0") -> eligible ["D1","D2","D3"]', () => {
    const result = evaluateContextWar({
      case_id: 'bugfix-different-student',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires a CGPA of at least 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
        { id: 'D3', text: 'Asha has no active backlogs.' },
        { id: 'D4', text: 'Official correction: D2 is replaced. Ravi CGPA is 6.0.' },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D2', 'D3']);
  });

  it('ignores unofficial student claim ("Asha says her CGPA is now 6.8") -> eligible ["D1","D2","D3"]', () => {
    const result = evaluateContextWar({
      case_id: 'bugfix-unofficial-says',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires a CGPA of at least 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
        { id: 'D3', text: 'Asha has no active backlogs.' },
        { id: 'D4', text: 'Asha says her CGPA is now 6.8' },
      ],
    });

    assert.equal(result.decision, 'eligible');
    assert.deepEqual(result.evidence, ['D1', 'D2', 'D3']);
  });
});
