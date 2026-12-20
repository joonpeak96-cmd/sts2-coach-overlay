#!/usr/bin/env node
/**
 * Local Read-Only HTTP + SSE Bridge for Spire Coach (default port: 43821).
 * Enables second-monitor web companion usage (?bridge=1) with zero game modification.
 */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNativeOcrSupported, runNativeOcrOnBase64 } from './ocrEngine.mjs';
import {
  analyzeScreenWithOllama,
  askOllamaCoach,
  askSts2Decision,
  createCustomSts2Model,
  detectAllLocalRuntimes,
  getProviderStatus,
  startOllamaServer,
} from './ollamaClient.mjs';
import { SaveWatcher } from './saveWatcher.mjs';

const __filename = fileURLToPath(import.meta.url);
const DEFAULT_PORT = Number(process.env.SPIRE_COACH_PORT || 43821);
const DEFAULT_HOST = process.env.SPIRE_COACH_HOST || '127.0.0.1';

function readJsonBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export function startBridgeServer(options = {}) {
  const port = options.port ?? DEFAULT_PORT;
  const host = options.host ?? DEFAULT_HOST;
  const watcher = options.watcher || new SaveWatcher(options.watcherOptions || {});
  const ownWatcher = !options.watcher;
  const sseClients = new Set();

  if (ownWatcher) {
    watcher.start();
  }

  const broadcast = (state) => {
    const payload = `event: state\ndata: ${JSON.stringify(state)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  watcher.on('update', broadcast);

  const server = http.createServer((req, res) => {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${host}:${port}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      const state = watcher.getState();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'spire-coach-bridge',
          port,
          watchedDirs: state.watchedDirs.length,
          hasActiveSave: Boolean(state.currentRunRaw),
          hasLiveTelemetry: Boolean(state.liveTelemetryRaw),
          historyCount: state.historyRuns.length,
        }),
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(watcher.getState()));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/rescan') {
      watcher.rescan();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(watcher.getState()));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/ollama/status') {
      const provider = url.searchParams.get('provider') || 'ollama';
      const baseUrl = url.searchParams.get('baseUrl') || undefined;
      getProviderStatus(provider, baseUrl)
        .then((status) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(status));
        })
        .catch((err) => {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ available: false, error: err?.message || 'Status check failed' }));
        });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/ai/runtimes') {
      detectAllLocalRuntimes()
        .then((info) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(info));
        })
        .catch((err) => {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ nativeOcrAvailable: isNativeOcrSupported(), error: err?.message }));
        });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ocr/scan-image') {
      readJsonBody(req)
        .then((body) => runNativeOcrOnBase64(body.imageBase64))
        .then((result) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result));
        })
        .catch((err) => {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err?.message || 'Native OCR failed' }));
        });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ollama/start') {
      readJsonBody(req)
        .then((body) => startOllamaServer(body.baseUrl))
        .then((status) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(status));
        })
        .catch((err) => {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ available: false, error: err?.message || 'Start failed' }));
        });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ollama/analyze-image') {
      readJsonBody(req)
        .then((body) => analyzeScreenWithOllama(body))
        .then((result) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result));
        })
        .catch((err) => {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err?.message || 'Ollama vision analysis failed' }));
        });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ollama/ask') {
      readJsonBody(req)
        .then((body) => askOllamaCoach(body))
        .then((result) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result));
        })
        .catch((err) => {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err?.message || 'Ollama coach request failed' }));
        });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ollama/create-sts2-model') {
      readJsonBody(req)
        .then((body) => createCustomSts2Model(body))
        .then((status) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(status));
        })
        .catch((err) => {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err?.message || 'Failed to build spire-coach-sts2 model' }));
        });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ollama/decision') {
      readJsonBody(req)
        .then((body) => askSts2Decision(body))
        .then((result) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result));
        })
        .catch((err) => {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err?.message || 'STS2 decision request failed' }));
        });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`event: state\ndata: ${JSON.stringify(watcher.getState())}\n\n`);
      sseClients.add(res);

      const keepAlive = setInterval(() => {
        try {
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(keepAlive);
          sseClients.delete(res);
        }
      }, 20000);

      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  server.listen(port, host, () => {
    console.log(`[Spire Coach Bridge] Listening on http://${host}:${port} (read-only)`);
  });

  const close = () =>
    new Promise((resolve) => {
      watcher.off('update', broadcast);
      for (const client of sseClients) {
        try {
          client.end();
        } catch {
          // ignore
        }
      }
      sseClients.clear();
      if (ownWatcher) watcher.stop();
      server.close(() => resolve());
    });

  return { server, watcher, close };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { close } = startBridgeServer();
  const shutdown = () => {
    close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
