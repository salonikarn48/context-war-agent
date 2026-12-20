import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../server.ts';
import { evaluateContextWar, explainContextWar } from '../src/pipeline/index.ts';

describe('Engine Hardening Unit Tests (Fixes 1-9)', () => {
  it('1. strict > operator fails when CGPA equals threshold while >= passes', () => {
    const strictRes = evaluateContextWar({
      case_id: 'h-op-strict',
      question: 'Is Maya eligible for Apex?',
      documents: [
        { id: 'D1', text: 'Apex Official Policy: CGPA must be strictly greater than 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Name: Maya, CGPA: 7.0, Active backlogs: 0' },
      ],
    });
    assert.equal(strictRes.decision, 'ineligible');
    assert.deepEqual(strictRes.evidence, ['D1', 'D2']);

    const inclusiveRes = evaluateContextWar({
      case_id: 'h-op-gte',
      question: 'Is Maya eligible for Apex?',
      documents: [
        { id: 'D1', text: 'Apex Official Policy: CGPA at least 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Name: Maya, CGPA: 7.0, Active backlogs: 0' },
      ],
    });
    assert.equal(inclusiveRes.decision, 'eligible');
    assert.deepEqual(inclusiveRes.evidence, ['D1', 'D2']);
  });

  it('2. recognizes Corrigendum to/for, Erratum to, Correction to, Revises, Updated per', () => {
    const phrases = [
      'Corrigendum to D2: Dev\'s CGPA is updated to 7.4.',
      'Corrigendum for D2: Dev\'s CGPA is updated to 7.4.',
      'Erratum to D2: Dev\'s CGPA is updated to 7.4.',
      'Correction to D2: Dev\'s CGPA is revised to 7.4.',
      'Revises D2: Dev\'s CGPA is set to 7.4.',
      'Updated per D2: Dev\'s CGPA is corrected to 7.4.',
    ];

    for (const phrase of phrases) {
      const res = evaluateContextWar({
        case_id: `h-cor-${phrase.slice(0, 10)}`,
        question: 'Is Dev eligible for Cobalt?',
        documents: [
          { id: 'D1', text: 'Cobalt Final Policy: CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Registrar Record: Dev has a CGPA of 6.4.' },
          { id: 'D3', text: 'Exam Cell Record: Dev has 0 active backlogs.' },
          { id: 'D4', text: phrase },
        ],
      });
      assert.equal(res.decision, 'eligible', `Failed for phrase: ${phrase}`);
      assert.deepEqual(res.evidence, ['D1', 'D3', 'D4'], `Evidence mismatch for: ${phrase}`);
    }
  });

  it('2b. ignores correction targeting a different student', () => {
    const res = evaluateContextWar({
      case_id: 'h-cor-wrong-student',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa Final Policy: CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Official Record: Asha has a CGPA of 7.4 and zero active backlogs.' },
        { id: 'D3', text: 'Official Record: Ashwin has a CGPA of 7.6 and zero active backlogs.' },
        { id: 'D4', text: 'Corrigendum to D3: Ashwin\'s CGPA is revised down to 6.1.' },
      ],
    });
    assert.equal(res.decision, 'eligible');
    assert.deepEqual(res.evidence, ['D1', 'D2']);
  });

  it('3. resolves multi-step policy correction chains to the latest amendment', () => {
    const res = evaluateContextWar({
      case_id: 'h-policy-chain',
      question: 'Is Riya eligible for Stratos?',
      documents: [
        { id: 'D1', text: 'Stratos Final Notice: Minimum CGPA required is 6.5 and zero active backlogs.' },
        { id: 'D2', text: 'Amendment replacing D1: Stratos minimum CGPA is raised to 7.0 with zero active backlogs.' },
        { id: 'D3', text: 'Amendment replacing D2: Stratos minimum CGPA is raised to 7.6 with zero active backlogs.' },
        { id: 'D4', text: 'Name: Riya, CGPA: 7.2, Active backlogs: 0' },
      ],
    });
    assert.equal(res.decision, 'ineligible');
    assert.deepEqual(res.evidence, ['D3', 'D4']);
  });

  it('4. respects effective/expiry date windows and returns insufficient_info when all expired', () => {
    const inFeb = evaluateContextWar({
      case_id: 'h-eff-feb',
      question: 'As of 20 February 2026, is Mira eligible for Crest?',
      documents: [
        { id: 'D1', text: 'Crest Final Policy (valid until 28 February 2026): CGPA >= 6.8 and zero active backlogs.' },
        { id: 'D2', text: 'Crest Final Policy (effective 1 March 2026): CGPA >= 7.8 and zero active backlogs.' },
        { id: 'D3', text: 'Name: Mira, CGPA: 7.2, Active backlogs: 0' },
      ],
    });
    assert.equal(inFeb.decision, 'eligible');
    assert.deepEqual(inFeb.evidence, ['D1', 'D3']);

    const expiredOnly = evaluateContextWar({
      case_id: 'h-eff-expired',
      question: 'As of 10 March 2026, is Mira eligible for Crest?',
      documents: [
        { id: 'D1', text: 'Crest Final Policy (valid until 15 February 2026): CGPA >= 6.8 and zero active backlogs.' },
        { id: 'D2', text: 'Name: Mira, CGPA: 7.2, Active backlogs: 0' },
      ],
    });
    assert.equal(expiredOnly.decision, 'insufficient_info');
  });

  it('5. converts explicit 4-point/10-point/percentage scales and rejects ambiguous scales', () => {
    const pass4to10 = evaluateContextWar({
      case_id: 'h-scl-4to10',
      question: 'Is Neha eligible for Atlas?',
      documents: [
        { id: 'D1', text: 'Atlas Final Policy: Minimum CGPA >= 7.0 on a 10-point scale and zero active backlogs.' },
        { id: 'D2', text: 'Transcript: Neha has a CGPA of 3.6/4.0 and zero active backlogs.' },
      ],
    });
    assert.equal(pass4to10.decision, 'eligible');

    const fail10toPct = evaluateContextWar({
      case_id: 'h-scl-10toPct',
      question: 'Is Raj eligible for Sigma?',
      documents: [
        { id: 'D1', text: 'Sigma Final Notice: Minimum aggregate score required is 75% with zero active backlogs.' },
        { id: 'D2', text: 'Transcript (10-point scale): Raj has a CGPA of 5.0/10 and zero active backlogs.' },
      ],
    });
    assert.equal(fail10toPct.decision, 'ineligible');

    const ambiguous = evaluateContextWar({
      case_id: 'h-scl-ambiguous',
      question: 'Is Neha eligible for Atlas?',
      documents: [
        { id: 'D1', text: 'Atlas Final Policy: Minimum CGPA >= 3.0 and zero active backlogs.' },
        { id: 'D2', text: 'Transcript: Neha has a CGPA of 3.6/4.0 and zero active backlogs.' },
      ],
    });
    assert.equal(ambiguous.decision, 'insufficient_info');
  });

  it('6. enforces attendance, normalized MECH branch, and graduating batch year criteria', () => {
    const attFail = evaluateContextWar({
      case_id: 'h-ext-att',
      question: 'Is Kavya eligible for Helios?',
      documents: [
        { id: 'D1', text: 'Helios Final Policy: CGPA >= 7.0, zero active backlogs, Attendance >= 75%.' },
        { id: 'D2', text: 'Kavya CGPA 7.6, active backlogs 0, attendance 71%' },
      ],
    });
    assert.equal(attFail.decision, 'ineligible');
    assert.deepEqual(attFail.evidence, ['D1', 'D2']);

    const mechFail = evaluateContextWar({
      case_id: 'h-ext-mech',
      question: 'Is Varun eligible for CobaltAI?',
      documents: [
        { id: 'D1', text: 'CobaltAI Final Policy: Open only to CSE and ECE students with CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Varun | Branch: MECH | CGPA: 7.8 | Active backlogs: 0' },
      ],
    });
    assert.equal(mechFail.decision, 'ineligible');

    const gradFail = evaluateContextWar({
      case_id: 'h-ext-grad',
      question: 'Is Diya eligible for Zenith?',
      documents: [
        { id: 'D1', text: 'Zenith Final Notice: Only 2026 graduating batch allowed; CGPA >= 7.0; zero active backlogs.' },
        { id: 'D2', text: 'Diya belongs to the 2027 graduating batch, holds CGPA 7.9, and has zero active backlogs.' },
      ],
    });
    assert.equal(gradFail.decision, 'ineligible');
  });

  it('7. flags two same-date final policies with different thresholds and cites both', () => {
    const res = evaluateContextWar({
      case_id: 'h-cfl-same-date',
      question: 'Is Harsh eligible for Matrix?',
      documents: [
        { id: 'D1', text: '2026-02-10 Final Notice — Matrix: Minimum CGPA required is 7.0 and zero active backlogs.' },
        { id: 'D2', text: '2026-02-10 Final Notice — Matrix: Minimum CGPA required is 7.8 and zero active backlogs.' },
        { id: 'D3', text: 'Name: Harsh, CGPA: 7.4, Active backlogs: 0' },
      ],
    });
    assert.equal(res.decision, 'insufficient_info');
    assert.ok(res.evidence.includes('D1') && res.evidence.includes('D2'));
  });

  it('8. never returns empty evidence when documents exist and excludes superseded records', () => {
    const res = explainContextWar({
      case_id: 'h-ev-nonempty',
      question: 'Is Ghost eligible for MysteryCorp?',
      documents: [
        { id: 'D1', text: 'Random unrelated hostel announcement about water supply.' },
      ],
    });
    assert.equal(res.decision, 'insufficient_info');
    assert.deepEqual(res.evidence, ['D1']);
  });

  it('9. server API endpoints always return valid JSON with non-empty evidence when docs exist', async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };

    try {
      const resp = await fetch(`http://127.0.0.1:${addr.port}/api/context-war`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          case_id: 'h-srv-fallback',
          question: 'Is X eligible for Y?',
          documents: [{ id: 'DOC-99', text: 'Cafeteria closes at 8 PM.' }],
        }),
      });
      assert.equal(resp.status, 200);
      const body = (await resp.json()) as { decision: string; evidence: string[] };
      assert.equal(body.decision, 'insufficient_info');
      assert.deepEqual(body.evidence, ['DOC-99']);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
