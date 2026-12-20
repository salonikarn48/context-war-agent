import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluateContextWarAsync,
  explainContextWarAsync,
} from './src/pipeline/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function extractFallbackEvidence(body: unknown): string[] {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return [];
  const obj = body as Record<string, unknown>;
  const rawDocs = obj.documents ?? obj.docs ?? obj.records ?? obj.context ?? obj.items;
  if (!Array.isArray(rawDocs) || rawDocs.length === 0) return [];
  for (let i = 0; i < rawDocs.length; i++) {
    const item = rawDocs[i];
    if (typeof item === 'string' && item.trim().length > 0) {
      return [`D${i + 1}`];
    }
    if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const rawId = rec.id ?? rec.doc_id ?? rec.docId ?? rec.document_id;
      const text = rec.text ?? rec.content ?? rec.body ?? rec.message ?? rec.statement;
      if (typeof rawId === 'string' && rawId.trim().length > 0) {
        return [rawId.trim()];
      }
      if (typeof text === 'string' && text.trim().length > 0) {
        return [`D${i + 1}`];
      }
    }
  }
  return [];
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // CORS allowing all origins + OPTIONS preflight handling.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Always respond with Content-Type: application/json for API and health routes.
  app.use(['/api', '/health'], (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Malformed JSON body handler — return valid JSON fallback for Context War routes, 400 elsewhere.
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.path.startsWith('/api/context-war/explain')) {
        res.status(200).json({
          decision: 'insufficient_info',
          evidence: [],
          live: [],
          ignored: [],
          conflicts: [],
        });
        return;
      }
      if (req.path.startsWith('/api/context-war')) {
        res.status(200).json({
          decision: 'insufficient_info',
          evidence: [],
        });
        return;
      }
      res.status(400).json({ error: 'Malformed JSON body.' });
      return;
    }
    next(err);
  });

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  app.post('/api/context-war', async (req: Request, res: Response) => {
    try {
      const output = await evaluateContextWarAsync(req.body);
      res.status(200).json(output);
    } catch {
      res.status(200).json({
        decision: 'insufficient_info',
        evidence: extractFallbackEvidence(req.body),
      });
    }
  });

  app.post('/api/context-war/explain', async (req: Request, res: Response) => {
    try {
      const output = await explainContextWarAsync(req.body, {
        timeoutMs: 10000,
        totalDeadlineMs: 12000,
      });
      res.status(200).json(output);
    } catch (err) {
      res.status(200).json({
        decision: 'insufficient_info',
        evidence: extractFallbackEvidence(req.body),
        live: [],
        ignored: [],
        conflicts: [],
        extraction_source: 'regex',
        llm_latency_ms: 0,
        llm_error: err instanceof Error ? err.message : 'explain_error',
        llm_dropped: 0,
      });
    }
  });

  // Catch-all JSON 404 for unknown /api routes.
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Final safety error handler (never leak stack traces or HTML).
  app.use((_err: unknown, req: Request, res: Response, _next: NextFunction) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).json({
      decision: 'insufficient_info',
      evidence: extractFallbackEvidence(req.body),
    });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Context War API listening on http://0.0.0.0:${PORT}`);
  });
}

// Only start the HTTP server when executed directly (not when imported by tests).
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
