// Local Ollama client for Spire Coach (Vision screen analysis + fast tactical coaching).
// Strictly local (default http://127.0.0.1:11434), zero cloud calls, graceful offline handling.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_OLLAMA_URL = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

const VISION_MODEL_PATTERN = /(?:vl|vision|llava|minicpm-v|moondream|bakllava|gemma3|llama3\.2-vision|pixtral|qwen2\.5vl|qwen3-vl)/i;

export function pickDefaultModels(models = []) {
  const names = models
    .map((m) => (typeof m === 'string' ? m : m?.name))
    .filter(Boolean);

  const visionModel =
    names.find((n) => /qwen.*vl/i.test(n)) ||
    names.find((n) => VISION_MODEL_PATTERN.test(n)) ||
    names[0] ||
    'qwen2.5vl:3b';

  const chatModel =
    names.find((n) => !VISION_MODEL_PATTERN.test(n) && /qwen|llama|mistral|gemma|phi/i.test(n)) ||
    names.find((n) => !VISION_MODEL_PATTERN.test(n)) ||
    visionModel;

  return { visionModel, chatModel, models: names };
}

export function resolveOllamaBinary() {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const candidate = path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'ollama';
}

export async function getOllamaStatus(baseUrl = DEFAULT_OLLAMA_URL) {
  const url = baseUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${url}/api/tags`, { signal: controller.signal });
    if (!res.ok) {
      return {
        available: false,
        baseUrl: url,
        models: [],
        visionModel: 'qwen2.5vl:3b',
        chatModel: 'qwen2.5:1.5b',
        error: `Ollama HTTP ${res.status}`,
      };
    }
    const json = await res.json();
    const picked = pickDefaultModels(json.models || []);
    return {
      available: true,
      baseUrl: url,
      models: picked.models,
      visionModel: picked.visionModel,
      chatModel: picked.chatModel,
      error: null,
    };
  } catch (err) {
    return {
      available: false,
      baseUrl: url,
      models: [],
      visionModel: 'qwen2.5vl:3b',
      chatModel: 'qwen2.5:1.5b',
      error: err?.name === 'AbortError' ? 'Ollama connection timed out' : 'Ollama server not running',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function startOllamaServer(baseUrl = DEFAULT_OLLAMA_URL) {
  const current = await getOllamaStatus(baseUrl);
  if (current.available) return current;

  const bin = resolveOllamaBinary();
  try {
    const child = spawn(bin, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch (err) {
    return {
      ...current,
      error: `Failed to start Ollama (${bin}): ${err?.message || 'not found'}`,
    };
  }

  // Wait up to 6 seconds for Ollama API to come online
  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    const status = await getOllamaStatus(baseUrl);
    if (status.available) return status;
  }

  return getOllamaStatus(baseUrl);
}

function buildVisionPrompt(runContext = {}) {
  const charName = runContext.character || 'Unknown';
  const act = runContext.act || 'Act 1';
  const floor = runContext.floor ?? 1;
  const hp = runContext.hp || '?/?';
  const deckSize = runContext.deckSize ?? 0;
  const skipThreshold = runContext.skipThreshold ?? 50;
  const weakestPillar = runContext.weakestPillar || 'Scaling';
  const boss = runContext.boss || 'Unknown Boss';
  const deckPreview = Array.isArray(runContext.deckNames)
    ? runContext.deckNames.slice(0, 24).join(', ')
    : '';

  return [
    'You are Spire Coach, an expert Slay the Spire 2 visual screen reader.',
    'Inspect this screenshot of Slay the Spire 2 and return ONLY valid JSON with these exact keys:',
    '{',
    '  "screen_type": "card_reward" | "combat" | "shop" | "campfire" | "event" | "ancient" | "map" | "unknown",',
    '  "offered_cards": ["Exact visible card reward or shop card names, empty array if none"],',
    '  "hand_cards": ["Visible card names in player hand during combat, empty array if none"],',
    '  "enemy_intent_summary": "Short summary of visible enemy intents (e.g. \'Attack 12x2, Buff\') or empty string",',
    '  "incoming_damage": 0,',
    '  "energy_remaining": null,',
    '  "player_block": null,',
    '  "tactical_call": "One crisp coaching action (max 18 words)",',
    '  "reasoning": "One brief sentence explaining why (max 24 words)"',
    '}',
    '',
    `Run Context: ${charName} | ${act} Floor ${floor} | HP ${hp} | Boss: ${boss} | Deck (${deckSize} cards, Skip>=${skipThreshold}, Weakest: ${weakestPillar}).`,
    deckPreview ? `Current Deck: ${deckPreview}` : '',
    'Rules: Be strictly faithful to what is visible in the screenshot. If unsure of a card name, read the card title text carefully. Never wrap JSON in markdown.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function analyzeScreenWithOllama({
  imageBase64,
  model,
  runContext = {},
  baseUrl = DEFAULT_OLLAMA_URL,
}) {
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new Error('Missing screenshot image data');
  }
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const status = await getOllamaStatus(baseUrl);
  if (!status.available) {
    throw new Error(status.error || 'Ollama is not running on 127.0.0.1:11434');
  }

  const targetModel = model || status.visionModel;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(`${status.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: targetModel,
        stream: false,
        format: 'json',
        options: {
          temperature: 0.15,
          num_predict: 360,
        },
        messages: [
          {
            role: 'user',
            content: buildVisionPrompt(runContext),
            images: [cleanBase64],
          },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Ollama returned ${res.status}: ${txt.slice(0, 180)}`);
    }

    const data = await res.json();
    const rawContent = data?.message?.content || '';
    return {
      model: targetModel,
      latencyMs: Date.now() - startedAt,
      rawContent,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function askOllamaCoach({
  question,
  model,
  runContext = {},
  imageBase64 = null,
  baseUrl = DEFAULT_OLLAMA_URL,
}) {
  if (!question || !question.trim()) {
    throw new Error('Question is required');
  }
  const status = await getOllamaStatus(baseUrl);
  if (!status.available) {
    throw new Error(status.error || 'Ollama is not running on 127.0.0.1:11434');
  }

  const targetModel = model || (imageBase64 ? status.visionModel : status.chatModel);
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);

  const systemPrompt = [
    'You are Spire Coach, a concise high-Ascension Slay the Spire 2 tactical coach.',
    'Answer in 2-4 crisp bullet points or short sentences. Never ramble. Prioritize HP preservation, draw consistency, and beating the current Act Boss.',
    `Live Run: ${runContext.character || 'Unknown'} | ${runContext.act || 'Act 1'} Floor ${runContext.floor ?? 1} | Asc ${runContext.ascension ?? 0} | HP ${runContext.hp || '?/?'} | Gold ${runContext.gold ?? 0}g | Boss: ${runContext.boss || 'Unknown'}.`,
    runContext.pillarsSummary ? `Deck Pillars: ${runContext.pillarsSummary}` : '',
    runContext.topUpgrade ? `Top Smith Upgrade: ${runContext.topUpgrade}` : '',
    Array.isArray(runContext.deckNames) && runContext.deckNames.length > 0
      ? `Deck (${runContext.deckNames.length}): ${runContext.deckNames.join(', ')}`
      : '',
    Array.isArray(runContext.relicNames) && runContext.relicNames.length > 0
      ? `Relics: ${runContext.relicNames.join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const userMsg = {
    role: 'user',
    content: question.trim(),
  };
  if (imageBase64) {
    userMsg.images = [imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')];
  }

  try {
    const res = await fetch(`${status.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: targetModel,
        stream: false,
        options: {
          temperature: 0.25,
          num_predict: 260,
        },
        messages: [
          { role: 'system', content: systemPrompt },
          userMsg,
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Ollama returned ${res.status}: ${txt.slice(0, 180)}`);
    }

    const data = await res.json();
    return {
      model: targetModel,
      latencyMs: Date.now() - startedAt,
      answer: (data?.message?.content || '').trim(),
    };
  } finally {
    clearTimeout(timer);
  }
}
