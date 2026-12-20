import { describe, expect, it } from 'vitest';
import { pickDefaultModels } from '../server/ollamaClient.mjs';
import codexSnapshotRaw from '../src/data/codex-snapshot.json';
import { DEMO_PRESETS } from '../src/data/presets';
import {
  buildSts2RagDecisionPrompt,
  extractMentionedCodexFacts,
  parseSts2DecisionResponse,
} from '../src/engine/sts2RagContext';
import type { CodexSnapshot } from '../src/types/codex';
import { createCodexIndex } from '../src/utils/codexLookup';

const codex = createCodexIndex(codexSnapshotRaw as unknown as CodexSnapshot);

describe('Custom STS2 Ollama Model & Spire Codex RAG Engine', () => {
  it('auto-selects spire-coach-sts2:fast first, then spire-coach-sts2:latest when installed', () => {
    const pickedFast = pickDefaultModels([
      { name: 'qwen2.5:0.5b' },
      { name: 'qwen2.5:1.5b' },
      { name: 'spire-coach-sts2:fast' },
      { name: 'spire-coach-sts2:latest' },
      { name: 'qwen2.5vl:3b' },
    ]);
    expect(pickedFast.customModelReady).toBe(true);
    expect(pickedFast.chatModel).toBe('spire-coach-sts2:fast');
    expect(pickedFast.visionModel).toBe('qwen2.5vl:3b');

    const pickedStd = pickDefaultModels([
      { name: 'qwen2.5:1.5b' },
      { name: 'spire-coach-sts2:latest' },
    ]);
    expect(pickedStd.chatModel).toBe('spire-coach-sts2:latest');
  });

  it('builds Codex-grounded RAG prompts with Boss patterns, offered card win rates, and deck pillars', () => {
    const regentRun = DEMO_PRESETS[3].run; // Regent Act 3 Glory, Boss: AEONGLASS_BOSS
    const prompt = buildSts2RagDecisionPrompt('draft', regentRun, codex, {
      offeredCards: ['TYRANNY', 'TUTOR', 'BEGONE'],
    });

    expect(prompt).toContain('Regent');
    expect(prompt).toContain('Aeonglass');
    expect(prompt).toContain('Artifact 3');
    expect(prompt).toContain('Tyranny');
    expect(prompt).toContain('SkipThreshold=');
    expect(prompt).toContain('Return ONLY valid JSON');
  });

  it('dynamically retrieves mentioned Codex card and relic facts for free-form questions', () => {
    const facts = extractMentionedCodexFacts(
      'Should I pick Impervious or Barricade when I already have Burning Blood?',
      codex,
    );
    expect(facts.some((f) => f.includes('Card Impervious'))).toBe(true);
    expect(facts.some((f) => f.includes('Card Barricade'))).toBe(true);
    expect(facts.some((f) => f.includes('Relic Burning Blood'))).toBe(true);
  });

  it('parses structured JSON tactical decisions cleanly', () => {
    const parsed = parseSts2DecisionResponse(
      JSON.stringify({
        verdict: 'PICK FEEL NO PAIN',
        confidence: 'HIGH',
        primary_call: 'Take Feel No Pain to solve Act 2 Block scaling.',
        reasons: ['Codex 81/100', 'Synergizes with Exhaust cards'],
        watch_out: 'Still need reliable card draw before Hive Boss.',
      }),
    );

    expect(parsed.verdict).toBe('PICK FEEL NO PAIN');
    expect(parsed.confidence).toBe('HIGH');
    expect(parsed.reasons).toHaveLength(2);
    expect(parsed.watchOut).toContain('Hive Boss');
  });
});
