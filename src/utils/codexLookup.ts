import type {
  CodexAct,
  CodexAncientPool,
  CodexCard,
  CodexCharacter,
  CodexEnchantment,
  CodexEncounter,
  CodexEncounterStat,
  CodexMonster,
  CodexPotion,
  CodexRelic,
  CodexScoreEntry,
  CodexSnapshot,
} from '../types/codex';
import { normalizeSts2Id } from './formatText';

export interface NormalizedCardSearchEntry {
  id: string;
  key: string;
  color: string;
  length: number;
}

export interface CodexIndex {
  snapshot: CodexSnapshot;
  charactersById: Map<string, CodexCharacter>;
  actsById: Map<string, CodexAct>;
  cardsById: Map<string, CodexCard>;
  cardsBySearchKey: Map<string, CodexCard[]>;
  cardSearchEntries: NormalizedCardSearchEntry[];
  relicsById: Map<string, CodexRelic>;
  potionsById: Map<string, CodexPotion>;
  monstersById: Map<string, CodexMonster>;
  encountersById: Map<string, CodexEncounter>;
  ancientsById: Map<string, CodexAncientPool>;
  enchantmentsById: Map<string, CodexEnchantment>;
  getCard: (rawId: string) => CodexCard | undefined;
  getRelic: (rawId: string) => CodexRelic | undefined;
  getPotion: (rawId: string) => CodexPotion | undefined;
  getEnchantment: (rawId: string) => CodexEnchantment | undefined;
  getCardScore: (rawId: string) => CodexScoreEntry | undefined;
  getRelicScore: (rawId: string) => CodexScoreEntry | undefined;
  getPotionScore: (rawId: string) => CodexScoreEntry | undefined;
  getEncounterStat: (rawId: string) => CodexEncounterStat | undefined;
}

export function createCodexIndex(snapshot: CodexSnapshot): CodexIndex {
  const charactersById = new Map<string, CodexCharacter>();
  const actsById = new Map<string, CodexAct>();
  const cardsById = new Map<string, CodexCard>();
  const cardsBySearchKey = new Map<string, CodexCard[]>();
  const cardSearchEntries: NormalizedCardSearchEntry[] = [];
  const relicsById = new Map<string, CodexRelic>();
  const potionsById = new Map<string, CodexPotion>();
  const monstersById = new Map<string, CodexMonster>();
  const encountersById = new Map<string, CodexEncounter>();
  const ancientsById = new Map<string, CodexAncientPool>();
  const enchantmentsById = new Map<string, CodexEnchantment>();

  for (const ch of snapshot.characters) charactersById.set(normalizeSts2Id(ch.id), ch);
  for (const act of snapshot.acts) actsById.set(normalizeSts2Id(act.id), act);
  for (const card of snapshot.cards) {
    cardsById.set(normalizeSts2Id(card.id), card);
    const key = card.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key) {
      const bucket = cardsBySearchKey.get(key);
      if (bucket) bucket.push(card);
      else cardsBySearchKey.set(key, [card]);
      cardSearchEntries.push({
        id: card.id,
        key,
        color: card.color,
        length: key.length,
      });
    }
  }
  for (const relic of snapshot.relics) relicsById.set(normalizeSts2Id(relic.id), relic);
  for (const potion of snapshot.potions) potionsById.set(normalizeSts2Id(potion.id), potion);
  for (const monster of snapshot.monsters) monstersById.set(normalizeSts2Id(monster.id), monster);
  for (const enc of snapshot.encounters) encountersById.set(normalizeSts2Id(enc.id), enc);
  for (const anc of snapshot.ancientPools) ancientsById.set(normalizeSts2Id(anc.id), anc);
  for (const ench of snapshot.enchantments) enchantmentsById.set(normalizeSts2Id(ench.id), ench);

  return {
    snapshot,
    charactersById,
    actsById,
    cardsById,
    cardsBySearchKey,
    cardSearchEntries,
    relicsById,
    potionsById,
    monstersById,
    encountersById,
    ancientsById,
    enchantmentsById,
    getCard: (rawId) => cardsById.get(normalizeSts2Id(rawId)),
    getRelic: (rawId) => relicsById.get(normalizeSts2Id(rawId)),
    getPotion: (rawId) => potionsById.get(normalizeSts2Id(rawId)),
    getEnchantment: (rawId) => enchantmentsById.get(normalizeSts2Id(rawId)),
    getCardScore: (rawId) => snapshot.scores.cards[normalizeSts2Id(rawId)],
    getRelicScore: (rawId) => snapshot.scores.relics[normalizeSts2Id(rawId)],
    getPotionScore: (rawId) => snapshot.scores.potions[normalizeSts2Id(rawId)],
    getEncounterStat: (rawId) => snapshot.encounterStats[normalizeSts2Id(rawId)],
  };
}

export function characterColorKey(characterId: string): string {
  const norm = normalizeSts2Id(characterId);
  switch (norm) {
    case 'IRONCLAD':
      return 'ironclad';
    case 'SILENT':
      return 'silent';
    case 'NECROBINDER':
      return 'necrobinder';
    case 'REGENT':
      return 'regent';
    case 'DEFECT':
      return 'defect';
    default:
      return norm.toLowerCase();
  }
}

export function inferActNumber(actId: string): number {
  const norm = normalizeSts2Id(actId);
  if (norm === 'OVERGROWTH' || norm === 'UNDERDOCKS') return 1;
  if (norm === 'HIVE') return 2;
  if (norm === 'GLORY') return 3;
  return 1;
}
