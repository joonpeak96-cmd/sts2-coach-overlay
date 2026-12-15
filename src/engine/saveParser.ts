import type {
  CombatPowerState,
  DeckCardInstance,
  LiveCombatState,
  LiveEnemyState,
  MapPointSummary,
  RunHistoryRecord,
  RunState,
} from '../types/run';
import { inferActNumber } from '../utils/codexLookup';
import { normalizeSts2Id } from '../utils/formatText';

type AnyRecord = Record<string, unknown>;

function asRecord(value: unknown): AnyRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as AnyRecord) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function parseCardEntry(raw: unknown, idx: number, prefix = 'card'): DeckCardInstance | null {
  if (typeof raw === 'string') {
    const id = normalizeSts2Id(raw);
    if (!id) return null;
    return {
      uid: `${prefix}-${idx}-${id}`,
      id,
      upgraded: false,
      upgradeLevel: 0,
      enchantment: null,
    };
  }
  const obj = asRecord(raw);
  if (!obj) return null;

  const rawId = asString(obj.id) || asString(obj.card_id) || asString(obj.model_id);
  const id = normalizeSts2Id(rawId);
  if (!id) return null;

  const upgradeLevel = asNumber(
    obj.current_upgrade_level ?? obj.upgrade_level ?? (obj.upgraded ? 1 : 0),
    0,
  );

  let enchantment: string | null = null;
  if (typeof obj.enchantment === 'string') {
    enchantment = normalizeSts2Id(obj.enchantment) || null;
  } else {
    const enchObj = asRecord(obj.enchantment);
    if (enchObj) {
      const enchId = asString(enchObj.id) || asString(enchObj.enchantment_id);
      enchantment = normalizeSts2Id(enchId) || null;
    }
  }

  return {
    uid: `${prefix}-${idx}-${id}-${upgradeLevel}`,
    id,
    upgraded: upgradeLevel > 0,
    upgradeLevel,
    enchantment,
    costOverride: typeof obj.cost === 'number' ? obj.cost : null,
  };
}

function extractIdFromItem(raw: unknown): string {
  if (typeof raw === 'string') return normalizeSts2Id(raw);
  const obj = asRecord(raw);
  if (!obj) return '';
  return normalizeSts2Id(
    asString(obj.id) || asString(obj.relic_id) || asString(obj.potion_id) || asString(obj.model_id),
  );
}

function parsePowers(raw: unknown): CombatPowerState[] {
  const out: CombatPowerState[] = [];
  for (const item of asArray(raw)) {
    const obj = asRecord(item);
    if (!obj) continue;
    const id = normalizeSts2Id(asString(obj.id) || asString(obj.power_id));
    if (!id) continue;
    out.push({ id, amount: asNumber(obj.amount ?? obj.stacks, 0) });
  }
  return out;
}

function parseMapPointHistory(rawHistory: unknown): {
  points: MapPointSummary[];
  totalFloor: number;
  lastEncounterId: string | null;
} {
  const points: MapPointSummary[] = [];
  let floorCounter = 0;
  let lastEncounterId: string | null = null;

  // STS2 v14-v16 stores map_point_history as either Act[][] (array of acts, each an array of rooms)
  // or a flat array of room objects.
  const outer = asArray(rawHistory);
  const flatRooms: AnyRecord[] = [];

  for (const entry of outer) {
    if (Array.isArray(entry)) {
      for (const room of entry) {
        const rec = asRecord(room);
        if (rec) flatRooms.push(rec);
      }
    } else {
      const rec = asRecord(entry);
      if (rec) flatRooms.push(rec);
    }
  }

  for (const room of flatRooms) {
    floorCounter += 1;
    const roomsArr = asArray(room.rooms);
    const primaryRoom = asRecord(roomsArr[0]) || room;
    const roomType = asString(
      primaryRoom.room_type ?? room.map_point_type ?? room.room_type,
      'unknown',
    );
    const encRaw = asString(primaryRoom.model_id ?? primaryRoom.encounter_id ?? room.encounter_id);
    const encounterId = encRaw ? normalizeSts2Id(encRaw) : null;
    if (encounterId) lastEncounterId = encounterId;

    const playerStats = asArray(room.player_stats);
    const pStat = asRecord(playerStats[0]) || room;

    const cardChoices = asArray(pStat.card_choices);
    const offered: string[] = [];
    let picked: string | null = null;
    let sawChoice = false;

    for (const ch of cardChoices) {
      const chRec = asRecord(ch);
      if (!chRec) continue;
      sawChoice = true;
      const cardObj = asRecord(chRec.card);
      const cardId = normalizeSts2Id(
        asString(cardObj?.id ?? chRec.card ?? chRec.card_id ?? chRec.id),
      );
      if (cardId) {
        offered.push(cardId);
        if (chRec.was_picked === true || chRec.picked === true) {
          picked = cardId;
        }
      }
    }

    points.push({
      floor: asNumber(room.floor, floorCounter),
      roomType,
      encounterId,
      damageTaken: asNumber(pStat.damage_taken, 0),
      cardsOffered: offered,
      cardPicked: picked,
      skipped: sawChoice && !picked,
    });
  }

  return { points, totalFloor: floorCounter, lastEncounterId };
}

