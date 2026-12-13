export interface CodexCharacter {
  id: string;
  name: string;
  color: string;
  description: string;
  starting_hp: number;
  starting_gold: number;
  max_energy: number;
  starting_relics: string[];
  starting_deck: string[];
}

export interface CodexAct {
  id: string;
  name: string;
  index: number;
  num_rooms: number;
  bosses: string[];
  ancients: string[];
  encounters: string[];
}

export interface CodexCard {
  id: string;
  name: string;
  description: string;
  upgrade_description: string | null;
  cost: number | null;
  is_x_cost: boolean;
  star_cost: number | null;
  is_x_star_cost: boolean;
  type: string;
  rarity: string;
  target: string;
  color: string;
  damage: number | null;
  block: number | null;
  hit_count: number | null;
  cards_draw: number | null;
  energy_gain: number | null;
  hp_loss: number | null;
  powers_applied: Array<{ power?: string; amount?: number } | string>;
  keywords: string[];
  tags: string[];
  upgrade: Record<string, string | number> | null;
  multiplayer_only: boolean;
}

export interface CodexRelic {
  id: string;
  name: string;
  description: string;
  flavor: string | null;
  rarity: string;
  pool: string;
  merchant_price: number | null;
  notes: string | null;
}

export interface CodexPotion {
  id: string;
  name: string;
  description: string;
  rarity: string;
  pool: string;
}

export interface CodexMonsterMove {
  id: string;
  name: string;
  intent: string;
  damage: {
    normal: number | null;
    ascension: number | null;
    hit_count: number | null;
  } | null;
  block: number | null;
  heal: number | null;
  powers: Array<{ power?: string; amount?: number } | string> | null;
}

export interface CodexMonsterInnatePower {
  power_id: string;
  amount: number | null;
  amount_ascension: number | null;
}

export interface CodexMonsterEncounterRef {
  encounter_id: string;
  encounter_name: string;
  room_type: string;
  act: string | null;
  is_weak: boolean;
}

export interface CodexMonster {
  id: string;
  name: string;
  type: string;
  min_hp: number | null;
  max_hp: number | null;
  min_hp_ascension: number | null;
  max_hp_ascension: number | null;
  innate_powers: CodexMonsterInnatePower[];
  moves: CodexMonsterMove[];
  attack_pattern: {
    type: string;
    initial_move: string | null;
    description: string;
  } | null;
  encounters: CodexMonsterEncounterRef[];
}

export interface CodexEncounter {
  id: string;
  name: string;
  room_type: string;
  is_weak: boolean;
  act: string | null;
  monsters: Array<{ id: string; name: string }>;
}

export interface CodexAncientPoolRelic {
  id: string;
  condition: string | null;
}

export interface CodexAncientPoolGroup {
  name: string;
  description: string | null;
  relics: CodexAncientPoolRelic[];
}

export interface CodexAncientPool {
  id: string;
  name: string;
  description: string;
  selection: string;
  pools: CodexAncientPoolGroup[];
  per_character_relics: Array<{ character?: string; relic?: string; id?: string }>;
}

export interface CodexEnchantment {
  id: string;
  name: string;
  description: string;
  extra_card_text: string | null;
  card_type: string | null;
  is_stackable: boolean;
}

export interface CodexScoreEntry {
  score: number;
  elo: number | null;
  picks: number;
  wins: number;
  win_rate: number;
}

export interface CodexEncounterCharStat {
  character: string;
  total: number;
  fatal: number;
  abandoned: number;
  avg_damage: number;
  avg_turns: number;
}

export interface CodexEncounterStat {
  encounter_id: string;
  act: number | null;
  room_type: string;
  total: number;
  fatal: number;
  abandoned: number;
  avg_damage: number;
  avg_turns: number;
  characters: CodexEncounterCharStat[];
}

export interface CodexSnapshot {
  syncedAt: string;
  source: string;
  counts: {
    characters: number;
    acts: number;
    cards: number;
    relics: number;
    potions: number;
    monsters: number;
    encounters: number;
    ancientPools: number;
    enchantments: number;
    encounterStats: number;
  };
  characters: CodexCharacter[];
  acts: CodexAct[];
  cards: CodexCard[];
  relics: CodexRelic[];
  potions: CodexPotion[];
  monsters: CodexMonster[];
  encounters: CodexEncounter[];
  ancientPools: CodexAncientPool[];
  enchantments: CodexEnchantment[];
  scores: {
    cards: Record<string, CodexScoreEntry>;
    relics: Record<string, CodexScoreEntry>;
    potions: Record<string, CodexScoreEntry>;
  };
  encounterStats: Record<string, CodexEncounterStat>;
}
