#!/usr/bin/env node
/**
 * Syncs live Slay the Spire 2 game data and empirical run metrics from https://spire-codex.com
 * and writes a normalized offline snapshot to src/data/codex-snapshot.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT, 'src', 'data', 'codex-snapshot.json');
const BASE_URL = process.env.SPIRE_CODEX_URL || 'https://spire-codex.com';

export function formatSts2Text(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw;

  // Handle prefixed numbers like "0[energy:1]" -> "0 Energy", "1[energy:1]" -> "1 Energy"
  text = text.replace(/(\d+)\s*\[energy:\d+\]/gi, '$1 Energy');
  // Standalone "[energy:2]" -> "2 Energy"
  text = text.replace(/\[energy:(\d+)\]/gi, '$1 Energy');
  // Star tokens: "0[star:1]" -> "0 Star", "[star:2]" -> "2 Star"
  text = text.replace(/(\d+)\s*\[star:\d+\]/gi, '$1 Star');
  text = text.replace(/\[star:(\d+)\]/gi, '$1 Star');

  // Strip STS2 / BBCode color & formatting tags while keeping inner text
  text = text.replace(/\[\/?(?:gold|blue|red|green|purple|orange|yellow|gray|grey|white|b|i|u|sine|jitter|rainbow|center|left|right|font_size(?:=[^\]]+)?|color(?:=[^\]]+)?)\]/gi, '');

  // Clean up redundant spaces while keeping intentional newlines
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n');

  return text.trim();
}

async function fetchJson(endpoint) {
  const url = `${BASE_URL}${endpoint}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'sts2-coach-overlay/1.0.0',
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

function normalizeScoreEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  return {
    score: typeof entry.score === 'number' ? entry.score : 0,
    elo: typeof entry.elo === 'number' ? Number(entry.elo.toFixed(1)) : null,
    picks: typeof entry.picks === 'number' ? entry.picks : 0,
    wins: typeof entry.wins === 'number' ? entry.wins : 0,
    win_rate: typeof entry.win_rate === 'number' ? Number(entry.win_rate.toFixed(1)) : 0,
  };
}

function normalizeScoreMap(rawMap) {
  const out = {};
  if (!rawMap || typeof rawMap !== 'object') return out;
  for (const [id, entry] of Object.entries(rawMap)) {
    const norm = normalizeScoreEntry(entry);
    if (norm) out[id] = norm;
  }
  return out;
}

export async function buildCodexSnapshot() {
  console.log(`Fetching live Spire Codex data from ${BASE_URL}...`);
  const [
    charactersRaw,
    actsRaw,
    cardsRaw,
    relicsRaw,
    potionsRaw,
    monstersRaw,
    encountersRaw,
    ancientPoolsRaw,
    enchantmentsRaw,
    cardScoresRaw,
    relicScoresRaw,
    potionScoresRaw,
    encounterStatsRaw,
  ] = await Promise.all([
    fetchJson('/api/characters'),
    fetchJson('/api/acts'),
    fetchJson('/api/cards'),
    fetchJson('/api/relics'),
    fetchJson('/api/potions'),
    fetchJson('/api/monsters'),
    fetchJson('/api/encounters'),
    fetchJson('/api/ancient-pools'),
    fetchJson('/api/enchantments'),
    fetchJson('/api/runs/scores/cards'),
    fetchJson('/api/runs/scores/relics'),
    fetchJson('/api/runs/scores/potions'),
    fetchJson('/api/runs/encounter-stats?limit=150'),
  ]);

  const characters = charactersRaw.map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    description: formatSts2Text(c.description || ''),
    starting_hp: c.starting_hp ?? 75,
    starting_gold: c.starting_gold ?? 99,
    max_energy: c.max_energy ?? 3,
    starting_relics: Array.isArray(c.starting_relics) ? c.starting_relics : [],
    starting_deck: Array.isArray(c.starting_deck) ? c.starting_deck : [],
  }));

  const acts = actsRaw.map((a) => ({
    id: a.id,
    name: a.name,
    index: a.index ?? 0,
    num_rooms: a.num_rooms ?? 15,
    bosses: Array.isArray(a.bosses) ? a.bosses : [],
    ancients: Array.isArray(a.ancients) ? a.ancients : [],
    encounters: Array.isArray(a.encounters) ? a.encounters : [],
  }));

  const cards = cardsRaw.map((c) => ({
    id: c.id,
    name: c.name,
    description: formatSts2Text(c.description || ''),
    upgrade_description: c.upgrade_description ? formatSts2Text(c.upgrade_description) : null,
    cost: typeof c.cost === 'number' ? c.cost : null,
    is_x_cost: Boolean(c.is_x_cost),
    star_cost: typeof c.star_cost === 'number' ? c.star_cost : null,
    is_x_star_cost: Boolean(c.is_x_star_cost),
    type: c.type || 'Skill',
    rarity: c.rarity || 'Common',
    target: c.target || 'Self',
    color: (c.color || 'colorless').toLowerCase(),
    damage: typeof c.damage === 'number' ? c.damage : null,
    block: typeof c.block === 'number' ? c.block : null,
    hit_count: typeof c.hit_count === 'number' ? c.hit_count : null,
    cards_draw: typeof c.cards_draw === 'number' ? c.cards_draw : null,
    energy_gain: typeof c.energy_gain === 'number' ? c.energy_gain : null,
    hp_loss: typeof c.hp_loss === 'number' ? c.hp_loss : null,
    powers_applied: Array.isArray(c.powers_applied) ? c.powers_applied : [],
    keywords: Array.isArray(c.keywords) ? c.keywords : [],
    tags: Array.isArray(c.tags) ? c.tags : [],
    upgrade: c.upgrade && typeof c.upgrade === 'object' ? c.upgrade : null,
    multiplayer_only: Boolean(c.multiplayer_only),
  }));

  const relics = relicsRaw.map((r) => ({
    id: r.id,
    name: r.name,
    description: formatSts2Text(r.description || ''),
    flavor: r.flavor ? formatSts2Text(r.flavor) : null,
    rarity: r.rarity || 'Common',
    pool: (r.pool || 'shared').toLowerCase(),
    merchant_price: typeof r.merchant_price === 'number' ? r.merchant_price : null,
    notes: r.notes ? formatSts2Text(r.notes) : null,
  }));

  const potions = potionsRaw.map((p) => ({
    id: p.id,
    name: p.name,
    description: formatSts2Text(p.description || ''),
    rarity: p.rarity || 'Common',
    pool: (p.pool || 'shared').toLowerCase(),
  }));

  const monsters = monstersRaw.map((m) => ({
    id: m.id,
    name: m.name,
    type: m.type || 'Normal',
    min_hp: m.min_hp ?? null,
    max_hp: m.max_hp ?? null,
    min_hp_ascension: m.min_hp_ascension ?? null,
    max_hp_ascension: m.max_hp_ascension ?? null,
    innate_powers: Array.isArray(m.innate_powers)
      ? m.innate_powers.map((ip) => ({
          power_id: ip.power_id,
          amount: ip.amount ?? null,
          amount_ascension: ip.amount_ascension ?? null,
        }))
      : [],
    moves: Array.isArray(m.moves)
      ? m.moves.map((mv) => ({
          id: mv.id,
          name: mv.name,
          intent: mv.intent || 'Unknown',
          damage: mv.damage
            ? {
                normal: mv.damage.normal ?? null,
                ascension: mv.damage.ascension ?? null,
                hit_count: mv.damage.hit_count ?? null,
              }
            : null,
          block: mv.block ?? null,
          heal: mv.heal ?? null,
          powers: Array.isArray(mv.powers) ? mv.powers : null,
        }))
      : [],
    attack_pattern: m.attack_pattern
      ? {
          type: m.attack_pattern.type || 'unknown',
          initial_move: m.attack_pattern.initial_move || null,
          description: formatSts2Text(m.attack_pattern.description || ''),
        }
      : null,
    encounters: Array.isArray(m.encounters)
      ? m.encounters.map((enc) => ({
          encounter_id: enc.encounter_id,
          encounter_name: enc.encounter_name,
          room_type: enc.room_type,
          act: enc.act,
          is_weak: Boolean(enc.is_weak),
        }))
      : [],
  }));

  const encounters = encountersRaw.map((e) => ({
    id: e.id,
    name: e.name,
    room_type: e.room_type || 'Monster',
    is_weak: Boolean(e.is_weak),
    act: e.act || null,
    monsters: Array.isArray(e.monsters) ? e.monsters : [],
  }));

  const ancientPools = ancientPoolsRaw.map((a) => ({
    id: a.id,
    name: a.name,
    description: formatSts2Text(a.description || ''),
    selection: a.selection || '',
    pools: Array.isArray(a.pools)
      ? a.pools.map((p) => ({
          name: p.name,
          description: p.description ? formatSts2Text(p.description) : null,
          relics: Array.isArray(p.relics)
            ? p.relics.map((rel) => ({
                id: rel.id,
                condition: rel.condition ? formatSts2Text(rel.condition) : null,
              }))
            : [],
        }))
      : [],
    per_character_relics: Array.isArray(a.per_character_relics) ? a.per_character_relics : [],
  }));

  const enchantments = enchantmentsRaw.map((e) => ({
    id: e.id,
    name: e.name,
    description: formatSts2Text(e.description || ''),
    extra_card_text: e.extra_card_text ? formatSts2Text(e.extra_card_text) : null,
    card_type: e.card_type || null,
    is_stackable: Boolean(e.is_stackable),
  }));

  const encounterStatsList = Array.isArray(encounterStatsRaw?.encounters)
    ? encounterStatsRaw.encounters
    : [];

  const encounterStats = {};
  for (const es of encounterStatsList) {
    if (!es?.encounter_id) continue;
    encounterStats[es.encounter_id] = {
      encounter_id: es.encounter_id,
      act: es.act ?? null,
      room_type: es.room_type || 'monster',
      total: es.total ?? 0,
      fatal: es.fatal ?? 0,
      abandoned: es.abandoned ?? 0,
      avg_damage: es.avg_damage ?? 0,
      avg_turns: es.avg_turns ?? 0,
      characters: Array.isArray(es.characters)
        ? es.characters.map((ch) => ({
            character: ch.character,
            total: ch.total ?? 0,
            fatal: ch.fatal ?? 0,
            abandoned: ch.abandoned ?? 0,
            avg_damage: ch.avg_damage ?? 0,
            avg_turns: ch.avg_turns ?? 0,
          }))
        : [],
    };
  }

  return {
    syncedAt: new Date().toISOString(),
    source: BASE_URL,
    counts: {
      characters: characters.length,
      acts: acts.length,
      cards: cards.length,
      relics: relics.length,
      potions: potions.length,
      monsters: monsters.length,
      encounters: encounters.length,
      ancientPools: ancientPools.length,
      enchantments: enchantments.length,
      encounterStats: Object.keys(encounterStats).length,
    },
    characters,
    acts,
    cards,
    relics,
    potions,
    monsters,
    encounters,
    ancientPools,
    enchantments,
    scores: {
      cards: normalizeScoreMap(cardScoresRaw),
      relics: normalizeScoreMap(relicScoresRaw),
      potions: normalizeScoreMap(potionScoresRaw),
    },
    encounterStats,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  buildCodexSnapshot()
    .then((snapshot) => {
      fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
      fs.writeFileSync(OUTPUT_PATH, JSON.stringify(snapshot, null, 2), 'utf8');
      const sizeKb = (fs.statSync(OUTPUT_PATH).size / 1024).toFixed(1);
      console.log(`Wrote ${OUTPUT_PATH} (${sizeKb} KB)`);
      console.log('Counts:', JSON.stringify(snapshot.counts));
    })
    .catch((err) => {
      console.error('Codex sync failed:', err);
      process.exit(1);
    });
}
