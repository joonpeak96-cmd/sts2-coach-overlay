import { describe, expect, it } from 'vitest';
import { pickDefaultModels } from '../server/ollamaClient.mjs';
import codexSnapshotRaw from '../src/data/codex-snapshot.json';
import {
  matchCardNameToCodex,
  parseOllamaVisionResponse,
  resolveVisionCards,
} from '../src/engine/ollamaParser';
import type { CodexSnapshot } from '../src/types/codex';
import { createCodexIndex } from '../src/utils/codexLookup';

const codex = createCodexIndex(codexSnapshotRaw as unknown as CodexSnapshot);

describe('Ollama Vision Parser & Fuzzy Spire Codex Card Matcher', () => {
  it('picks vision and chat models cleanly from installed Ollama tags', () => {
    const picked = pickDefaultModels([
      { name: 'qwen2.5:1.5b' },
      { name: 'qwen2.5vl:3b' },
    ]);
    expect(picked.visionModel).toBe('qwen2.5vl:3b');
    expect(picked.chatModel).toBe('qwen2.5:1.5b');
  });

  it('parses fenced or raw JSON from Ollama Vision and fuzzy-matches OCR card names to Codex IDs', () => {
    const raw = [
      '```json',
      JSON.stringify({
        screen_type: 'card_reward',
        offered_cards: ['Impervous', 'Feel No Pain+', 'Flame Barier'],
        hand_cards: [],
        enemy_intent_summary: '',
        incoming_damage: 0,
        energy_remaining: null,
        player_block: null,
        tactical_call: 'Pick Feel No Pain to scale Block with Exhaust synergies.',
        reasoning: 'Deck already has strong frontload and needs Act 2 defense.',
      }),
      '```',
    ].join('\n');

    const parsed = parseOllamaVisionResponse(raw);
    expect(parsed.screenType).toBe('card_reward');
    expect(parsed.offeredCards).toHaveLength(3);

    const resolved = resolveVisionCards(parsed, codex, 'IRONCLAD');
    expect(resolved.matchedCardIds).toEqual(['IMPERVIOUS', 'FEEL_NO_PAIN', 'FLAME_BARRIER']);
  });

  it('prioritizes active character color when matching card names', () => {
    expect(matchCardNameToCodex('Blade Dance', codex, 'SILENT')).toBe('BLADE_DANCE');
    expect(matchCardNameToCodex('Venerate+', codex, 'REGENT')).toBe('VENERATE');
    expect(matchCardNameToCodex('Bodyguard', codex, 'NECROBINDER')).toBe('BODYGUARD');
  });
});
