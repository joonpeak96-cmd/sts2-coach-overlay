import { describe, expect, it } from 'vitest';
import {
  calculateBlockOutput,
  calculateDrawOddsWithReshuffle,
  calculateIncomingCombatMath,
  calculateSingleAttackDamage,
  hypergeometricAtLeast,
} from '../src/engine/combatMath';

describe('Combat Math — Exact Incoming Damage & Modifiers', () => {
  it('applies Strength, Weak (0.75x), Vulnerable (1.5x), and per-hit flooring accurately', () => {
    // (10 + 2) * 0.75 = 9.0 -> 9 * 3 = 27
    expect(calculateSingleAttackDamage(10, 3, 2, true, false)).toEqual({
      perHitDamage: 9,
      totalDamage: 27,
    });

    // (7 + 0) * 1.5 = 10.5 -> floor 10 -> 10 * 2 = 20
    expect(calculateSingleAttackDamage(7, 2, 0, false, true)).toEqual({
      perHitDamage: 10,
      totalDamage: 20,
    });

    // Combined Weak + Vulnerable: (10 + 0) * 0.75 * 1.5 = 11.25 -> floor 11 per hit
    expect(calculateSingleAttackDamage(10, 3, 0, true, true)).toEqual({
      perHitDamage: 11,
      totalDamage: 33,
    });

    // Negative Strength floors damage at 0
    expect(calculateSingleAttackDamage(5, 2, -8, false, true)).toEqual({
      perHitDamage: 0,
      totalDamage: 0,
    });
  });

  it('calculates Frail (0.75x) and Dexterity block output with floor', () => {
    // (8 + 2) * 0.75 = 7.5 -> 7
    expect(calculateBlockOutput(8, 2, true)).toBe(7);
    expect(calculateBlockOutput(5, -1, false)).toBe(4);
    expect(calculateBlockOutput(5, 0, true)).toBe(3); // 3.75 -> 3
  });

  it('detects Lethal incoming damage and computes exact Block needed for 0 HP loss', () => {
    const res = calculateIncomingCombatMath(
      [
        {
          id: 'e1',
          label: 'Bygone Effigy',
          baseDamage: 15,
          hits: 2,
          enemyStrength: 2,
          enemyWeak: false,
          playerVulnerable: true,
        },
      ],
      40,
      8,
    );

    // (15 + 2) * 1.5 = 25.5 -> floor 25 * 2 = 50 total incoming
    expect(res.totalIncoming).toBe(50);
    expect(res.hpLoss).toBe(42);
    expect(res.isLethal).toBe(true);
    expect(res.remainingHp).toBe(0);
    expect(res.blockNeededForZeroLoss).toBe(42);
    expect(res.minBlockToSurvive).toBe(3); // 50 - 8 - 39 = 3 to live on 1 HP
  });
});

describe('Combat Math — Exact Hypergeometric & Discard Reshuffle Odds', () => {
  it('computes exact hypergeometric probabilities without reshuffle', () => {
    // Deck of 10 with 2 targets, draw 5: P(>=1) = 1 - C(8,5)/C(10,5) = 1 - 56/252 = 7/9
    const p = hypergeometricAtLeast(10, 2, 5, 1);
    expect(p).toBeCloseTo(7 / 9, 6);

    // P(>=2) = C(2,2)*C(8,3)/C(10,5) = 56/252 = 2/9
    const p2 = hypergeometricAtLeast(10, 2, 5, 2);
    expect(p2).toBeCloseTo(2 / 9, 6);
  });

  it('handles Discard Pile reshuffle when cardsToDraw exceeds drawPileSize', () => {
    // Draw pile has 2 cards (0 matches); Discard pile has 6 cards (2 matches). Draw 5 total -> 3 from discard!
    // P(>=1 from discard in 3 draws) = 1 - C(4,3)/C(6,3) = 1 - 4/20 = 0.80
    const res = calculateDrawOddsWithReshuffle(2, 0, 6, 2, 5);
    expect(res.triggersReshuffle).toBe(true);
    expect(res.postReshuffleDraws).toBe(3);
    expect(res.probAtLeastOne).toBeCloseTo(0.8, 6);
    expect(res.expectedCopies).toBeCloseTo(1.0, 6);

    // If Draw pile already contains 1 match and we draw > drawPileSize, P(>=1) is guaranteed 1.0!
    // And P(>=2) equals probability of hitting >=1 of the 2 discard matches in 3 reshuffled draws = 0.80!
    const guaranteed = calculateDrawOddsWithReshuffle(2, 1, 6, 2, 5);
    expect(guaranteed.probAtLeastOne).toBe(1);
    expect(guaranteed.probAtLeastTwo).toBeCloseTo(0.8, 6);
    expect(guaranteed.expectedCopies).toBeCloseTo(2.0, 6);
  });
});
