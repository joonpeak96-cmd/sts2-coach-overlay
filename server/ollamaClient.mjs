// Unified Local AI Client for Spire Coach.
// Supports:
//  - Ollama                (http://127.0.0.1:11434)
//  - LM Studio             (http://127.0.0.1:1234/v1 — OpenAI-compatible)
//  - llama.cpp llama-server(http://127.0.0.1:8080/v1 — fastest native CPU/GPU GGUF)
//  - Any Custom OpenAI-Compatible Local Server
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateModelfile } from '../scripts/build-ollama-modelfile.mjs';
import { isNativeOcrSupported } from './ocrEngine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const CUSTOM_STS2_MODEL_NAME = 'spire-coach-sts2';
export const CUSTOM_STS2_FAST_MODEL_NAME = 'spire-coach-sts2:fast';
export const DEFAULT_OLLAMA_URL = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const STS2_DECISION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string' },
    confidence: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
    primary_call: { type: 'string' },
    reasons: {
      type: 'array',
      items: { type: 'string' },
    },
    watch_out: { type: 'string' },
  },
  required: ['verdict', 'confidence', 'primary_call', 'reasons', 'watch_out'],
};

const OLLAMA_KEEP_ALIVE = '30m';

// Proven CPU-safe environment flags for running Ollama smoothly alongside Slay the Spire 2:
//  - OLLAMA_NUM_PARALLEL=1      : cuts KV cache allocation 4x vs default (4 slots)
//  - OLLAMA_MAX_LOADED_MODELS=1 : prevents multiple models from thrashing laptop RAM
//  - OLLAMA_KEEP_ALIVE=30m      : keeps custom STS2 model warm in RAM across floors
// (Note: deliberately avoids Flash-Attention / q8_0 KV cache which can stall AVX2 CPU-only laptops.)
export const OLLAMA_OPTIMIZED_ENV = {
  OLLAMA_NUM_PARALLEL: '1',
  OLLAMA_MAX_LOADED_MODELS: '1',
  OLLAMA_KEEP_ALIVE: OLLAMA_KEEP_ALIVE,
};

// Fast in-memory LRU caches: avoids repeating identical status probes and identical floor decisions
const DECISION_CACHE = new Map();
const MAX_DECISION_CACHE = 40;
let statusCache = new Map();

function getCachedDecision(key) {
  const hit = DECISION_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > 5 * 60_000) {
    DECISION_CACHE.delete(key);
    return null;
  }
  return hit.value;
}

function setCachedDecision(key, value) {
  if (DECISION_CACHE.size >= MAX_DECISION_CACHE) {
    const oldestKey = DECISION_CACHE.keys().next().value;
    if (oldestKey) DECISION_CACHE.delete(oldestKey);
  }
  DECISION_CACHE.set(key, { ts: Date.now(), value });
}

export const PROVIDER_DEFAULTS = {
  ollama: 'http://127.0.0.1:11434',
  'llama-cpp': 'http://127.0.0.1:8080',
  'lm-studio': 'http://127.0.0.1:1234',
  'openai-compat': 'http://127.0.0.1:1234',
};

const VISION_MODEL_PATTERN =
  /(?:vl|vision|llava|minicpm-v|moondream|bakllava|gemma3|llama3\.2-vision|pixtral|qwen2\.5vl|qwen3-vl)/i;

export function pickDefaultModels(models = []) {
  const names = models
    .map((m) => (typeof m === 'string' ? m : m?.name || m?.id))
    .filter(Boolean);

  // Prefer turbo `spire-coach-sts2:fast` (0.5b, ~3-4x faster on CPU), then `spire-coach-sts2:latest`
  const customFastModel = names.find((n) => /^spire-coach-sts2:fast$/i.test(n)) || null;
  const customStdModel = names.find((n) => /^spire-coach-sts2(?::latest)?$/i.test(n)) || null;
  const customSts2Model = customFastModel || customStdModel;

  const visionModel =
    names.find((n) => /qwen.*vl/i.test(n)) ||
    names.find((n) => VISION_MODEL_PATTERN.test(n)) ||
    names[0] ||
    'qwen2.5vl:3b';

  const chatModel =
    customSts2Model ||
    names.find((n) => !VISION_MODEL_PATTERN.test(n) && /0\.5b|1\.5b|3b|7b|8b/i.test(n)) ||
    names.find((n) => !VISION_MODEL_PATTERN.test(n) && /qwen|llama|mistral|gemma|phi|smol/i.test(n)) ||
    names.find((n) => !VISION_MODEL_PATTERN.test(n)) ||
    visionModel;

  return {
    visionModel,
    chatModel,
    customModelReady: Boolean(customSts2Model),
    customModelName: customSts2Model || CUSTOM_STS2_FAST_MODEL_NAME,
    models: names,
  };
}

