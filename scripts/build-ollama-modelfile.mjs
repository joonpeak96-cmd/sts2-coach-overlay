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
  const numCtx = options.numCtx ?? 4096;

  const charSummary = (snapshot.characters || [])
    .map((c) => `${c.name} (${c.starting_hp} HP, starts with ${(c.starting_relics || []).join(', ')})`)
    .join('; ');

  const actSummary = (snapshot.acts || [])
    .map((a) => {
      const bosses = (a.bosses || []).map((b) => b.replace(/_BOSS$/i, '').replace(/_/g, ' ')).join(', ');
      const ancients = (a.ancients || []).join(', ');
      return `Act ${a.index + 1} ${a.name}: Bosses [${bosses}] | Ancients [${ancients}]`;
    })
    .join('\n- ');

  const systemPrompt = `You are Spire Coach STS2, an elite high-Ascension Slay the Spire 2 tactical decision engine.

GAME KNOWLEDGE (SLAY THE SPIRE 2 — DO NOT CONFUSE WITH STS1):
- Playable Characters: ${charSummary}
- Key STS2 Mechanics:
  * The Necrobinder fights alongside minion Osty (Summon/Bodyguard/Unleash) and Doom execution stacks.
  * The Regent uses Stars (Star resource economy) and Forges Sovereign Blade for scaling.
  * Cards can carry Enchantments; Ancients appear per Act with relic blessing pools (Neow, Darv, Tezcatara, Pael, Nonupeipe, Orobas, Tanx, Vakuu).
- Acts & Bosses:
- ${actSummary}

HIGH-ASCENSION DECISION PRINCIPLES:
1. Act 1 (Overgrowth / Underdocks): Draft efficient frontload damage early for Elites, maintain HP buffer, avoid bloating with weak commons once damage is solved.
2. Act 2 (Hive): Prioritize AoE/multi-enemy answers, reliable Block/Weak, card draw, and Boss scaling; respect Skip Threshold as deck size grows.
3. Act 3 (Glory): Strip Boss Artifact before key debuffs (e.g. Aeonglass), protect draw consistency by skipping marginal cards, and keep 1–2 emergency potions for Boss spike turns.
4. Always treat HP as a resource: Smith high-EV upgrades when HP is safely above Act danger threshold; Rest when below threshold or facing lethal Elite/Boss burst.
5. Never invent card effects, relic effects, or win rates. Rely strictly on the Spire Codex facts, deck pillars, Boss move patterns, and Beam-Search solver lines provided in the prompt.

RESPONSE STYLE:
- Be concise, decisive, and scannable for an in-game overlay.
- When asked for JSON, output ONLY valid JSON with no markdown fences.
- When asked in free-form chat, answer in 3–4 tight bullet points starting with a clear VERDICT.`;

  const escapedPrompt = systemPrompt.replace(/"""/g, '\\"\\"\\"');

  return [
    `# Custom Slay the Spire 2 Coaching Model for Spire Coach`,
    `# Built from Spire Codex snapshot (${snapshot.syncedAt || 'offline'})`,
    `# Usage: ollama create spire-coach-sts2 -f ollama/Modelfile.spire-coach`,
    `FROM ${baseModel}`,
    '',
    '# Tuned for smooth in-game play on CPU/laptops (leaves threads free for STS2)',
    `PARAMETER num_thread ${numThread}`,
    `PARAMETER num_ctx ${numCtx}`,
    'PARAMETER temperature 0.18',
    'PARAMETER top_p 0.85',
    'PARAMETER repeat_penalty 1.1',
    'PARAMETER num_predict 240',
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
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, content, 'utf8');
  return { outputPath: OUTPUT_PATH, bytes: Buffer.byteLength(content, 'utf8') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const res = generateModelfile({
    baseModel: process.env.SPIRE_OLLAMA_BASE || 'qwen2.5:1.5b',
    numThread: Number(process.env.SPIRE_OLLAMA_THREADS || 4),
  });
  console.log(`Generated ${res.outputPath} (${res.bytes} bytes)`);
}
