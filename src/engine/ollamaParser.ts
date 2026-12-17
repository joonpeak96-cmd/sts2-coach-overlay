import type { DeckAnalysis, DraftRecommendation } from './draftEngine';
import type { OllamaVisionResult, RunState } from '../types/run';
import { characterColorKey, type CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, normalizeSts2Id } from '../utils/formatText';

const VALID_SCREEN_TYPES = new Set([
  'card_reward',
  'combat',
  'shop',
  'campfire',
  'event',
  'ancient',
  'map',
  'unknown',
]);

function normalizeCardSearchKey(raw: string): string {
  return raw
    .replace(/\+\d*$/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const dp = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) dp[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

/**
 * Fuzzy-matches a card title read from a screenshot (e.g. "Flame Barier+" or "Impervous")
 * against all 595 Spire Codex cards, prioritizing the active character's color and colorless cards.
 */
export function matchCardNameToCodex(
  rawName: string,
  codex: CodexIndex,
  characterId: string,
): string | null {
  if (!rawName || typeof rawName !== 'string') return null;
  const trimmed = rawName.trim();
  if (!trimmed) return null;

  // 1. Direct normalized ID match
  const directId = normalizeSts2Id(trimmed.replace(/\+\d*$/, ''));
  if (directId && codex.cardsById.has(directId)) {
    return directId;
  }

  const targetKey = normalizeCardSearchKey(trimmed);
  if (targetKey.length < 3) return null;

  const ownColor = characterColorKey(characterId);

  // 2. O(1) exact normalized name lookup using pre-indexed Codex Map
  const exactMatches = codex.cardsBySearchKey.get(targetKey);
  if (exactMatches && exactMatches.length > 0) {
    const ownHit = exactMatches.find((c) => c.color === ownColor);
    if (ownHit) return ownHit.id;
    const colorlessHit = exactMatches.find((c) => c.color === 'colorless');
    if (colorlessHit) return colorlessHit.id;
    return exactMatches[0].id;
  }

  // 3. Fast pre-filtered Levenshtein fuzzy match over precomputed normalized entries
  let bestId: string | null = null;
  let bestScore = Infinity;
  const tLen = targetKey.length;
  const maxDist = tLen >= 8 ? 2 : 1;

  for (const entry of codex.cardSearchEntries) {
    if (Math.abs(entry.length - tLen) > maxDist) continue;
    // Quick character-presence prefilter: first or second character must overlap for small edit distance
    if (maxDist === 1 && entry.key[0] !== targetKey[0] && entry.key[1] !== targetKey[1]) continue;

    const dist = levenshtein(targetKey, entry.key);
    if (dist <= maxDist) {
      const colorBias = entry.color === ownColor ? 0 : entry.color === 'colorless' ? 0.35 : 0.7;
      const score = dist + colorBias;
      if (score < bestScore) {
        bestScore = score;
        bestId = entry.id;
        if (score === 1 && colorBias === 0) break;
      }
    }
  }

  return bestId;
}

/**
 * Safely parses Ollama's JSON vision output even if wrapped in code fences or prose.
 */
export function parseOllamaVisionResponse(rawContent: string): OllamaVisionResult {
  const fallback: OllamaVisionResult = {
    screenType: 'unknown',
    offeredCards: [],
    matchedCardIds: [],
    handCards: [],
    enemyIntentSummary: '',
    incomingDamage: 0,
    energyRemaining: null,
    playerBlock: null,
    tacticalCall: 'Could not read structured screen details — try rescanning.',
    reasoning: rawContent ? rawContent.slice(0, 140).trim() : 'Empty response from Ollama.',
  };

  if (!rawContent || typeof rawContent !== 'string') return fallback;

  let jsonText = rawContent.trim();
  const fenced = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    jsonText = fenced[1].trim();
  } else {
    const firstBrace = jsonText.indexOf('{');
    const lastBrace = jsonText.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      jsonText = jsonText.slice(firstBrace, lastBrace + 1);
    }
  }

  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const rawType = typeof parsed.screen_type === 'string' ? parsed.screen_type.toLowerCase() : 'unknown';
    const screenType = (VALID_SCREEN_TYPES.has(rawType) ? rawType : 'unknown') as OllamaVisionResult['screenType'];

    const toStringList = (val: unknown): string[] =>
      Array.isArray(val)
        ? val.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
        : [];

    const incomingRaw = Number(parsed.incoming_damage);
    const energyRaw = parsed.energy_remaining;
    const blockRaw = parsed.player_block;

    return {
      screenType,
      offeredCards: toStringList(parsed.offered_cards).slice(0, 6),
      matchedCardIds: [],
      handCards: toStringList(parsed.hand_cards).slice(0, 12),
      enemyIntentSummary:
        typeof parsed.enemy_intent_summary === 'string' ? parsed.enemy_intent_summary.trim() : '',
      incomingDamage: Number.isFinite(incomingRaw) && incomingRaw > 0 ? Math.floor(incomingRaw) : 0,
      energyRemaining: typeof energyRaw === 'number' && Number.isFinite(energyRaw) ? energyRaw : null,
      playerBlock: typeof blockRaw === 'number' && Number.isFinite(blockRaw) ? blockRaw : null,
      tacticalCall:
        typeof parsed.tactical_call === 'string' && parsed.tactical_call.trim()
          ? parsed.tactical_call.trim()
          : 'Screen scanned.',
      reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning.trim() : '',
    };
  } catch {
    return fallback;
  }
}

export function resolveVisionCards(
  vision: OllamaVisionResult,
  codex: CodexIndex,
  characterId: string,
): OllamaVisionResult {
  const matched: string[] = [];
  for (const name of vision.offeredCards) {
    const id = matchCardNameToCodex(name, codex, characterId);
    if (id && !matched.includes(id)) {
      matched.push(id);
    }
  }
  return {
    ...vision,
    matchedCardIds: matched.slice(0, 3),
  };
}

export function buildOllamaRunContext(
  run: RunState,
  codex: CodexIndex,
  analysis: DeckAnalysis,
  draft: DraftRecommendation,
) {
  return {
    character: formatDisplayName(run.characterId),
    act: `Act ${run.actNumber} (${formatDisplayName(run.actId)})`,
    floor: run.floor,
    ascension: run.ascension,
    hp: `${run.currentHp}/${run.maxHp}`,
    gold: run.gold,
    boss: run.bossEncounterId ? formatDisplayName(run.bossEncounterId) : 'Unknown',
    deckSize: run.deck.length,
    skipThreshold: draft.skipThreshold,
    weakestPillar: `${analysis.weakestPillar.label} (${analysis.weakestPillar.score}/100)`,
    pillarsSummary: analysis.pillars.map((p) => `${p.label} ${p.score}`).join(', '),
    topUpgrade: analysis.upgradePriorities[0]
      ? `${analysis.upgradePriorities[0].name} (${analysis.upgradePriorities[0].deltaSummary})`
      : 'None',
    deckNames: run.deck.map((c) => {
      const name = codex.getCard(c.id)?.name ?? formatDisplayName(c.id);
      return c.upgraded ? `${name}+` : name;
    }),
    relicNames: run.relics.map((r) => codex.getRelic(r)?.name ?? formatDisplayName(r)),
  };
}
