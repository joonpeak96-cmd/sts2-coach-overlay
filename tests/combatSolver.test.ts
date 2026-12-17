import { describe, expect, it } from 'vitest';
import codexSnapshotRaw from '../src/data/codex-snapshot.json';
import { solveCombatTurn } from '../src/engine/combatSolver';
import type { CodexSnapshot } from '../src/types/codex';
import { createCodexIndex } from '../src/utils/codexLookup';

const codex = createCodexIndex(codexSnapshotRaw as unknown as CodexSnapshot);

describe('Deterministic Beam-Search Combat Turn Solver', () => {
  it('sequences Vulnerable (Bash) BEFORE attacks to discover exact Lethal lines', () => {
    const hand = [
      { uid: 'h1', id: 'STRIKE_IRONCLAD', upgraded: false, upgradeLevel: 0 },
      { uid: 'h2', id: 'BASH', upgraded: false, upgradeLevel: 0 },
      { uid: 'h3', id: 'DEFEND_IRONCLAD', upgraded: false, upgradeLevel: 0 },
    ];

    // Bash (8 dmg + Vuln) then Strike (floor(6 * 1.5) = 9 dmg) = 17 exact lethal!
    // Reversed order (Strike 6 + Bash 8 = 14) fails to kill!
    const res = solveCombatTurn(
      hand,
      {
        hp: 40,
        maxHp: 80,
        block: 0,
        energy: 3,
        strength: 0,
        dexterity: 0,
        weak: false,
        vulnerable: false,
        frail: false,
      },
      [
        {
          id: 'e1',
          name: 'Nibbit',
          hp: 17,
          block: 0,
          intentDamage: 14,
          intentHits: 1,
          strength: 0,
          weak: false,
          vulnerable: false,
        },
      ],
      codex,
    );

    expect(res.bestLine.isLethal).toBe(true);
    expect(res.bestLine.hpLoss).toBe(0);
    expect(res.bestLine.steps.map((s) => s.cardId)).toEqual(['BASH', 'STRIKE_IRONCLAD']);
    expect(res.bestLine.totalDamageDealt).toBe(17);
  });

  it('prevents lethal incoming damage by prioritizing Block over greed damage', () => {
    const hand = [
      { uid: 'h1', id: 'IMPERVIOUS', upgraded: false, upgradeLevel: 0 },
      { uid: 'h2', id: 'BLUDGEON', upgraded: false, upgradeLevel: 0 },
      { uid: 'h3', id: 'STRIKE_IRONCLAD', upgraded: false, upgradeLevel: 0 },
    ];

    // Enemy has 120 HP and attacks for 30 while player has 25 HP -> playing Bludgeon kills the player!
    // Solver must play Impervious to survive at 0 HP loss.
    const res = solveCombatTurn(
      hand,
      {
        hp: 25,
        maxHp: 80,
        block: 0,
        energy: 3,
        strength: 0,
        dexterity: 0,
        weak: false,
        vulnerable: false,
        frail: false,
      },
      [
        {
          id: 'boss',
          name: 'Bygone Effigy',
          hp: 120,
          block: 0,
          intentDamage: 30,
          intentHits: 1,
          strength: 0,
          weak: false,
          vulnerable: false,
        },
      ],
      codex,
    );

    expect(res.bestLine.hpLoss).toBe(0);
    expect(res.bestLine.steps.some((s) => s.cardId === 'IMPERVIOUS')).toBe(true);
  });

  it('eliminates an attacking enemy to save HP in multi-enemy fights', () => {
    const hand = [
      { uid: 'h1', id: 'HEMOKINESIS', upgraded: false, upgradeLevel: 0 },
      { uid: 'h2', id: 'DEFEND_IRONCLAD', upgraded: false, upgradeLevel: 0 },
    ];

    // Enemy A has 12 HP and attacks for 20; Enemy B has 90 HP and attacks for 0.
    // Killing Enemy A with Hemokinesis eliminates all 20 incoming damage!
    const res = solveCombatTurn(
      hand,
      {
        hp: 35,
        maxHp: 80,
        block: 0,
        energy: 1,
        strength: 0,
        dexterity: 0,
        weak: false,
        vulnerable: false,
        frail: false,
      },
      [
        {
          id: 'a',
          name: 'Slime A',
          hp: 12,
          block: 0,
          intentDamage: 20,
          intentHits: 1,
          strength: 0,
          weak: false,
          vulnerable: false,
        },
        {
          id: 'b',
          name: 'Slime B',
          hp: 90,
          block: 0,
          intentDamage: 0,
          intentHits: 1,
          strength: 0,
          weak: false,
          vulnerable: false,
        },
      ],
      codex,
    );

    expect(res.bestLine.enemiesKilled).toBe(1);
    expect(res.bestLine.incomingDamage).toBe(0);
    expect(res.bestLine.hpLoss).toBe(0);
    expect(res.bestLine.steps[0].targetName).toBe('Slime A');
  });
});
