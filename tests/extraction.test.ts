import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractCase } from '../src/extract/index.ts';
import { parseCaseInput } from '../src/pipeline/validate.ts';

function extractSingle(docText: string, question = 'Is Asha eligible for Nexa?') {
  const normalized = parseCaseInput({
    case_id: 'extract-test',
    question,
    documents: [{ id: 'D1', text: docText }],
  });
  return extractCase(normalized);
}

describe('Extractor Hardening', () => {
  describe('BACKLOGS, zero (active_backlogs = 0)', () => {
    const zeroPhrasings = [
      'Asha has no active backlogs.',
      'Asha has no pending backlog.',
      'Asha has no backlogs.',
      'Asha has zero backlogs.',
      'Asha has cleared all arrears.',
      'Asha cleared all backlogs.',
      'For Asha, all backlogs cleared.',
      'Asha has no arrears.',
      'Asha has no standing arrears.',
      'Asha has 0 active backlogs.',
      'Asha backlog count is 0.',
      'Asha has no history of arrears.',
    ];

    for (const text of zeroPhrasings) {
      it(`extracts active_backlogs = 0 from: "${text}"`, () => {
        const res = extractSingle(text);
        const rec = res.records.find((r) => r.field === 'active_backlogs');
        assert.ok(rec, `Expected active_backlogs record for: ${text}`);
        assert.equal(rec.value, 0);
      });
    }
  });

  describe('BACKLOGS, nonzero (active_backlogs = N)', () => {
    const nonzeroCases: Array<[string, number]> = [
      ['Asha has 2 active backlogs.', 2],
      ['Asha has 1 backlog.', 1],
      ['Asha has two arrears.', 2],
      ['Asha backlogs: 3.', 3],
      ['Asha has an active backlog in DBMS.', 1],
      ['Asha failed one subject and has not cleared it.', 1],
      ['Asha has pending arrears.', 1],
    ];

    for (const [text, expected] of nonzeroCases) {
      it(`extracts active_backlogs = ${expected} from: "${text}"`, () => {
        const res = extractSingle(text);
        const rec = res.records.find((r) => r.field === 'active_backlogs');
        assert.ok(rec, `Expected active_backlogs record for: ${text}`);
        assert.equal(rec.value, expected);
      });
    }
  });

  describe('CGPA and percentage separation', () => {
    const cgpaCases: Array<[string, number]> = [
      ['Asha CGPA stands at 7.0.', 7],
      ['Asha has a CGPA of 7.0.', 7],
      ['Asha CGPA is 7.0.', 7],
      ['Asha CGPA: 7.0.', 7],
      ['Asha has 7.0 CGPA.', 7],
      ['Asha scored a CGPA of 7.0.', 7],
      ['Asha secured 7.0 CGPA.', 7],
      ['Asha has GPA 7.0.', 7],
      ['Asha has CGPA of 7.', 7],
      ['Asha has CGPA of 7.25.', 7.25],
    ];

    for (const [text, expected] of cgpaCases) {
      it(`extracts cgpa = ${expected} from: "${text}"`, () => {
        const res = extractSingle(text);
        const rec = res.records.find((r) => r.field === 'cgpa');
        assert.ok(rec, `Expected cgpa record for: ${text}`);
        assert.equal(rec.value, expected);
      });
    }

    it('treats "70%" as percentage, not cgpa', () => {
      const res = extractSingle('Asha has 70%.');
      assert.equal(
        res.records.find((r) => r.field === 'cgpa'),
        undefined,
      );
      const pct = res.records.find((r) => r.field === 'percentage');
      assert.ok(pct);
      assert.equal(pct.value, 70);
    });
  });

  describe('POLICY thresholds and negated threshold', () => {
    const cgpaPolicyCases = [
      'Nexa requires a CGPA of at least 7.0.',
      'Nexa minimum CGPA 7.0.',
      'Nexa requires CGPA >= 7.0.',
      'Nexa requires CGPA of 7.0 or above.',
      'Nexa requires CGPA not below 7.0.',
      'Nexa has a cutoff of 7.0 CGPA.',
    ];

    for (const text of cgpaPolicyCases) {
      it(`extracts min_cgpa = 7 from: "${text}"`, () => {
        const res = extractSingle(text);
        const rec = res.records.find((r) => r.field === 'min_cgpa');
        assert.ok(rec, `Expected min_cgpa record for: ${text}`);
        assert.equal(rec.value, 7);
      });
    }

    const backlogPolicyCases: Array<[string, number]> = [
      ['Nexa allows no more than 1 active backlog.', 1],
      ['Nexa policy: zero active backlogs allowed.', 0],
      ['Nexa allows at most 2 backlogs.', 2],
    ];

    for (const [text, expected] of backlogPolicyCases) {
      it(`extracts max_backlogs = ${expected} from: "${text}"`, () => {
        const res = extractSingle(text);
        const rec = res.records.find((r) => r.field === 'max_backlogs');
        assert.ok(rec, `Expected max_backlogs record for: ${text}`);
        assert.equal(rec.value, expected);
      });
    }

    it('does not set min_cgpa for negated threshold "does NOT require a minimum CGPA"', () => {
      const res = extractSingle('Nexa does NOT require a minimum CGPA.');
      assert.equal(
        res.records.find((r) => r.field === 'min_cgpa'),
        undefined,
      );
    });
  });

  describe('CORRECTION markers (kind = correction, official)', () => {
    const correctionPhrasings = [
      'Official correction: Asha CGPA is 6.8.',
      'Corrected record: Asha CGPA is 6.8.',
      'Revised: Asha CGPA is 6.8.',
      'Amended: Asha CGPA is 6.8.',
      'Update from the registrar: Asha CGPA is 6.8.',
      'Registrar update: Asha CGPA is 6.8.',
      'Exam cell correction: Asha CGPA is 6.8.',
    ];

    for (const text of correctionPhrasings) {
      it(`classifies as official correction: "${text}"`, () => {
        const res = extractSingle(text);
        const rec = res.records.find((r) => r.field === 'cgpa');
        assert.ok(rec, `Expected cgpa record for: ${text}`);
        assert.equal(rec.kind, 'correction');
        assert.equal(rec.authority, 'official');
        assert.equal(rec.value, 6.8);
      });
    }
  });

  describe('UNOFFICIAL markers and official header exceptions', () => {
    const unofficialPhrasings = [
      'I heard Asha has a CGPA of 6.5.',
      'Someone said Asha has 2 backlogs.',
      'Rumor: Nexa cutoff is 8.0.',
      'My friend said the cutoff is 6.0.',
      'A TA mentioned Asha failed DBMS.',
      'Apparently Asha has a backlog.',
      'I think Asha has a CGPA of 6.9.',
      'Not sure if Asha has zero backlogs.',
      'Unverified: Asha CGPA is 6.4.',
      'Asha says her CGPA is now 6.8.',
    ];

    for (const text of unofficialPhrasings) {
      it(`classifies as unofficial: "${text}"`, () => {
        const res = extractSingle(text);
        assert.equal(res.records.length, 1);
        assert.equal(res.records[0].authority, 'unofficial');
      });
    }

    const officialExceptions = [
      'Official notice says Asha CGPA is 6.8.',
      'Registrar said Asha has no active backlogs.',
      'Exam cell says Asha has a CGPA of 7.4.',
      'Placement office says Nexa requires CGPA >= 7.0.',
      'Placement cell said Nexa allows zero active backlogs.',
    ];

    for (const text of officialExceptions) {
      it(`keeps official despite "says"/"said": "${text}"`, () => {
        const res = extractSingle(text);
        assert.ok(res.records.length >= 1, `Expected record for: ${text}`);
        assert.equal(res.records[0].authority, 'official');
      });
    }
  });
});
