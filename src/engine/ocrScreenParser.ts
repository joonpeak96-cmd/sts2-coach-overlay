import { analyzeDeck, evaluateDraftRewards } from './draftEngine';
import { matchCardNameToCodex } from './ollamaParser';
import type { OllamaVisionResult, RunState } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName } from '../utils/formatText';

export interface OcrLineInput {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NativeOcrPayload {
  engine: string;
  latencyMs: number;
  text: string;
  width: number;
  height: number;
  lines: OcrLineInput[];
  sourceName?: string;
}

/**
 * Extracts visible card names, screen type, energy, and enemy intent numbers
 * from Windows Native WinRT OCR output in < 10ms (zero LLM required!),
 * then runs Spire Coach's deterministic Codex Draft Evaluator immediately.
 */
export function parseNativeOcrScreen(
  ocr: NativeOcrPayload,
  run: RunState,
  codex: CodexIndex,
): OllamaVisionResult {
  const fullText = ocr.text || ocr.lines.map((l) => l.text).join('\n');
  const lower = fullText.toLowerCase();
  const height = Math.max(1, ocr.height || 720);

  // 1. Detect Screen Type via STS2 UI landmarks
  let screenType: OllamaVisionResult['screenType'] = 'unknown';
  if (/choose a card|add a card|skip card|card reward/i.test(lower)) {
    screenType = 'card_reward';
  } else if (/end turn/i.test(lower)) {
    screenType = 'combat';
  } else if (/card removal|merchant|purge/i.test(lower)) {
    screenType = 'shop';
  } else if (/\brest\b.*\bsmith\b|\bsmith\b.*\brest\b|heal \d+.*upgrade/i.test(lower)) {
    screenType = 'campfire';
  } else if (/\b(neow|darv|tezcatara|pael|nonupeipe|orobas|tanx|vakuu)\b/i.test(lower)) {
    screenType = 'ancient';
  } else if (/legend|boss|elite|merchant|rest site/i.test(lower) && ocr.lines.length < 25) {
    screenType = 'map';
  }

  // 2. Match visible Spire Codex cards across OCR lines (with vertical region awareness)
  const rewardCandidates: Array<{ id: string; name: string; yRatio: number }> = [];
  const handCandidates: Array<{ id: string; name: string }> = [];
  const seenRewardIds = new Set<string>();
  const seenHandIds = new Set<string>();

  for (const line of ocr.lines) {
    const cleaned = line.text.trim();
    if (cleaned.length < 3 || cleaned.length > 34) continue;
    // Skip obvious long card-body sentences ("Deal 6 damage.", "Gain 5 Block.")
    if (/\b(deal|gain|apply|draw|exhaust|discard|whenever|at the start|damage|block)\b/i.test(cleaned)) {
      continue;
    }

    const matchedId = matchCardNameToCodex(cleaned, codex, run.characterId);
    if (!matchedId) continue;
    const card = codex.getCard(matchedId);
    if (!card) continue;

    const yRatio = line.y / height;

    if (screenType === 'combat' && yRatio >= 0.56) {
      if (!seenHandIds.has(matchedId)) {
        seenHandIds.add(matchedId);
        handCandidates.push({ id: matchedId, name: card.name });
      }
    } else if (!seenRewardIds.has(matchedId)) {
      seenRewardIds.add(matchedId);
      rewardCandidates.push({ id: matchedId, name: card.name, yRatio });
    }
  }

  // If 2-3 distinct non-basic cards were detected in the center band and screenType is still unknown -> card_reward
  const midBandCards = rewardCandidates.filter((c) => c.yRatio >= 0.16 && c.yRatio <= 0.78);
  if (screenType === 'unknown' && midBandCards.length >= 2) {
    screenType = 'card_reward';
  }

  const finalRewardCards = (midBandCards.length >= 2 ? midBandCards : rewardCandidates).slice(0, 3);
  const matchedCardIds =
    screenType === 'combat' ? [] : finalRewardCards.map((c) => c.id);
  const offeredCards =
    screenType === 'combat' ? [] : finalRewardCards.map((c) => c.name);
  const handCards = handCandidates.map((c) => c.name);

  // 3. Extract combat intents (e.g. "14x2", "12×3") and energy ("3/3")
  let incomingDamage = 0;
  const intentParts: string[] = [];
  let energyRemaining: number | null = null;

  if (screenType === 'combat') {
    const energyMatch = fullText.match(/\b(\d)\s*\/\s*(\d)\b/);
    if (energyMatch) {
      energyRemaining = parseInt(energyMatch[1], 10);
    }

    for (const line of ocr.lines) {
      const yRatio = line.y / height;
      // Enemy intent badges appear in the upper-middle playfield (above hand)
      if (yRatio < 0.12 || yRatio > 0.62) continue;

      const multiMatch = line.text.match(/\b(\d{1,2})\s*[x×X]\s*(\d{1,2})\b/);
      if (multiMatch) {
        const dmg = parseInt(multiMatch[1], 10);
        const hits = parseInt(multiMatch[2], 10);
        if (dmg > 0 && dmg <= 80 && hits >= 1 && hits <= 10) {
          incomingDamage += dmg * hits;
          intentParts.push(`${dmg}×${hits}`);
        }
      }
    }
  }

  // 4. Deterministic Tactical Call
  let tacticalCall = 'Screen scanned via Windows Native OCR.';
  let reasoning = '';

  if (matchedCardIds.length > 0) {
    const analysis = analyzeDeck(run, codex);
    const draft = evaluateDraftRewards(matchedCardIds, run, codex, analysis);
    tacticalCall = draft.headline;
    reasoning = draft.rationale;
  } else if (screenType === 'combat') {
    tacticalCall =
      incomingDamage > 0
        ? `Combat detected: ${incomingDamage} incoming dmg (${intentParts.join(' + ')}). Check Turn Solver.`
        : handCards.length > 0
          ? `Combat detected (${handCards.length} hand cards read). Open Turn Solver for best line.`
          : 'Combat screen detected — run Turn Solver or connect companion mod for full hand.';
    reasoning =
      handCards.length > 0
        ? `Read hand cards: ${handCards.slice(0, 6).join(', ')}.`
        : 'OCR detected End Turn button in combat.';
  } else if (screenType === 'campfire') {
    tacticalCall = 'Campfire screen detected — check Next Campfire verdict below.';
    reasoning = `Current HP is ${run.currentHp}/${run.maxHp} in Act ${run.actNumber}.`;
  } else if (screenType === 'shop') {
    tacticalCall = `Shop detected (${run.gold}g) — prioritize Card Removal / key relics before commons.`;
    reasoning = 'Check Campfire, Shop & Ancients tab for exact gold breakpoints.';
  } else if (screenType === 'ancient') {
    const ancientName = run.ancientId ? formatDisplayName(run.ancientId) : 'Ancient';
    tacticalCall = `${ancientName} blessing screen detected — compare top Codex relics in Strategy tab.`;
    reasoning = 'Use the 8-Ancient Blessing Comparator for live run EV.';
  } else {
    tacticalCall = 'No card titles matched on screen — switch to VLM Scan for non-text screens.';
    reasoning = `OCR read ${ocr.lines.length} text line(s) in ${ocr.latencyMs}ms.`;
  }

  return {
    screenType,
    offeredCards,
    matchedCardIds,
    handCards,
    enemyIntentSummary: intentParts.join(' + '),
    incomingDamage,
    energyRemaining,
    playerBlock: null,
    tacticalCall,
    reasoning,
  };
}
