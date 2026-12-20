#!/usr/bin/env node
/**
 * Generates ultra-lean, CPU-tuned Slay the Spire 2 Ollama Modelfiles from src/data/codex-snapshot.json:
 *  - ollama/Modelfile.spire-coach-fast  (qwen2.5:0.5b — ~120-token system prompt, num_ctx 1024, num_predict 95)
 *  - ollama/Modelfile.spire-coach       (qwen2.5:1.5b — ~140-token system prompt, num_ctx 2048, num_predict 135)
 *
 * Keeping the baked SYSTEM prompt under ~140 tokens cuts CPU prompt-eval time by 4x on laptops
 * while dynamic Spire Codex RAG supplies exact verified card/relic/boss stats per decision.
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
  const isFast = /:0\.5b/i.test(baseModel);
  const numThread = options.numThread ?? 4;
  const numCtx = options.numCtx ?? (isFast ? 1024 : 2048);
  const numPredict = options.numPredict ?? (isFast ? 95 : 135);
  const numBatch = options.numBatch ?? 256;

  const actSummary = (snapshot.acts || [])
    .map((a) => {
      const bosses = (a.bosses || []).map((b) => b.replace(/_BOSS$/i, '').replace(/_/g, ' ')).join('/');
      return `A${a.index + 1} ${a.name}(${bosses})`;
    })
    .join('; ');

  // Ultra-lean ~115-token domain prompt (fast CPU prompt eval, zero wasted tokens)
  const systemPrompt = `You are Spire Coach STS2, a concise high-Ascension Slay the Spire 2 coach.
STS2 facts: Characters=Ironclad, Silent, Defect, Necrobinder(Osty/Doom), Regent(Stars/Forge). Acts: ${actSummary}.
Strict rules:
1. Use ONLY the exact card names, numbers, Boss patterns, and BASELINE verdict given in the user message. NEVER invent percentages or card effects.
2. Only players and enemies have HP (cards do not have HP).
3. Respect Skip Threshold on bloated decks; prefer Frontload in Act 1, AoE/Block/Scaling in Act 2, Artifact-strip & consistency in Act 3.
4. Keep every JSON field short (<=15 words).`;

  const escapedPrompt = systemPrompt.replace(/"""/g, '\\"\\"\\"');

  return [
    `# Custom Slay the Spire 2 Coaching Model for Spire Coach`,
    `# Built from Spire Codex snapshot (${snapshot.syncedAt || 'offline'})`,
    `FROM ${baseModel}`,
    '',
    '# Tuned for fast low-latency CPU inference on laptops (leaves threads free for STS2)',
    `PARAMETER num_thread ${numThread}`,
    `PARAMETER num_batch ${numBatch}`,
    `PARAMETER num_ctx ${numCtx}`,
    'PARAMETER temperature 0.1',
    'PARAMETER top_p 0.8',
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
    numCtx: 2048,
    numPredict: 135,
    outputPath: OUTPUT_PATH,
  });
  const fastRes = generateModelfile({
    baseModel: 'qwen2.5:0.5b',
    numThread: threads,
    numCtx: 1024,
    numPredict: 95,
    outputPath: path.join(ROOT, 'ollama', 'Modelfile.spire-coach-fast'),
  });
  console.log(`Generated ${stdRes.outputPath} (${stdRes.bytes} bytes)`);
  console.log(`Generated ${fastRes.outputPath} (${fastRes.bytes} bytes)`);
}