export function resolveOllamaBinary() {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const candidate = path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'ollama';
}

function normalizeBaseUrl(provider = 'ollama', baseUrl) {
  const raw = (baseUrl || PROVIDER_DEFAULTS[provider] || DEFAULT_OLLAMA_URL).trim();
  return raw.replace(/\/+$/, '').replace(/\/v1$/i, '');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function getProviderStatus(provider = 'ollama', baseUrl, { bypassCache = false } = {}) {
  const url = normalizeBaseUrl(provider, baseUrl);
  const cacheKey = `${provider}|${url}`;
  if (!bypassCache) {
    const cached = statusCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 3000) {
      return cached.value;
    }
  }

  const save = (val) => {
    statusCache.set(cacheKey, { ts: Date.now(), value: val });
    return val;
  };

  if (provider === 'ollama') {
    try {
      const res = await fetchWithTimeout(`${url}/api/tags`, {}, 2200);
      if (!res.ok) {
        return save({
          provider,
          available: false,
          baseUrl: url,
          models: [],
          visionModel: 'qwen2.5vl:3b',
          chatModel: 'spire-coach-sts2:fast',
          error: `Ollama HTTP ${res.status}`,
        });
      }
      const json = await res.json();
      const picked = pickDefaultModels(json.models || []);
      return save({
        provider,
        available: true,
        baseUrl: url,
        models: picked.models,
        visionModel: picked.visionModel,
        chatModel: picked.chatModel,
        customModelReady: picked.customModelReady,
        customModelName: picked.customModelName,
        error: null,
      });
    } catch (err) {
      return save({
        provider,
        available: false,
        baseUrl: url,
        models: [],
        visionModel: 'qwen2.5vl:3b',
        chatModel: 'spire-coach-sts2:fast',
        error: err?.name === 'AbortError' ? 'Ollama connection timed out' : 'Ollama server not running',
      });
    }
  }

  // OpenAI-compatible local runtime (llama.cpp llama-server, LM Studio, Jan, vLLM)
  try {
    const res = await fetchWithTimeout(`${url}/v1/models`, {}, 2200);
    if (!res.ok) {
      return save({
        provider,
        available: false,
        baseUrl: url,
        models: [],
        visionModel: 'local-model',
        chatModel: 'local-model',
        error: `${provider} HTTP ${res.status}`,
      });
    }
    const json = await res.json();
    const list = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
    const picked = pickDefaultModels(list);
    return save({
      provider,
      available: true,
      baseUrl: url,
      models: picked.models.length > 0 ? picked.models : ['local-model'],
      visionModel: picked.models.length > 0 ? picked.visionModel : 'local-model',
      chatModel: picked.models.length > 0 ? picked.chatModel : 'local-model',
      error: null,
    });
  } catch (err) {
    return save({
      provider,
      available: false,
      baseUrl: url,
      models: [],
      visionModel: 'local-model',
      chatModel: 'local-model',
      error: err?.name === 'AbortError' ? `${provider} timed out` : `${provider} not running on ${url}`,
    });
  }
}

export async function getOllamaStatus(baseUrl = DEFAULT_OLLAMA_URL) {
  return getProviderStatus('ollama', baseUrl);
}

/**
 * Probes all local AI runtimes in parallel so the UI can report what's active on this PC.
 */
export async function detectAllLocalRuntimes(customUrls = {}) {
  const [ollama, llamaCpp, lmStudio] = await Promise.all([
    getProviderStatus('ollama', customUrls.ollama),
    getProviderStatus('llama-cpp', customUrls['llama-cpp']),
    getProviderStatus('lm-studio', customUrls['lm-studio']),
  ]);

  return {
    nativeOcrAvailable: isNativeOcrSupported(),
    recommendedScreenMode: isNativeOcrSupported() ? 'fast-ocr' : 'ollama',
    runtimes: {
      ollama,
      'llama-cpp': llamaCpp,
      'lm-studio': lmStudio,
    },
  };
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
      env: {
        ...process.env,
        ...OLLAMA_OPTIMIZED_ENV,
      },
    });
    child.unref();
  } catch (err) {
    return {
      ...current,
      error: `Failed to start Ollama (${bin}): ${err?.message || 'not found'}`,
    };
  }

  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    const status = await getOllamaStatus(baseUrl);
    if (status.available) return status;
  }

  return getOllamaStatus(baseUrl);
}

/**
 * Generates ollama/Modelfile.spire-coach from live Spire Codex data and builds
 * the dedicated `spire-coach-sts2` model inside local Ollama.
 */
