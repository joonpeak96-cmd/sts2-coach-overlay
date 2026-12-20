#!/usr/bin/env node
/**
 * Generates ollama/Modelfile.spire-coach from src/data/codex-snapshot.json
 * so users can build a dedicated, fast, low-CPU Slay the Spire 2 coaching model:
 *   ollama create spire-coach-sts2 -f ollama/Modelfile.spire-coach
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'src', 'data', 'codex-snapshot.json');
const OUTPUT_PATH = path.join(ROOT, 'ollama', 'Modelfile.spire-coach');

export function buildModelfileContent(snapshot, options = {}) {
  const baseModel = options.baseModel || 'qwen2.5:1.5b';
  const numThread = options.numThread ?? 4;
  const numCtx = options.numCtx ?? (/:0\.5b/i.test(baseModel) ? 2048 : 3072);
  const numPredict = options.numPredict ?? (/:0\.5b/i.test(baseModel) ? 140 : 180);

  const charSummary = (snapshot.characters || [])
    .map((c) => `${c.name}(${c.starting_hp}HP)`)
    .join(', ');

  const actSummary = (snapshot.acts || [])
    .map((a) => {
      const bosses = (a.bosses || []).map((b) => b.replace(/_BOSS$/i, '').replace(/_/g, ' ')).join('/');
      return `A${a.index + 1} ${a.name}[${bosses}]`;
    })
    .join(' | ');

  // Lean, ultra-high-signal system prompt (~170 tokens -> fast CPU prompt eval)
  const systemPrompt = `You are Spire Coach STS2, a high-Ascension Slay the Spire 2 tactical engine.
STS2 facts: Characters=${charSummary}. Necrobinder uses minion Osty+Doom; Regent uses Stars+Forge. Acts: ${actSummary}.
Rules: Act 1 needs frontload; Act 2 needs AoE/Block/Scaling; Act 3 needs Boss Artifact strip & draw consistency. Smith when HP is safe; Rest when below threshold. Never invent stats—use ONLY the provided Spire Codex facts and Beam-Search lines.
Style: Ultra-concise overlay calls. When asked for JSON, output ONLY valid JSON with no markdown.`;

  const escapedPrompt = systemPrompt.replace(/"""/g, '\\"\\"\\"');

  return [
    `# Custom Slay the Spire 2 Coaching Model for Spire Coach`,
    `# Built from Spire Codex snapshot (${snapshot.syncedAt || 'offline'})`,
    `# Usage: ollama create spire-coach-sts2:fast -f ollama/Modelfile.spire-coach-fast`,
    `FROM ${baseModel}`,
    '',
    '# Tuned for fast low-latency CPU play (leaves threads free for STS2)',
    `PARAMETER num_thread ${numThread}`,
    `PARAMETER num_ctx ${numCtx}`,
    'PARAMETER temperature 0.15',
    'PARAMETER top_p 0.85',
    'PARAMETER repeat_penalty 1.08',
    `PARAMETER num_predict ${numPredict}`,
    '',
    `SYSTEM """`,
    escapedPrompt,
    `"""`,
    '',
  ].join('\n');
}

export function generateModelfile(options = {}) {
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const content = buildModelfileContent(snapshot, options);
  const outPath = options.outputPath || OUTPUT_PATH;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, content, 'utf8');
  return { outputPath: outPath, bytes: Buffer.byteLength(content, 'utf8') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const threads = Number(process.env.SPIRE_OLLAMA_THREADS || 4);
  const stdRes = generateModelfile({
    baseModel: process.env.SPIRE_OLLAMA_BASE || 'qwen2.5:1.5b',
    numThread: threads,
    outputPath: OUTPUT_PATH,
  });
  const fastRes = generateModelfile({
    baseModel: 'qwen2.5:0.5b',
    numThread: threads,
    numCtx: 2048,
    numPredict: 140,
    outputPath: path.join(ROOT, 'ollama', 'Modelfile.spire-coach-fast'),
  });
  console.log(`Generated ${stdRes.outputPath} (${stdRes.bytes} bytes)`);
  console.log(`Generated ${fastRes.outputPath} (${fastRes.bytes} bytes)`);
}
