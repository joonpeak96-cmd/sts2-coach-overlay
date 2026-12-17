import {
  calculateBlockOutput,
  calculateSingleAttackDamage,
} from './combatMath';
import type { CodexCard } from '../types/codex';
import type { DeckCardInstance } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, normalizeSts2Id } from '../utils/formatText';

export interface SolverEnemyInput {
  id: string;
  name: string;
  hp: number;
  block: number;
  intentDamage: number;
  intentHits: number;
  strength: number;
  weak: boolean;
  vulnerable: boolean;
}

export interface SolverPlayerInput {
  hp: number;
  maxHp: number;
  block: number;
  energy: number;
  stars?: number;
  strength: number;
  dexterity: number;
  weak: boolean;
  vulnerable: boolean;
  frail: boolean;
}

export interface SolverStep {
  cardUid: string;
  cardId: string;
  cardName: string;
  cost: number;
  targetName: string | null;
  damageDealt: number;
  blockGained: number;
  effectNote: string;
}

export interface SolverLine {
  steps: SolverStep[];
  totalDamageDealt: number;
  totalBlockGained: number;
  incomingDamage: number;
  hpLoss: number;
  enemiesKilled: number;
  isLethal: boolean;
  energyLeft: number;
  score: number;
  summary: string;
}

export interface CombatSolveResult {
  bestLine: SolverLine;
  topLines: SolverLine[];
  statesExplored: number;
  solveTimeMs: number;
}

interface ParsedCardAction {
  uid: string;
  id: string;
  name: string;
  type: string;
  cost: number;
  starCost: number;
  isXCost: boolean;
  unplayable: boolean;
  damage: number;
  hits: number;
  block: number;
  aoe: boolean;
  energyGain: number;
  starGain: number;
  drawCards: number;
  hpLoss: number;
  gainStrength: number;
  gainDexterity: number;
  applyVulnerable: number;
  applyWeak: number;
  applyPoison: number;
  isPower: boolean;
}