function resolveActFromSave(root: AnyRecord): {
  actId: string;
  actNumber: number;
  bossEncounterId: string | null;
  ancientId: string | null;
} {
  const acts = asArray(root.acts);
  const currentActIndex = Math.max(0, asNumber(root.current_act_index ?? root.act_index, 0));
  const activeAct = asRecord(acts[currentActIndex]) || asRecord(acts[acts.length - 1]);

  let actId = normalizeSts2Id(asString(activeAct?.id ?? root.act_id ?? root.current_act));
  if (!actId) {
    actId = currentActIndex === 0 ? 'OVERGROWTH' : currentActIndex === 1 ? 'HIVE' : 'GLORY';
  }

  const savedRooms = asRecord(activeAct?.saved_map ?? activeAct?.rooms);
  const bossRaw = asString(
    activeAct?.boss_id ??
      activeAct?.boss_encounter_id ??
      savedRooms?.boss_id ??
      root.boss_encounter_id,
  );
  const bossEncounterId = bossRaw ? normalizeSts2Id(bossRaw) : null;

  const ancientRaw = asString(savedRooms?.ancient_id ?? activeAct?.ancient_id);
  const ancientId = ancientRaw ? normalizeSts2Id(ancientRaw) : null;

  return {
    actId,
    actNumber: Math.max(1, currentActIndex + 1, inferActNumber(actId)),
    bossEncounterId,
    ancientId,
  };
}

export function detectFileKind(raw: unknown): 'save' | 'history' | 'live-telemetry' | 'unknown' {
  const obj = asRecord(raw);
  if (!obj) return 'unknown';

  if ('in_combat' in obj || 'combat' in obj || 'offered_card_rewards' in obj) {
    return 'live-telemetry';
  }
  if ('win' in obj || 'was_abandoned' in obj || 'killed_by_encounter' in obj) {
    return 'history';
  }
  if ('players' in obj && ('acts' in obj || 'schema_version' in obj || 'map_point_history' in obj)) {
    return 'save';
  }
  return 'unknown';
}

/**
 * Parses an STS2 v14-v16 current_run.save or current_run_mp.save payload into RunState.
 */