export async function createCustomSts2Model({
  baseModel = 'qwen2.5:0.5b',
  numThread = 4,
  baseUrl = DEFAULT_OLLAMA_URL,
} = {}) {
  const statusBefore = await startOllamaServer(baseUrl);
  if (!statusBefore.available) {
    throw new Error(statusBefore.error || 'Ollama server could not be started');
  }

  const chosenBase =
    statusBefore.models.includes(baseModel)
      ? baseModel
      : statusBefore.models.find((m) => !VISION_MODEL_PATTERN.test(m) && !/^spire-coach-sts2/i.test(m)) ||
        baseModel;

  const isFast = /:0\.5b/i.test(chosenBase);
  const targetModelTag = isFast ? CUSTOM_STS2_FAST_MODEL_NAME : CUSTOM_STS2_MODEL_NAME;
  const { outputPath } = generateModelfile({
    baseModel: chosenBase,
    numThread,
    numCtx: isFast ? 2048 : 3072,
    numPredict: isFast ? 140 : 180,
  });
  const bin = resolveOllamaBinary();

  await new Promise((resolve, reject) => {
    execFile(
      bin,
      ['create', targetModelTag, '-f', outputPath],
      { timeout: 60000, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message || 'ollama create failed'));
          return;
        }
        resolve(true);
      },
    );
  });

  DECISION_CACHE.clear();
  return getProviderStatus('ollama', baseUrl, { bypassCache: true });
}

/**
 * Quietly pre-loads the active custom STS2 model into Ollama RAM (keep_alive: 30m)
 * so the very first in-game AI Call avoids a 6-10 second cold load from SSD.
 */
export async function warmupOllamaModel(baseUrl = DEFAULT_OLLAMA_URL) {
  try {
    const status = await getProviderStatus('ollama', baseUrl);
    if (!status.available || !status.chatModel) return false;
    await fetchWithTimeout(
      `${status.baseUrl}/api/generate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: status.chatModel,
          prompt: '',
          keep_alive: OLLAMA_KEEP_ALIVE,
        }),
      },
      15000,
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Calls the custom `spire-coach-sts2` model (or any selected local runtime) with a
 * Spire Codex RAG prompt to produce a grounded structured JSON tactical decision.
 * Uses an in-memory LRU cache (0ms repeat hit) and keep_alive=30m to eliminate cold reloads.
 */
export async function askSts2Decision({
  ragPrompt,
  provider = 'ollama',
  model,
  baseUrl,
}) {
  if (!ragPrompt || !ragPrompt.trim()) {
    throw new Error('RAG decision prompt is required');
  }

  const status = await getProviderStatus(provider, baseUrl);
  if (!status.available) {
    throw new Error(status.error || `${provider} is not running on ${status.baseUrl}`);
  }

  const targetModel = model || status.chatModel;
  const cacheKey = `${provider}|${targetModel}|${ragPrompt}`;
  const cached = getCachedDecision(cacheKey);
  if (cached) {
    return {
      ...cached,
      latencyMs: 1,
      cached: true,
    };
  }

  const startedAt = Date.now();
  const isFast = /:fast|:0\.5b/i.test(targetModel);

  if (provider === 'ollama') {
    const res = await fetchWithTimeout(
      `${status.baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: targetModel,
          stream: false,
          format: STS2_DECISION_JSON_SCHEMA,
          keep_alive: OLLAMA_KEEP_ALIVE,
          options: {
            temperature: 0.1,
            num_predict: isFast ? 95 : 135,
            num_ctx: isFast ? 1024 : 2048,
            num_batch: 256,
            num_thread: 4,
          },
          messages: [{ role: 'user', content: ragPrompt }],
        }),
      },
      45000,
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Ollama returned ${res.status}: ${txt.slice(0, 180)}`);
    }
    const data = await res.json();
    const out = {
      provider,
      model: targetModel,
      latencyMs: Date.now() - startedAt,
      rawContent: (data?.message?.content || '').trim(),
      cached: false,
    };
    setCachedDecision(cacheKey, out);
    return out;
  }

  // OpenAI-compatible runtime (llama.cpp server, LM Studio, Jan, vLLM)
  const res = await fetchWithTimeout(
    `${status.baseUrl}/v1/chat/completions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: targetModel,
        temperature: 0.15,
        max_tokens: 180,
        messages: [
          {
            role: 'system',
            content:
              'You are Spire Coach STS2, a concise high-Ascension Slay the Spire 2 decision engine. Reply ONLY with valid JSON grounded strictly in the Spire Codex facts provided.',
          },
          { role: 'user', content: ragPrompt },
        ],
      }),
    },
    45000,
  );

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`${provider} returned ${res.status}: ${txt.slice(0, 180)}`);
  }
  const data = await res.json();
  const out = {
    provider,
    model: targetModel,
    latencyMs: Date.now() - startedAt,
    rawContent: (data?.choices?.[0]?.message?.content || '').trim(),
    cached: false,
  };
  setCachedDecision(cacheKey, out);
  return out;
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
    'Rules: Be strictly faithful to what is visible in the screenshot. Never wrap JSON in markdown.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildCoachSystemPrompt(runContext = {}) {
  return [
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
}

