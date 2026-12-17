import { describe, expect, it } from 'vitest';
import codexSnapshotRaw from '../src/data/codex-snapshot.json';
import { DEMO_PRESETS } from '../src/data/presets';
import { parseNativeOcrScreen } from '../src/engine/ocrScreenParser';
import type { CodexSnapshot } from '../src/types/codex';
import { createCodexIndex } from '../src/utils/codexLookup';

const codex = createCodexIndex(codexSnapshotRaw as unknown as CodexSnapshot);

describe('Windows Native OCR Screen Parser', () => {
  it('detects a Card Reward screen, matches all 3 Codex cards, and computes a PICK verdict', () => {
    const result = parseNativeOcrScreen(
      {
        engine: 'windows-winrt-ocr',
        latencyMs: 240,
        width: 1280,
        height: 720,
        text: 'Choose a Card\nImpervious\nFeel No Pain\nAnger\nSkip Card',
        lines: [
          { text: 'Choose a Card', x: 520, y: 80, w: 220, h: 32 },
          { text: 'Impervious', x: 240, y: 260, w: 140, h: 26 },
          { text: 'Feel No Pain', x: 560, y: 260, w: 160, h: 26 },
          { text: 'Anger', x: 890, y: 260, w: 90, h: 26 },
          { text: 'Skip Card', x: 580, y: 610, w: 110, h: 24 },
        ],
      },
      DEMO_PRESETS[0].run,
      codex,
    );

    expect(result.screenType).toBe('card_reward');
    expect(result.matchedCardIds).toEqual(['IMPERVIOUS', 'FEEL_NO_PAIN', 'ANGER']);
    expect(result.tacticalCall).toContain('PICK');
  });

  it('detects Combat screen, hand cards, energy, and multi-hit enemy intents', () => {
    const result = parseNativeOcrScreen(
      {
        engine: 'windows-winrt-ocr',
        latencyMs: 195,
        width: 1280,
        height: 720,
        text: '14x2\n3/3\nBash\nIron Wave\nEnd Turn',
        lines: [
          { text: '14x2', x: 860, y: 220, w: 48, h: 24 },
          { text: '3/3', x: 110, y: 540, w: 40, h: 24 },
          { text: 'Bash', x: 420, y: 560, w: 80, h: 24 },
          { text: 'Iron Wave', x: 540, y: 560, w: 120, h: 24 },
          { text: 'End Turn', x: 1090, y: 550, w: 110, h: 28 },
        ],
      },
      DEMO_PRESETS[0].run,
      codex,
    );

    expect(result.screenType).toBe('combat');
    expect(result.incomingDamage).toBe(28);
    expect(result.energyRemaining).toBe(3);
    expect(result.handCards).toEqual(['Bash', 'Iron Wave']);
  });
});