function parseUpgradeDelta(raw: string | number | undefined): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return 0;
  const m = raw.match(/([+-]?\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

function extractCardAction(inst: DeckCardInstance, codex: CodexIndex): ParsedCardAction {
  const id = normalizeSts2Id(inst.id);
  const card: CodexCard | undefined = codex.getCard(id);
  const baseName = card?.name ?? formatDisplayName(id);
  const name = inst.upgraded ? `${baseName}+` : baseName;

  if (!card) {
    return {
      uid: inst.uid,
      id,
      name,
      type: 'Attack',
      cost: inst.costOverride ?? 1,
      starCost: 0,
      isXCost: false,
      unplayable: false,
      damage: 6,
      hits: 1,
      block: 0,
      aoe: false,
      energyGain: 0,
      starGain: 0,
      drawCards: 0,
      hpLoss: 0,
      gainStrength: 0,
      gainDexterity: 0,
      applyVulnerable: 0,
      applyWeak: 0,
      applyPoison: 0,
      isPower: false,
    };
  }

  const desc = (inst.upgraded && card.upgrade_description ? card.upgrade_description : card.description) || '';
  const descLower = desc.toLowerCase();
  const upg = inst.upgraded && card.upgrade ? card.upgrade : null;

  let cost = inst.costOverride ?? (card.cost ?? 0);
  if (upg) {
    for (const [k, v] of Object.entries(upg)) {
      if (k.toLowerCase() === 'cost') {
        const str = String(v).trim();
        if (str.startsWith('+') || str.startsWith('-')) {
          cost = Math.max(0, cost + parseUpgradeDelta(str));
        } else {
          cost = Math.max(0, parseInt(str, 10) || 0);
        }
      }
    }
  }

  let damage = card.damage ?? 0;
  let block = card.block ?? 0;
  let hits = Math.max(1, card.hit_count ?? 1);
  let drawCards = card.cards_draw ?? 0;
  let energyGain = card.energy_gain ?? 0;

  if (upg) {
    for (const [k, v] of Object.entries(upg)) {
      const kl = k.toLowerCase();
      if (kl === 'damage') damage += parseUpgradeDelta(v);
      else if (kl === 'block') block += parseUpgradeDelta(v);
      else if (kl === 'draw' || kl === 'cards') drawCards += parseUpgradeDelta(v);
      else if (kl === 'energy') energyGain += parseUpgradeDelta(v);
      else if (kl === 'hits' || kl === 'hit_count') hits += parseUpgradeDelta(v);
    }
  }

  // Fallback parse for cards whose description lists damage/block/buffs when structured fields are null
  if (damage === 0 && card.type === 'Attack') {
    const dm = desc.match(/deal\s+(\d+)\s+damage/i);
    if (dm) damage = parseInt(dm[1], 10);
  }
  if (block === 0) {
    const bm = desc.match(/gain\s+(\d+)\s+block/i);
    if (bm) block = parseInt(bm[1], 10);
  }
  if (energyGain === 0) {
    const em = desc.match(/gain\s+(\d+)\s+energy/i);
    if (em) energyGain = parseInt(em[1], 10);
  }
  if (drawCards === 0) {
    const drm = desc.match(/draw\s+(\d+)\s+card/i);
    if (drm) drawCards = parseInt(drm[1], 10);
  }

  const starMatch = desc.match(/gain\s+(\d+)\s+star/i);
  const starGain = starMatch ? parseInt(starMatch[1], 10) : 0;

  const strMatch = desc.match(/gain\s+(\d+)\s+strength/i);
  const gainStrength = strMatch ? parseInt(strMatch[1], 10) : 0;

  const dexMatch = desc.match(/gain\s+(\d+)\s+dexterity/i);
  const gainDexterity = dexMatch ? parseInt(dexMatch[1], 10) : 0;

  const vulnMatch = desc.match(/apply\s+(\d+)\s+vulnerable/i);
  const applyVulnerable = vulnMatch ? parseInt(vulnMatch[1], 10) : 0;

  const weakMatch = desc.match(/apply\s+(\d+)\s+weak/i);
  const applyWeak = weakMatch ? parseInt(weakMatch[1], 10) : 0;

  const poisonMatch = desc.match(/apply\s+(\d+)\s+poison/i);
  const applyPoison = poisonMatch ? parseInt(poisonMatch[1], 10) : 0;

  const unplayable =
    card.type === 'Curse' ||
    card.type === 'Status' ||
    card.cost === -2 ||
    /unplayable/i.test(descLower);

  const aoe =
    /all\s*enem/i.test(card.target || '') ||
    /all\s+enemies/i.test(descLower);

  return {
    uid: inst.uid,
    id,
    name,
    type: card.type,
    cost: Math.max(0, cost),
    starCost: Math.max(0, card.star_cost ?? 0),
    isXCost: Boolean(card.is_x_cost),
    unplayable,
    damage: Math.max(0, damage),
    hits: Math.max(1, hits),
    block: Math.max(0, block),
    aoe,
    energyGain,
    starGain,
    drawCards,
    hpLoss: Math.max(0, card.hp_loss ?? 0),
    gainStrength,
    gainDexterity,
    applyVulnerable,
    applyWeak,
    applyPoison,
    isPower: card.type === 'Power',
  };
}

interface SimEnemy {
  id: string;
  name: string;
  hp: number;
  block: number;
  intentDamage: number;
  intentHits: number;
  strength: number;
  weak: boolean;
  vulnerable: boolean;
  poison: number;
}

interface SimState {
  energy: number;
  stars: number;
  playerHp: number;
  playerBlock: number;
  playerStrength: number;
  playerDexterity: number;
  playerWeak: boolean;
  playerVulnerable: boolean;
  playerFrail: boolean;
  enemies: SimEnemy[];
  playedMask: number;
  steps: SolverStep[];
  totalDamageDealt: number;
  totalBlockGained: number;
  powerValue: number;
  drawValue: number;
}

function calcTotalIncoming(enemies: SimEnemy[], playerVulnerable: boolean): number {
  let sum = 0;
  for (const e of enemies) {
    if (e.hp <= 0) continue;
    const { totalDamage } = calculateSingleAttackDamage(
      e.intentDamage,
      e.intentHits,
      e.strength,
      e.weak,
      playerVulnerable,
    );
    sum += totalDamage;
  }
  return sum;
}

function evaluateState(state: SimState, maxHp: number, initialEnemyCount: number): {
  score: number;
  incomingDamage: number;
  hpLoss: number;
  enemiesKilled: number;
  isLethal: boolean;
} {
  const alive = state.enemies.filter((e) => e.hp > 0);
  const enemiesKilled = initialEnemyCount - alive.length;
  const isLethal = initialEnemyCount > 0 && alive.length === 0;

  const incomingDamage = isLethal ? 0 : calcTotalIncoming(state.enemies, state.playerVulnerable);
  const combatHpLoss = Math.max(0, incomingDamage - state.playerBlock);
  const selfHpLoss = Math.max(0, maxHp > 0 ? 0 : 0); // tracked directly in state.playerHp
  const remainingHp = Math.max(0, state.playerHp - combatHpLoss);
  const playerDies = remainingHp <= 0 && state.playerHp > 0;

  const hpRatio = maxHp > 0 ? state.playerHp / maxHp : 1;
  // Weight HP preservation higher when player HP is low
  const hpPenaltyWeight = hpRatio < 0.45 ? 4.4 : hpRatio < 0.7 ? 3.2 : 2.5;

  let score = 0;
  if (isLethal) score += 10000;
  if (playerDies) score -= 20000;

  score -= combatHpLoss * hpPenaltyWeight;
  score += enemiesKilled * 95;
  score += state.totalDamageDealt * 1.45;
  score += state.powerValue * 28;
  score += state.drawValue * 11;

  // Small reward for poison/debuffs left on surviving enemies
  for (const e of alive) {
    if (e.vulnerable) score += 6;
    if (e.weak) score += 10;
    if (e.poison > 0) score += e.poison * 2.4;
  }

  // Slight tie-breaker for preserving HP (discouraging unnecessary self-damage when not needed)
  score += remainingHp * 0.4 - selfHpLoss;

  return {
    score: Number(score.toFixed(2)),
    incomingDamage,
    hpLoss: combatHpLoss,
    enemiesKilled,
    isLethal,
  };
}

function applyCardToState(
  state: SimState,
  action: ParsedCardAction,
  cardIndex: number,
  targetIdx: number | null,
): SimState | null {
  const effectiveCost = action.isXCost ? state.energy : action.cost;
  if (effectiveCost > state.energy) return null;
  if (action.starCost > state.stars) return null;

  const xMult = action.isXCost ? state.energy : 1;
  const nextEnemies = state.enemies.map((e) => ({ ...e }));

  let damageDealt = 0;
  let blockGained = 0;
  const notes: string[] = [];

  if (action.block > 0) {
    const blk = calculateBlockOutput(action.block * (action.isXCost ? Math.max(1, xMult) : 1), state.playerDexterity, state.playerFrail);
    blockGained += blk;
    notes.push(`+${blk} Blk`);
  }

  const hitTargets =
    action.aoe
      ? nextEnemies.map((_, idx) => idx).filter((idx) => nextEnemies[idx].hp > 0)
      : targetIdx !== null && nextEnemies[targetIdx] && nextEnemies[targetIdx].hp > 0
        ? [targetIdx]
        : [];

  if (action.damage > 0 && hitTargets.length > 0) {
    const totalHits = action.isXCost ? Math.max(1, xMult) * action.hits : action.hits;
    for (const idx of hitTargets) {
      const target = nextEnemies[idx];
      const { totalDamage } = calculateSingleAttackDamage(
        action.damage,
        totalHits,
        state.playerStrength,
        state.playerWeak,
        target.vulnerable,
      );
      const blocked = Math.min(target.block, totalDamage);
      target.block -= blocked;
      const hpDmg = Math.min(target.hp, totalDamage - blocked);
      target.hp -= hpDmg;
      damageDealt += totalDamage;
    }
    notes.push(`${damageDealt} dmg`);
  }

  for (const idx of hitTargets) {
    const target = nextEnemies[idx];
    if (target.hp <= 0) continue;
    if (action.applyVulnerable > 0) {
      target.vulnerable = true;
      notes.push('Vuln');
    }
    if (action.applyWeak > 0) {
      target.weak = true;
      notes.push('Weak');
    }
    if (action.applyPoison > 0) {
      target.poison += action.applyPoison;
      notes.push(`+${action.applyPoison} Poison`);
    }
  }

  let nextStrength = state.playerStrength + action.gainStrength;
  let nextDex = state.playerDexterity + action.gainDexterity;
  if (action.gainStrength > 0) notes.push(`+${action.gainStrength} Str`);
  if (action.gainDexterity > 0) notes.push(`+${action.gainDexterity} Dex`);
  if (action.energyGain > 0) notes.push(`+${action.energyGain}E`);
  if (action.drawCards > 0) notes.push(`Draw ${action.drawCards}`);

  const nextHp = Math.max(1, state.playerHp - action.hpLoss);
  const nextPowerVal =
    state.powerValue +
    (action.isPower ? 1.2 : 0) +
    action.gainStrength * 0.6 +
    action.gainDexterity * 0.6;

  const targetName =
    action.aoe
      ? 'All Enemies'
      : targetIdx !== null && state.enemies[targetIdx]
        ? state.enemies[targetIdx].name
        : null;

  return {
    energy: state.energy - effectiveCost + action.energyGain,
    stars: state.stars - action.starCost + action.starGain,
    playerHp: nextHp,
    playerBlock: state.playerBlock + blockGained,
    playerStrength: nextStrength,
    playerDexterity: nextDex,
    playerWeak: state.playerWeak,
    playerVulnerable: state.playerVulnerable,
    playerFrail: state.playerFrail,
    enemies: nextEnemies,
    playedMask: state.playedMask | (1 << cardIndex),
    steps: [
      ...state.steps,
      {
        cardUid: action.uid,
        cardId: action.id,
        cardName: action.name,
        cost: effectiveCost,
        targetName,
        damageDealt,
        blockGained,
        effectNote: notes.join(', ') || action.type,
      },
    ],
    totalDamageDealt: state.totalDamageDealt + damageDealt,
    totalBlockGained: state.totalBlockGained + blockGained,
    powerValue: nextPowerVal,
    drawValue: state.drawValue + action.drawCards,
  };
}

function buildLineSummary(line: Omit<SolverLine, 'summary'>): string {
  if (line.steps.length === 0) {
    return line.hpLoss === 0 ? 'End Turn — already fully blocked.' : 'No playable cards available.';
  }
  const seq = line.steps.map((s) => s.cardName).join(' → ');
  if (line.isLethal) {
    return `LETHAL: ${seq} (${line.totalDamageDealt} dmg, 0 HP loss)`;
  }
  if (line.hpLoss === 0) {
    return `0 HP LOSS: ${seq} (${line.totalDamageDealt} dmg, +${line.totalBlockGained} Blk)`;
  }
  return `${seq} (${line.totalDamageDealt} dmg, +${line.totalBlockGained} Blk, ${line.hpLoss} HP loss)`;
}

/**
 * Runs a fast deterministic Beam Search over the current combat hand (typically < 5ms)
 * to discover exact Lethal lines, 0-HP-loss lines, and optimal buff/debuff play ordering.
 */
export function solveCombatTurn(
  hand: DeckCardInstance[],
  player: SolverPlayerInput,
  enemies: SolverEnemyInput[],
  codex: CodexIndex,
  options: { beamWidth?: number; maxDepth?: number } = {},
): CombatSolveResult {
  const startedAt = Date.now();
  const beamWidth = options.beamWidth ?? 28;
  const maxDepth = Math.min(options.maxDepth ?? 7, Math.min(hand.length, 12));

  const actions = hand.slice(0, 12).map((inst) => extractCardAction(inst, codex));

  const initialState: SimState = {
    energy: Math.max(0, player.energy),
    stars: Math.max(0, player.stars ?? 0),
    playerHp: Math.max(1, player.hp),
    playerBlock: Math.max(0, player.block),
    playerStrength: player.strength,
    playerDexterity: player.dexterity,
    playerWeak: player.weak,
    playerVulnerable: player.vulnerable,
    playerFrail: player.frail,
    enemies: enemies.map((e) => ({ ...e, poison: 0 })),
    playedMask: 0,
    steps: [],
    totalDamageDealt: 0,
    totalBlockGained: 0,
    powerValue: 0,
    drawValue: 0,
  };

  interface ScoredNode {
    state: SimState;
    evalRes: ReturnType<typeof evaluateState>;
  }

  const initialEval = evaluateState(initialState, player.maxHp, enemies.length);
  let frontier: ScoredNode[] = [{ state: initialState, evalRes: initialEval }];
  const allCandidates: ScoredNode[] = [{ state: initialState, evalRes: initialEval }];
  let statesExplored = 1;

  for (let depth = 0; depth < maxDepth; depth += 1) {
    const nextMap = new Map<string, ScoredNode>();

    for (const { state } of frontier) {
      // Stop expanding if all enemies are already dead
      if (state.enemies.length > 0 && state.enemies.every((e) => e.hp <= 0)) {
        continue;
      }

      const aliveIndices = state.enemies
        .map((e, idx) => (e.hp > 0 ? idx : -1))
        .filter((idx) => idx >= 0);

      // Symmetry pruning: never branch separately on identical unplayed card copies in the same step
      const triedActionSigs = new Set<string>();

      for (let i = 0; i < actions.length; i += 1) {
        if ((state.playedMask & (1 << i)) !== 0) continue;
        const act = actions[i];
        if (act.unplayable) continue;

        const actionSig = `${act.id}:${act.name}:${act.cost}`;
        if (triedActionSigs.has(actionSig)) continue;
        triedActionSigs.add(actionSig);

        const needsSingleTarget =
          !act.aoe && (act.damage > 0 || act.applyVulnerable > 0 || act.applyWeak > 0 || act.applyPoison > 0);
        const targets: Array<number | null> =
          needsSingleTarget && aliveIndices.length > 0 ? aliveIndices : [null];

        for (const tIdx of targets) {
          const next = applyCardToState(state, act, i, tIdx);
          if (!next) continue;
          statesExplored += 1;

          const nextEval = evaluateState(next, player.maxHp, enemies.length);
          const key = `${next.playedMask}|${next.energy}|${next.playerBlock}|${next.playerStrength}|${next.enemies
            .map((e) => `${e.hp}:${e.vulnerable ? 1 : 0}:${e.weak ? 1 : 0}`)
            .join(',')}`;

          const existing = nextMap.get(key);
          if (!existing || nextEval.score > existing.evalRes.score) {
            nextMap.set(key, { state: next, evalRes: nextEval });
          }
        }
      }
    }

    if (nextMap.size === 0) break;

    const ranked = Array.from(nextMap.values()).sort(
      (a, b) => b.evalRes.score - a.evalRes.score,
    );

    frontier = ranked.slice(0, beamWidth);
    allCandidates.push(...frontier);
  }

  // Convert candidates to ranked SolverLines and deduplicate by exact sequence signature
  const seenSeq = new Set<string>();
  const lines: SolverLine[] = [];

  for (const { state: st, evalRes } of allCandidates) {
    const sig = st.steps.map((s) => `${s.cardId}@${s.targetName ?? ''}`).join('>');
    if (seenSeq.has(sig)) continue;
    seenSeq.add(sig);

    const partial = {
      steps: st.steps,
      totalDamageDealt: st.totalDamageDealt,
      totalBlockGained: st.totalBlockGained,
      incomingDamage: evalRes.incomingDamage,
      hpLoss: evalRes.hpLoss,
      enemiesKilled: evalRes.enemiesKilled,
      isLethal: evalRes.isLethal,
      energyLeft: st.energy,
      score: evalRes.score,
    };

    lines.push({
      ...partial,
      summary: buildLineSummary(partial),
    });
  }

  lines.sort((a, b) => b.score - a.score);
  const topLines = lines.slice(0, 3);

  return {
    bestLine: topLines[0],
    topLines,
    statesExplored,
    solveTimeMs: Math.max(1, Date.now() - startedAt),
  };
}
