import { describe, expect, it } from 'vitest';
import codexSnapshotRaw from '../src/data/codex-snapshot.json';
import { DEMO_PRESETS, SAMPLE_RUN_HISTORY } from '../src/data/presets';
import { analyzeDeck } from '../src/engine/draftEngine';
import { analyzeRunHistory } from '../src/engine/historyEngine';
import {
  buildMonsterCounterTips,
  evaluateAncientBlessings,
  evaluateCampfireDecision,
  evaluateShopStrategy,
} from '../src/engine/strategyEngine';
import type { CodexSnapshot } from '../src/types/codex';
import { createCodexIndex } from '../src/utils/codexLookup';

const codex = createCodexIndex(codexSnapshotRaw as unknown as CodexSnapshot);

describe('Strategy Engine — Campfire, Shop, Ancients & Bestiary Tips', () => {
  it('advises REST at critical HP with Regal Pillow and SMITH at healthy HP', () => {
    const lowHpRun = {
      ...DEMO_PRESETS[0].run,
      currentHp: 22,
      maxHp: 80,
      relics: ['BURNING_BLOOD', 'REGAL_PILLOW'],
    };
    const restAdvice = evaluateCampfireDecision(lowHpRun, codex);
    expect(restAdvice.verdict).toBe('REST');
    expect(restAdvice.healAmount).toBe(Math.floor(80 * 0.3) + 15);

    const healthyRun = {
      ...DEMO_PRESETS[0].run,
      currentHp: 70,
      maxHp: 80,
    };
    const smithAdvice = evaluateCampfireDecision(healthyRun, codex);
    expect(smithAdvice.verdict).toBe('SMITH');
    expect(smithAdvice.topUpgradeName).toBeTruthy();
  });

  it('reflects Membership Card discounts in Shop Gold Efficiency Guide', () => {
    const regentRun = DEMO_PRESETS.find((p) => p.key === 'regent-glory')!.run;
    const shop = evaluateShopStrategy(regentRun, codex);
    expect(shop.hasDiscountRelic).toBe(true);
    expect(shop.discountNote).toContain('Membership Card');
    expect(shop.items.length).toBeGreaterThanOrEqual(4);
  });

  it('evaluates all 8 STS2 Ancients with ranked Codex relic blessings', () => {
    const ancientIds = [
      'NEOW',
      'DARV',
      'TEZCATARA',
      'PAEL',
      'NONUPEIPE',
      'OROBAS',
      'TANX',
      'VAKUU',
    ];
    for (const id of ancientIds) {
      const advice = evaluateAncientBlessings(id, DEMO_PRESETS[0].run, codex);
      expect(advice, `Ancient ${id} should resolve`).not.toBeNull();
      expect(advice!.rankedOptions.length).toBeGreaterThan(0);
    }
  });

  it('generates Artifact-aware Bestiary counter-tips for Aeonglass', () => {
    const aeonglass = codex.monstersById.get('AEONGLASS')!;
    const regentRun = DEMO_PRESETS[3].run;
    const analysis = analyzeDeck(regentRun, codex);
    const tips = buildMonsterCounterTips(aeonglass, regentRun, analysis);
    expect(tips.some((t) => /Artifact/i.test(t))).toBe(true);
  });
});

describe('Run History & Habits Engine', () => {
  it('computes win rate, Win vs Loss deck size delta, skip discipline, nemesis, and diagnostics', () => {
    const stats = analyzeRunHistory(SAMPLE_RUN_HISTORY, codex);
    expect(stats.totalRuns).toBe(SAMPLE_RUN_HISTORY.length);
    expect(stats.wins).toBe(3);
    expect(stats.losses).toBe(5);
    expect(stats.winRate).toBeCloseTo(37.5, 1);
    expect(stats.avgDeckSizeWins).not.toBeNull();
    expect(stats.avgDeckSizeLosses).not.toBeNull();
    expect(stats.deckSizeDelta!).toBeGreaterThan(0);
    expect(stats.skipRateWins!).toBeGreaterThan(stats.skipRateLosses!);
    expect(stats.nemesisEncounters[0].encounterId).toBe('KAISER_CRAB_BOSS');
    expect(stats.nemesisEncounters[0].deaths).toBe(2);
    expect(stats.diagnostics.length).toBeGreaterThan(0);
  });
});
