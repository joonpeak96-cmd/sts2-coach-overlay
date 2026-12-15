import { describe, expect, it } from 'vitest';
import {
  detectFileKind,
  mergeLiveTelemetry,
  parseHistoryRun,
  parseSts2Save,
} from '../src/engine/saveParser';

describe('STS2 Save, Live Telemetry & History Parsers (v14-v16)', () => {
  it('parses STS2 v16 current_run.save with prefixed IDs, enchantments, and map_point_history', () => {
    const sampleSave = {
      schema_version: 16,
      ascension: 7,
      current_act_index: 1,
      acts: [
        { id: 'ACT.OVERGROWTH', boss_id: 'ENCOUNTER.VANTOM_BOSS' },
        { id: 'ACT.HIVE', boss_id: 'ENCOUNTER.KAISER_CRAB_BOSS' },
      ],
      players: [
        {
          character_id: 'CHARACTER.SILENT',
          current_hp: 44,
          max_hp: 70,
          gold: 215,
          deck: [
            { id: 'CARD.STRIKE_SILENT', current_upgrade_level: 0 },
            {
              id: 'CARD.BLADE_DANCE',
              current_upgrade_level: 1,
              enchantment: { id: 'ENCHANTMENT.ADROIT' },
            },
            { id: 'CARD.ACCURACY', current_upgrade_level: 1 },
          ],
          relics: [{ id: 'RELIC.RING_OF_THE_SNAKE' }, { id: 'RELIC.KUNAI' }],
          potions: [{ id: 'POTION.SWIFT_POTION' }],
        },
      ],
      map_point_history: [
        [
          {
            rooms: [{ room_type: 'monster', model_id: 'ENCOUNTER.NIBBITS_WEAK' }],
            player_stats: [
              {
                damage_taken: 4,
                card_choices: [
                  { card: { id: 'CARD.BLADE_DANCE' }, was_picked: true },
                  { card: { id: 'CARD.BACKFLIP' }, was_picked: false },
                ],
              },
            ],
          },
        ],
      ],
    };

    expect(detectFileKind(sampleSave)).toBe('save');
    const parsed = parseSts2Save(sampleSave, 'save-file', 'current_run.save');
    expect(parsed).not.toBeNull();
    expect(parsed!.schemaVersion).toBe(16);
    expect(parsed!.characterId).toBe('SILENT');
    expect(parsed!.actId).toBe('HIVE');
    expect(parsed!.actNumber).toBe(2);
    expect(parsed!.bossEncounterId).toBe('KAISER_CRAB_BOSS');
    expect(parsed!.ascension).toBe(7);
    expect(parsed!.deck).toHaveLength(3);
    expect(parsed!.deck[1]).toMatchObject({
      id: 'BLADE_DANCE',
      upgraded: true,
      upgradeLevel: 1,
      enchantment: 'ADROIT',
    });
    expect(parsed!.relics).toEqual(['RING_OF_THE_SNAKE', 'KUNAI']);
    expect(parsed!.potions).toEqual(['SWIFT_POTION']);
    expect(parsed!.mapHistory[0].cardPicked).toBe('BLADE_DANCE');
  });

  it('merges live companion mod telemetry (spire_coach_live.json) into RunState', () => {
    const base = parseSts2Save({
      schema_version: 16,
      players: [
        {
          character_id: 'CHARACTER.IRONCLAD',
          current_hp: 60,
          max_hp: 80,
          gold: 100,
          deck: [{ id: 'CARD.BASH', current_upgrade_level: 1 }],
          relics: [{ id: 'RELIC.BURNING_BLOOD' }],
          potions: [],
        },
      ],
      acts: [{ id: 'ACT.OVERGROWTH' }],
    })!;

    const livePayload = {
      schema_version: 1,
      in_combat: true,
      current_hp: 52,
      offered_card_rewards: ['CARD.IMPERVIOUS', 'CARD.OFFERING', 'CARD.ANGER'],
      combat: {
        round_number: 2,
        energy: 3,
        max_energy: 3,
        player_block: 12,
        player_powers: [{ id: 'POWER.VULNERABLE', amount: 1 }],
        hand: [{ id: 'CARD.BASH', upgrade_level: 1 }],
        draw_pile: [{ id: 'CARD.DEFEND_IRONCLAD', upgrade_level: 0 }],
        discard_pile: [{ id: 'CARD.STRIKE_IRONCLAD', upgrade_level: 0 }],
        exhaust_pile: [],
        enemies: [
          {
            id: 'MONSTER.VANTOM',
            name: 'Vantom',
            current_hp: 150,
            max_hp: 180,
            block: 0,
            intent_type: 'Attack',
            intent_damage: 14,
            intent_hits: 2,
            intent_block: 0,
            powers: [{ id: 'POWER.STRENGTH', amount: 2 }],
          },
        ],
      },
    };

    expect(detectFileKind(livePayload)).toBe('live-telemetry');
    const merged = mergeLiveTelemetry(base, livePayload);
    expect(merged.currentHp).toBe(52);
    expect(merged.offeredRewards).toEqual(['IMPERVIOUS', 'OFFERING', 'ANGER']);
    expect(merged.liveCombat?.active).toBe(true);
    expect(merged.liveCombat?.enemies[0].intentDamage).toBe(14);
    expect(merged.liveCombat?.enemies[0].powers[0]).toEqual({ id: 'STRENGTH', amount: 2 });
  });

  it('parses STS2 history/*.run with players[].character, win, was_abandoned, and killed_by_encounter', () => {
    const historyRaw = {
      win: false,
      was_abandoned: false,
      killed_by_encounter: 'ENCOUNTER.SOUL_FYSH_BOSS',
      ascension: 5,
      players: [
        {
          character: 'CHARACTER.NECROBINDER',
          deck: [{ id: 'CARD.BODYGUARD' }, { id: 'CARD.UNLEASH' }, { id: 'CARD.BONE_SHARDS' }],
          relics: [{ id: 'RELIC.BOUND_PHYLACTERY' }],
        },
      ],
      map_point_history: [
        [
          {
            rooms: [{ room_type: 'monster', model_id: 'ENCOUNTER.CORPSE_SLUGS_WEAK' }],
            player_stats: [
              {
                card_choices: [
                  { card: { id: 'CARD.BONE_SHARDS' }, was_picked: true },
                  { card: { id: 'CARD.BURY' }, was_picked: false },
                ],
              },
            ],
          },
          {
            rooms: [{ room_type: 'monster', model_id: 'ENCOUNTER.SEAPUNK_NORMAL' }],
            player_stats: [
              {
                card_choices: [
                  { card: { id: 'CARD.CLEANSE' }, was_picked: false },
                  { card: { id: 'CARD.CALCIFY' }, was_picked: false },
                ],
              },
            ],
          },
        ],
      ],
    };

    expect(detectFileKind(historyRaw)).toBe('history');
    const record = parseHistoryRun(historyRaw, 'necro_loss.run', 1700000000000);
    expect(record).not.toBeNull();
    expect(record!.characterId).toBe('NECROBINDER');
    expect(record!.win).toBe(false);
    expect(record!.wasAbandoned).toBe(false);
    expect(record!.killedByEncounter).toBe('SOUL_FYSH_BOSS');
    expect(record!.deckSize).toBe(3);
    expect(record!.cardsOfferedCount).toBe(2);
    expect(record!.cardsSkippedCount).toBe(1);
  });

  it('parses STS2 schema v22 saves with visited_map_coords and nested act rooms metadata', () => {
    const v22Save = {
      schema_version: 22,
      ascension: 10,
      current_act_index: 0,
      visited_map_coords: [
        { col: 3, row: 0 },
        { col: 2, row: 1 },
        { col: 2, row: 2 },
      ],
      acts: [
        {
          id: 'ACT.UNDERDOCKS',
          boss_id: null,
          rooms: {
            ancient_id: 'EVENT.NEOW',
            boss_id: 'ENCOUNTER.WATERFALL_GIANT_BOSS',
          },
        },
      ],
      players: [
        {
          character_id: 'CHARACTER.IRONCLAD',
          current_hp: 72,
          max_hp: 80,
          gold: 134,
          deck: [{ id: 'CARD.STRIKE_IRONCLAD' }, { id: 'CARD.BASH' }],
          relics: [{ id: 'RELIC.BURNING_BLOOD' }],
        },
      ],
    };

    const parsed = parseSts2Save(v22Save, 'electron-watcher', 'current_run.save');
    expect(parsed).not.toBeNull();
    expect(parsed!.schemaVersion).toBe(22);
    expect(parsed!.floor).toBe(3);
    expect(parsed!.actId).toBe('UNDERDOCKS');
    expect(parsed!.bossEncounterId).toBe('WATERFALL_GIANT_BOSS');
    expect(parsed!.ancientId).toBe('NEOW');
  });
});