export async function analyzeScreenWithOllama({
  imageBase64,
  provider = 'ollama',
  model,
  runContext = {},
  baseUrl,
}) {
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new Error('Missing screenshot image data');
  }
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const status = await getProviderStatus(provider, baseUrl);
  if (!status.available) {
    throw new Error(status.error || `${provider} is not running on ${status.baseUrl}`);
  }

  const targetModel = model || status.visionModel;
  const startedAt = Date.now();
  const prompt = buildVisionPrompt(runContext);

  if (provider === 'ollama') {
    const res = await fetchWithTimeout(
      `${status.baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: targetModel,
          stream: false,
          format: 'json',
          options: { temperature: 0.15, num_predict: 360 },
          messages: [{ role: 'user', content: prompt, images: [cleanBase64] }],
        }),
      },
      60000,
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Ollama returned ${res.status}: ${txt.slice(0, 180)}`);
    }
    const data = await res.json();
    return {
      provider,
      model: targetModel,
      latencyMs: Date.now() - startedAt,
      rawContent: data?.message?.content || '',
    };
  }

  // OpenAI-compatible Vision API (llama.cpp llama-server --mmproj, LM Studio, Jan, vLLM)
  const res = await fetchWithTimeout(
    `${status.baseUrl}/v1/chat/completions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: targetModel,
        temperature: 0.15,
        max_tokens: 360,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: { url: `data:image/jpeg;base64,${cleanBase64}` },
              },
            ],
          },
        ],
      }),
    },
    60000,
  );

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`${provider} returned ${res.status}: ${txt.slice(0, 180)}`);
  }
  const data = await res.json();
  return {
    provider,
    model: targetModel,
    latencyMs: Date.now() - startedAt,
    rawContent: data?.choices?.[0]?.message?.content || '',
  };
}

export async function askOllamaCoach({
  question,
  provider = 'ollama',
  model,
  runContext = {},
  imageBase64 = null,
  baseUrl,
}) {
  if (!question || !question.trim()) {
    throw new Error('Question is required');
  }
  const status = await getProviderStatus(provider, baseUrl);
  if (!status.available) {
    throw new Error(status.error || `${provider} is not running on ${status.baseUrl}`);
  }

  const targetModel = model || (imageBase64 ? status.visionModel : status.chatModel);
  const startedAt = Date.now();
  const systemPrompt = buildCoachSystemPrompt(runContext);

  if (provider === 'ollama') {
    const userMsg = { role: 'user', content: question.trim() };
    if (imageBase64) {
      userMsg.images = [imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')];
    }

    const res = await fetchWithTimeout(
      `${status.baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: targetModel,
          stream: false,
          keep_alive: OLLAMA_KEEP_ALIVE,
          options: { temperature: 0.2, num_predict: 170, num_thread: 4 },
          messages: [{ role: 'system', content: systemPrompt }, userMsg],
        }),
      },
      45000,
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Ollama returned ${res.status}: ${txt.slice(0, 180)}`);
    }
    const data = await res.json();
    return {
      provider,
      model: targetModel,
      latencyMs: Date.now() - startedAt,
      answer: (data?.message?.content || '').trim(),
    };
  }

  // OpenAI-compatible Chat Completions (llama.cpp llama-server, LM Studio, Jan, vLLM)
  const userContent = imageBase64
    ? [
        { type: 'text', text: question.trim() },
        {
          type: 'image_url',
          image_url: {
            url: `data:image/jpeg;base64,${imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')}`,
          },
        },
      ]
    : question.trim();

  const res = await fetchWithTimeout(
    `${status.baseUrl}/v1/chat/completions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: targetModel,
        temperature: 0.25,
        max_tokens: 260,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      }),
    },
    45000,
  );

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`${provider} returned ${res.status}: ${txt.slice(0, 180)}`);
  }
  const data = await res.json();
  return {
    provider,
    model: targetModel,
    latencyMs: Date.now() - startedAt,
    answer: (data?.choices?.[0]?.message?.content || '').trim(),
  };
}
