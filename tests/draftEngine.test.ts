import { describe, expect, it } from 'vitest';
import codexSnapshotRaw from '../src/data/codex-snapshot.json';
import { DEMO_PRESETS } from '../src/data/presets';
import {
  analyzeDeck,
  calculateSkipThreshold,
  evaluateDraftRewards,
} from '../src/engine/draftEngine';
import type { CodexSnapshot } from '../src/types/codex';
import { createCodexIndex } from '../src/utils/codexLookup';

const codex = createCodexIndex(codexSnapshotRaw as unknown as CodexSnapshot);

describe('Draft & Deck Coach Engine', () => {
  it('scales Skip Threshold upward with Act progression and bloated deck sizes', () => {
    const act1Lean = calculateSkipThreshold(1, 14, 0);
    const act2Mid = calculateSkipThreshold(2, 22, 4);
    const act3Bloated = calculateSkipThreshold(3, 32, 10);

    expect(act1Lean).toBeLessThan(act2Mid);
    expect(act2Mid).toBeLessThan(act3Bloated);
    expect(act1Lean).toBeGreaterThanOrEqual(36);
    expect(act3Bloated).toBeLessThanOrEqual(84);
  });

  it('produces all 6 deck health pillars, archetypes, upgrade priorities, and removal priorities', () => {
    const silentRun = DEMO_PRESETS.find((p) => p.key === 'silent-hive')!.run;
    const analysis = analyzeDeck(silentRun, codex);

    expect(analysis.pillars).toHaveLength(6);
    expect(analysis.pillars.map((p) => p.key)).toEqual([
      'frontload',
      'block',
      'scaling',
      'draw',
      'energyCurve',
      'deckLean',
    ]);
    expect(analysis.archetypes.length).toBeGreaterThan(0);
    expect(analysis.upgradePriorities.length).toBeGreaterThan(0);
    expect(analysis.removalPriorities.length).toBeGreaterThan(0);
  });

  it('recommends PICK for high-value cards and SKIP for weak cards in bloated Act 3 decks', () => {
    const ironcladAct1 = DEMO_PRESETS[0].run;
    const pickVerdict = evaluateDraftRewards(
      ['OFFERING', 'IMPERVIOUS', 'ANGER'],
      ironcladAct1,
      codex,
    );
    expect(pickVerdict.verdict).toBe('PICK');
    expect(pickVerdict.bestCardId).toBeTruthy();

    // Create a bloated Act 3 deck and offer weak basic/low-score cards -> should SKIP
    const bloatedAct3 = {
      ...DEMO_PRESETS[3].run,
      actNumber: 3,
      ascension: 10,
      deck: [
        ...DEMO_PRESETS[3].run.deck,
        ...DEMO_PRESETS[3].run.deck.slice(0, 12).map((c, i) => ({
          ...c,
          uid: `extra-${i}`,
        })),
      ],
    };
    const skipVerdict = evaluateDraftRewards(
      ['STRIKE_REGENT', 'DEFEND_REGENT'],
      bloatedAct3,
      codex,
    );
    expect(skipVerdict.skipThreshold).toBeGreaterThanOrEqual(75);
    expect(skipVerdict.verdict).toBe('SKIP');
  });
});