export function parseSts2Save(
  raw: unknown,
  source: RunState['source'] = 'save-file',
  sourceLabel = 'current_run.save',
): RunState | null {
  const root = asRecord(raw);
  if (!root) return null;

  const players = asArray(root.players);
  const player = asRecord(players[0]) || root;
  if (!player) return null;

  const characterId =
    normalizeSts2Id(asString(player.character_id ?? player.character ?? root.character)) ||
    'IRONCLAD';

  const { actId, actNumber, bossEncounterId, ancientId } = resolveActFromSave(root);
  const { points, totalFloor } = parseMapPointHistory(root.map_point_history);
  const visitedCoordsCount = asArray(root.visited_map_coords).length;

  const deck = asArray(player.deck)
    .map((c, idx) => parseCardEntry(c, idx, 'deck'))
    .filter((c): c is DeckCardInstance => c !== null);

  const relics = asArray(player.relics).map(extractIdFromItem).filter(Boolean);
  const potions = asArray(player.potions).map(extractIdFromItem).filter(Boolean);

  const floor = Math.max(
    asNumber(root.total_floor ?? root.floor ?? root.act_floor, 0),
    totalFloor,
    visitedCoordsCount,
    1,
  );

  // Check if the most recent map point has unpicked offered cards
  const offeredRewards: string[] = [];
  const pendingRewards = asArray(root.offered_card_rewards ?? root.pending_card_rewards);
  for (const r of pendingRewards) {
    const id = extractIdFromItem(r);
    if (id) offeredRewards.push(id);
  }

  return {
    source,
    sourceLabel,
    schemaVersion: asNumber(root.schema_version, 16),
    characterId,
    actId,
    actNumber,
    floor,
    ascension: asNumber(root.ascension ?? root.ascension_level, 0),
    currentHp: asNumber(player.current_hp ?? player.hp, 70),
    maxHp: Math.max(1, asNumber(player.max_hp, 80)),
    gold: asNumber(player.gold, 99),
    deck,
    relics,
    potions,
    offeredRewards,
    bossEncounterId,
    ancientId,
    mapHistory: points,
    liveCombat: null,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Parses companion mod spire_coach_live.json telemetry into LiveCombatState + run overrides.
 */
export function parseLiveTelemetry(raw: unknown): {
  liveCombat: LiveCombatState | null;
  offeredRewards: string[];
  overrides: Partial<RunState>;
} {
  const root = asRecord(raw);
  if (!root) return { liveCombat: null, offeredRewards: [], overrides: {} };

  const overrides: Partial<RunState> = {};
  const charId = normalizeSts2Id(asString(root.character));
  if (charId) overrides.characterId = charId;
  if (typeof root.floor === 'number') overrides.floor = root.floor;
  if (typeof root.ascension_level === 'number') overrides.ascension = root.ascension_level;
  if (typeof root.current_hp === 'number') overrides.currentHp = root.current_hp;
  if (typeof root.max_hp === 'number') overrides.maxHp = root.max_hp;
  if (typeof root.gold === 'number') overrides.gold = root.gold;
  if (typeof root.act_index === 'number') overrides.actNumber = root.act_index + 1;

  const offeredRewards = asArray(root.offered_card_rewards)
    .map(extractIdFromItem)
    .filter(Boolean);

  const combatObj = asRecord(root.combat);
  if (!combatObj || root.in_combat === false) {
    return { liveCombat: null, offeredRewards, overrides };
  }

  const enemies: LiveEnemyState[] = asArray(combatObj.enemies)
    .map((e, idx): LiveEnemyState | null => {
      const rec = asRecord(e);
      if (!rec) return null;
      const id = normalizeSts2Id(asString(rec.id)) || `ENEMY_${idx + 1}`;
      return {
        id,
        name: asString(rec.name) || id,
        currentHp: asNumber(rec.current_hp, 0),
        maxHp: asNumber(rec.max_hp, 0),
        block: asNumber(rec.block, 0),
        intentType: asString(rec.intent_type, 'Attack'),
        intentDamage: asNumber(rec.intent_damage, 0),
        intentHits: Math.max(1, asNumber(rec.intent_hits, 1)),
        intentBlock: asNumber(rec.intent_block, 0),
        powers: parsePowers(rec.powers),
      };
    })
    .filter((e): e is LiveEnemyState => e !== null);

  const liveCombat: LiveCombatState = {
    active: true,
    roundNumber: Math.max(1, asNumber(combatObj.round_number, 1)),
    energy: asNumber(combatObj.energy, 3),
    maxEnergy: Math.max(1, asNumber(combatObj.max_energy, 3)),
    stars: asNumber(combatObj.stars, 0),
    playerBlock: asNumber(combatObj.player_block, 0),
    playerPowers: parsePowers(combatObj.player_powers),
    hand: asArray(combatObj.hand)
      .map((c, i) => parseCardEntry(c, i, 'hand'))
      .filter((c): c is DeckCardInstance => c !== null),
    drawPile: asArray(combatObj.draw_pile)
      .map((c, i) => parseCardEntry(c, i, 'draw'))
      .filter((c): c is DeckCardInstance => c !== null),
    discardPile: asArray(combatObj.discard_pile)
      .map((c, i) => parseCardEntry(c, i, 'discard'))
      .filter((c): c is DeckCardInstance => c !== null),
    exhaustPile: asArray(combatObj.exhaust_pile)
      .map((c, i) => parseCardEntry(c, i, 'exhaust'))
      .filter((c): c is DeckCardInstance => c !== null),
    enemies,
  };

  return { liveCombat, offeredRewards, overrides };
}

/**
 * Merges live companion-mod telemetry into an existing RunState cleanly.
 */
export function mergeLiveTelemetry(baseRun: RunState, rawTelemetry: unknown): RunState {
  const { liveCombat, offeredRewards, overrides } = parseLiveTelemetry(rawTelemetry);
  return {
    ...baseRun,
    ...overrides,
    offeredRewards: offeredRewards.length > 0 ? offeredRewards : baseRun.offeredRewards,
    liveCombat: liveCombat ?? baseRun.liveCombat ?? null,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Parses an STS2 history/*.run file where players[].character, win, was_abandoned,
 * killed_by_encounter, map_point_history, and players[].deck are recorded.
 */
export function parseHistoryRun(raw: unknown, fileName = 'run.run', mtimeMs = Date.now()): RunHistoryRecord | null {
  const root = asRecord(raw);
  if (!root) return null;

  const players = asArray(root.players);
  const player = asRecord(players[0]) || root;

  const characterId =
    normalizeSts2Id(asString(player.character ?? player.character_id ?? root.character)) ||
    'IRONCLAD';

  const win = Boolean(root.win);
  const wasAbandoned = Boolean(root.was_abandoned);
  const killedRaw = asString(root.killed_by_encounter);
  const killedByEncounter = killedRaw ? normalizeSts2Id(killedRaw) : null;

  const deckCardIds = asArray(player.deck)
    .map((c) => {
      if (typeof c === 'string') return normalizeSts2Id(c);
      const rec = asRecord(c);
      return normalizeSts2Id(asString(rec?.id ?? rec?.card_id));
    })
    .filter(Boolean);

  const relicIds = asArray(player.relics).map(extractIdFromItem).filter(Boolean);

  const { points, totalFloor } = parseMapPointHistory(root.map_point_history);

  let cardsOfferedCount = 0;
  let cardsSkippedCount = 0;
  for (const pt of points) {
    if (pt.cardsOffered && pt.cardsOffered.length > 0) {
      cardsOfferedCount += 1;
      if (pt.skipped || !pt.cardPicked) {
        cardsSkippedCount += 1;
      }
    }
  }

  // Fallback for compact history summaries that store offer/skip counts directly
  if (cardsOfferedCount === 0 && typeof root.cards_offered_count === 'number') {
    cardsOfferedCount = root.cards_offered_count;
    cardsSkippedCount = asNumber(root.cards_skipped_count, 0);
  }

  const actsArr = asArray(root.acts);
  const mapHistoryActs = Array.isArray(root.map_point_history) && Array.isArray(root.map_point_history[0])
    ? (root.map_point_history as unknown[]).length
    : 0;

  const floorReached = Math.max(asNumber(root.floor_reached ?? root.total_floor, 0), totalFloor, 1);
  const actReached = Math.max(
    1,
    mapHistoryActs || actsArr.length || (floorReached > 32 ? 3 : floorReached > 16 ? 2 : 1),
  );

  const startSec = asNumber(root.start_time, 0);
  const timestampMs = startSec > 1_000_000_000 ? startSec * 1000 : mtimeMs;

  return {
    id: `${fileName}-${timestampMs}`,
    fileName,
    characterId,
    win,
    wasAbandoned,
    ascension: asNumber(root.ascension ?? root.ascension_level, 0),
    floorReached,
    deckSize: deckCardIds.length || asNumber(root.deck_size, 10),
    deckCardIds,
    relicIds,
    killedByEncounter: win ? null : killedByEncounter,
    cardsOfferedCount,
    cardsSkippedCount,
    timestampMs,
    actReached,
  };
}
