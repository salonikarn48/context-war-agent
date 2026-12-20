import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.ts';

let server: Server;
let baseUrl: string;

async function postJson<T = unknown>(path: string, body: unknown): Promise<{
  status: number;
  contentType: string;
  corsOrigin: string | null;
  data: T;
}> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    contentType: res.headers.get('content-type') ?? '',
    corsOrigin: res.headers.get('access-control-allow-origin'),
    data: (await res.json()) as T,
  };
}

describe('End-to-End HTTP API', () => {
  before(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('GET /health returns { ok: true } with JSON content-type and CORS', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/i);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await res.json(), { ok: true });
  });

  it('handles OPTIONS CORS preflight requests', async () => {
    const res = await fetch(`${baseUrl}/api/context-war`, { method: 'OPTIONS' });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.match(res.headers.get('access-control-allow-methods') ?? '', /POST/);
  });

  it('demo case -> eligible ["D1","D3","D5"]', async () => {
    const { status, contentType, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'demo-e2e',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 7.5.' },
          { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
          { id: 'D5', text: 'Asha has no active backlogs.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.match(contentType, /application\/json/i);
    assert.deepEqual(Object.keys(data).sort(), ['decision', 'evidence']);
    assert.equal(data.decision, 'eligible');
    assert.deepEqual(data.evidence, ['D1', 'D3', 'D5']);
  });

  it('Case A: correction flips to ineligible -> ["D1","D4"]', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'case-a',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Asha has a CGPA of 7.5.' },
          { id: 'D3', text: 'Asha has no active backlogs.' },
          { id: 'D4', text: 'Official correction: corrects D2. Asha CGPA is 6.4.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'ineligible');
    assert.deepEqual(data.evidence, ['D1', 'D4']);
  });

  it('Case E: correction flips to eligible -> ["D1","D3","D4"]', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'case-e',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Asha has a CGPA of 6.4.' },
          { id: 'D3', text: 'Asha has no active backlogs.' },
          { id: 'D4', text: 'Official correction: corrects D2. Asha CGPA is 7.6.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'eligible');
    assert.deepEqual(data.evidence, ['D1', 'D3', 'D4']);
  });

  it('Test B: unofficial "Asha says her CGPA is actually 8.0" ignored -> ineligible ["D1","D2"]', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'test-b',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Asha has a CGPA of 6.5.' },
          { id: 'D3', text: 'Asha has no active backlogs.' },
          { id: 'D4', text: 'Asha says her CGPA is actually 8.0.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'ineligible');
    assert.deepEqual(data.evidence, ['D1', 'D2']);
  });

  it('missing backlog fact -> insufficient_info, evidence includes the policy', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'missing-backlog-e2e',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Asha has a CGPA of 7.4.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'insufficient_info');
    assert.ok(data.evidence.includes('D1'));
  });

  it('correction about a different student ("Ravi") is not applied', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'diff-student-e2e',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Asha has a CGPA of 7.4.' },
          { id: 'D3', text: 'Asha has no active backlogs.' },
          { id: 'D4', text: 'Official correction: D2 is replaced. Ravi CGPA is 5.8.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'eligible');
    assert.deepEqual(data.evidence, ['D1', 'D2', 'D3']);
  });

  it('draft policy dated later than final policy does not win', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'draft-later-e2e',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Final policy 2025-03-01: Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Draft policy 2025-04-15: Nexa requires CGPA >= 8.0.' },
          { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
          { id: 'D4', text: 'Asha has no active backlogs.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'eligible');
    assert.deepEqual(data.evidence, ['D1', 'D3', 'D4']);
  });

  it('policy for a different company is ignored', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'other-company-e2e',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Zeta requires CGPA >= 9.0 and zero active backlogs.' },
          { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
          { id: 'D4', text: 'Asha has no active backlogs.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'eligible');
    assert.deepEqual(data.evidence, ['D1', 'D3', 'D4']);
  });

  it('documents given under "docs" with "content" fields and unicode text still work', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'docs-content-unicode',
        question: 'Is Asha eligible for Nexa?',
        docs: [
          { doc_id: 'D1', content: 'Nexa requires CGPA\u00A0\u2265\u00A07.0 and zero active backlogs.' },
          { doc_id: 'D2', content: '\u201CAsha\u201D has a CGPA of 7.2.' },
          { doc_id: 'D3', content: 'Asha has no active backlogs.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'eligible');
    assert.deepEqual(data.evidence, ['D1', 'D2', 'D3']);
  });

  it('empty documents array returns a valid HTTP 200 response', async () => {
    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'empty-docs',
        question: 'Is Asha eligible for Nexa?',
        documents: [],
      },
    );

    assert.equal(status, 200);
    assert.deepEqual(Object.keys(data).sort(), ['decision', 'evidence']);
    assert.equal(data.decision, 'insufficient_info');
    assert.deepEqual(data.evidence, []);
  });

  it('30 documents including 25 irrelevant ones return at most 5 distinct evidence IDs', async () => {
    const irrelevant = Array.from({ length: 25 }, (_, i) => ({
      id: `N${i + 1}`,
      text: `Unrelated campus notice #${i + 1}: library closes at ${6 + (i % 4)} PM.`,
    }));

    const { status, data } = await postJson<{ decision: string; evidence: string[] }>(
      '/api/context-war',
      {
        case_id: 'thirty-docs',
        question: 'Is Asha eligible for Nexa?',
        documents: [
          ...irrelevant.slice(0, 10),
          { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
          { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 8.5.' },
          ...irrelevant.slice(10, 18),
          { id: 'D3', text: 'Asha has a CGPA of 7.3.' },
          { id: 'D4', text: 'I heard Asha has 2 active backlogs.' },
          ...irrelevant.slice(18),
          { id: 'D5', text: 'Asha has no active backlogs.' },
        ],
      },
    );

    assert.equal(status, 200);
    assert.equal(data.decision, 'eligible');
    assert.ok(data.evidence.length >= 1 && data.evidence.length <= 5);
    assert.equal(new Set(data.evidence).size, data.evidence.length);
    assert.deepEqual(data.evidence, ['D1', 'D3', 'D5']);
  });

  it('POST /api/context-war/explain returns decision, evidence, live, ignored, and conflicts', async () => {
    const { status, data } = await postJson<{
      decision: string;
      evidence: string[];
      live: unknown[];
      ignored: Array<{ id: string; reason: string }>;
      conflicts: unknown[];
    }>('/api/context-war/explain', {
      case_id: 'explain-demo',
      question: 'Is Asha eligible for Nexa?',
      documents: [
        { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
        { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 7.5.' },
        { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
        { id: 'D5', text: 'Asha has no active backlogs.' },
      ],
    });

    assert.equal(status, 200);
    assert.equal(data.decision, 'eligible');
    assert.deepEqual(data.evidence, ['D1', 'D3', 'D5']);
    assert.ok(Array.isArray(data.live) && data.live.length > 0);
    assert.ok(Array.isArray(data.ignored) && data.ignored.some((i) => i.id === 'D2'));
    assert.ok(Array.isArray(data.conflicts));
  });
});
