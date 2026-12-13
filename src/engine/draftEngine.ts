import type { CodexCard } from '../types/codex';
import type { DeckCardInstance, RunState } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, normalizeSts2Id } from '../utils/formatText';

export interface DeckPillar {
  key: 'frontload' | 'block' | 'scaling' | 'draw' | 'energyCurve' | 'deckLean';
  label: string;
  score: number; // 0-100
  status: 'strong' | 'solid' | 'thin' | 'critical';
  summary: string;
}

export interface DetectedArchetype {
  name: string;
  confidence: number; // 0-100
  matchedCards: string[];
  description: string;
}

export interface UpgradePriorityItem {
  card: DeckCardInstance;
  name: string;
  score: number;
  deltaSummary: string;
  reason: string;
}

export interface RemovalPriorityItem {
  card: DeckCardInstance;
  name: string;
  score: number;
  reason: string;
}

export interface DeckAnalysis {
  deckSize: number;
  avgCost: number;
  attackCount: number;
  skillCount: number;
  powerCount: number;
  curseOrStatusCount: number;
  basicCount: number;
  pillars: DeckPillar[];
  weakestPillar: DeckPillar;
  archetypes: DetectedArchetype[];
  upgradePriorities: UpgradePriorityItem[];
  removalPriorities: RemovalPriorityItem[];
}

export interface CardEvaluation {
  cardId: string;
  name: string;
  card: CodexCard | undefined;
  compositeScore: number; // 0-100
  codexScore: number;
  codexWinRate: number | null;
  codexPicks: number;
  needFitBonus: number;
  synergyBonus: number;
  actTimingBonus: number;
  duplicatePenalty: number;
  reasons: string[];
}

export interface DraftRecommendation {
  verdict: 'PICK' | 'SKIP';
  bestCardId: string | null;
  bestCardName: string | null;
  skipThreshold: number;
  marginVsSkip: number;
  headline: string;
  rationale: string;
  evaluations: CardEvaluation[];
}

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function pillarStatus(score: number): DeckPillar['status'] {
  if (score >= 74) return 'strong';
  if (score >= 54) return 'solid';
  if (score >= 36) return 'thin';
  return 'critical';
}

export function isBasicStrike(cardId: string): boolean {
  return /^STRIKE_/i.test(normalizeSts2Id(cardId));
}

export function isBasicDefend(cardId: string): boolean {
  return /^DEFEND_/i.test(normalizeSts2Id(cardId));
}

export function isScalingCard(card: CodexCard | undefined): boolean {
  if (!card) return false;
  if (card.type === 'Power') return true;
  const text = `${card.description} ${card.keywords.join(' ')}`.toLowerCase();
  return /strength|dexterity|focus|poison|doom|barricade|forging|forge|sovereign|double|multiplier|whenever|at the start of|every turn|stars|summon|osty|retain|claw/.test(
    text,
  );
}

export function isDrawCard(card: CodexCard | undefined): boolean {
  if (!card) return false;
  if ((card.cards_draw ?? 0) > 0) return true;
  return /draw \d+|seek|tutor|fetch|scry|put .* into your hand/i.test(card.description);
}

export function isBlockCard(card: CodexCard | undefined): boolean {
  if (!card) return false;
  if ((card.block ?? 0) > 0) return true;
  return /gain \d+ block|weak|intangible|buffer|plated armor|metallicize/i.test(card.description);
}

export function isEnergyCard(card: CodexCard | undefined): boolean {
  if (!card) return false;
  if ((card.energy_gain ?? 0) > 0) return true;
  return /gain \d+ energy|costs? 0|reduce .* cost|star/i.test(card.description);
}

export function isFrontloadCard(card: CodexCard | undefined): boolean {
  if (!card) return false;
  if (card.type !== 'Attack') return false;
  const dmg = (card.damage ?? 0) * Math.max(1, card.hit_count ?? 1);
  const cost = card.cost ?? 1;
  if (dmg >= 11) return true;
  if (cost === 0 && dmg >= 5) return true;
  if (cost === 1 && dmg >= 8) return true;
  return /vulnerable|aoe|all enemies/i.test(card.description);
}

interface ArchetypeRule {
  name: string;
  characters: string[];
  pattern: RegExp;
  description: string;
}

const ARCHETYPE_RULES: ArchetypeRule[] = [
  {
    name: 'Exhaust Engine',
    characters: ['IRONCLAD', 'NECROBINDER'],
    pattern: /exhaust|dark embrace|feel no pain|fiend fire|burning pact|corruption|true grit|second wind/i,
    description: 'Converts Exhaust triggers into Block, card draw, and deck thinning.',
  },
  {
    name: 'Strength & Multi-Hit',
    characters: ['IRONCLAD'],
    pattern: /strength|inflame|demon form|spot weakness|limit break|heavy blade|pummel|twin strike|sword boomerang|cascade/i,
    description: 'Scales Strength into multi-hit Attacks to close out Elites and Bosses fast.',
  },
  {
    name: 'Barricade / Block Slam',
    characters: ['IRONCLAD'],
    pattern: /barricade|body slam|impervious|entrench|juggernaut|demonic shield|unmovable|shrug it off/i,
    description: 'Stacks persistent Block and turns defense directly into lethal damage.',
  },
  {
    name: 'Shiv & Attack Tempo',
    characters: ['SILENT'],
    pattern: /shiv|blade dance|accuracy|infinite blades|cloak and dagger|finisher|blade symphony|knife trap|fan of knives/i,
    description: 'Generates high-frequency 0-cost Shivs amplified by Accuracy and attack synergies.',
  },
  {
    name: 'Poison Attrition',
    characters: ['SILENT'],
    pattern: /poison|deadly poison|bouncing flask|noxious fumes|catalyst|envenom|accelerant|bubble/i,
    description: 'Compounds Poison stacks while prioritizing Block and Weak mitigation.',
  },
  {
    name: 'Discard & Cycle',
    characters: ['SILENT'],
    pattern: /discard|acrobatics|calculated gamble|prepared|tactician|reflex|tools of the trade|sneaky|sly|dagger throw/i,
    description: 'Cycles rapidly through the deck to trigger discard payoffs and replay key turns.',
  },
  {
    name: 'Osty Summon & Soul',
    characters: ['NECROBINDER'],
    pattern: /summon|osty|bodyguard|unleash|legion|bone|soul|reaper|necro|grave|spirit/i,
    description: 'Feeds Osty HP/summons to absorb hits and unleash high-efficiency minion strikes.',
  },
  {
    name: 'Doom & Debuff Control',
    characters: ['NECROBINDER'],
    pattern: /doom|debilitate|banshee|blight|curse|weak|vulnerable|end of days|death/i,
    description: 'Accumulates Doom thresholds for inevitable executions while stalling enemy turns.',
  },
  {
    name: 'Star Economy & Cosmic',
    characters: ['REGENT'],
    pattern: /star|venerate|alignment|constellation|big bang|black hole|astral|celestial|comet|glow|pale blue dot/i,
    description: 'Generates Star resources to power high-impact Cosmic skills and finishers.',
  },
  {
    name: 'Forge & Sovereign Blade',
    characters: ['REGENT'],
    pattern: /forge|sovereign|hammer|arsenal|smith|blade|guards|monarch|tyranny|conqueror/i,
    description: 'Repeatedly Forges and empowers Sovereign Blade for unstoppable scaling.',
  },
  {
    name: 'Orb & Focus Engine',
    characters: ['DEFECT'],
    pattern: /channel|lightning|frost|dark|plasma|focus|evoke|capacitor|defragment|biased cognition|glacier|coolheaded/i,
    description: 'Builds passive Orb generation and Focus scaling for balanced offense and Block.',
  },
  {
    name: 'Zero-Cost & Claw Cycle',
    characters: ['DEFECT'],
    pattern: /claw|all for one|scrape|ftl|beam cell|go for the eyes|rebound|hologram|0 energy/i,
    description: 'Chains 0-cost attacks with draw/recursion for explosive burst turns.',
  },
];

/**
 * Computes Act- and deck-size-scaled Skip Threshold for dynamic PICK vs. SKIP verdicts.
 */
export function calculateSkipThreshold(actNumber: number, deckSize: number, ascension = 0): number {
  const actBase = actNumber <= 1 ? 44 : actNumber === 2 ? 54 : 62;

  let sizeAdjust = 0;
  if (deckSize <= 14) {
    sizeAdjust = -4;
  } else if (deckSize > 18) {
    sizeAdjust = Math.min(20, (deckSize - 18) * 1.5);
  }

  const ascAdjust = Math.min(5, Math.max(0, ascension) * 0.5);
  return clamp(actBase + sizeAdjust + ascAdjust, 36, 84);
}

/**
 * Full 6-pillar deck health audit, archetype detection, Smith upgrade ranking, and Shop removal ranking.
 */
export function analyzeDeck(run: RunState, codex: CodexIndex): DeckAnalysis {
  const deck = run.deck;
  const deckSize = deck.length;

  let attackCount = 0;
  let skillCount = 0;
  let powerCount = 0;
  let curseOrStatusCount = 0;
  let basicCount = 0;

  let costSum = 0;
  let costedCards = 0;
  let highCostCards = 0;
  let energyGenCount = 0;
  let frontloadPoints = 0;
  let blockPoints = 0;
  let scalingPoints = 0;
  let drawPoints = 0;

  const cardFrequency = new Map<string, number>();

  for (const inst of deck) {
    const id = normalizeSts2Id(inst.id);
    cardFrequency.set(id, (cardFrequency.get(id) ?? 0) + 1);
    const card = codex.getCard(id);

    if (isBasicStrike(id) || isBasicDefend(id)) {
      basicCount += 1;
    }

    if (!card) continue;

    if (card.type === 'Attack') attackCount += 1;
    else if (card.type === 'Skill') skillCount += 1;
    else if (card.type === 'Power') powerCount += 1;
    else if (card.type === 'Curse' || card.type === 'Status') curseOrStatusCount += 1;

    const effectiveCost = inst.costOverride ?? card.cost;
    if (typeof effectiveCost === 'number' && effectiveCost >= 0) {
      costSum += effectiveCost;
      costedCards += 1;
      if (effectiveCost >= 2) highCostCards += 1;
    }

    if (isEnergyCard(card)) energyGenCount += 1;

    // Frontload scoring
    if (isFrontloadCard(card) && !isBasicStrike(id)) {
      const baseDmg = (card.damage ?? 8) * Math.max(1, card.hit_count ?? 1);
      frontloadPoints += baseDmg >= 14 ? 18 : 13;
      if (inst.upgraded) frontloadPoints += 3;
    } else if (card.type === 'Attack' && !isBasicStrike(id)) {
      frontloadPoints += 8;
    }

    // Block scoring
    if (isBlockCard(card)) {
      if (isBasicDefend(id)) {
        blockPoints += inst.upgraded ? 6 : 4;
      } else {
        const blk = card.block ?? 7;
        blockPoints += blk >= 11 ? 18 : 13;
        if (inst.upgraded) blockPoints += 3;
      }
    }

    // Scaling scoring
    if (isScalingCard(card)) {
      scalingPoints += card.type === 'Power' ? 22 : 14;
      if (inst.upgraded) scalingPoints += 3;
    }

    // Draw / manipulation scoring
    if (isDrawCard(card)) {
      drawPoints += 18 + (card.cards_draw ?? 1) * 4;
    }
  }

  const avgCost = costedCards > 0 ? Number((costSum / costedCards).toFixed(2)) : 1.0;

  // Normalize pillars with deck-size dilution awareness
  const dilutionFactor = deckSize > 24 ? Math.max(0.68, 1 - (deckSize - 24) * 0.025) : 1;

  const frontloadScore = clamp(frontloadPoints * dilutionFactor + (run.actNumber === 1 ? 8 : 0));
  const blockScore = clamp(blockPoints * dilutionFactor);
  const scalingScore = clamp(scalingPoints * dilutionFactor + (run.relics.length >= 4 ? 8 : 0));
  const drawScore = clamp(drawPoints * dilutionFactor + (deckSize <= 16 ? 18 : 0));

  // Energy curve: ideal avgCost ~0.95 - 1.25; penalize heavy clunk without energy/star generation
  const heavyRatio = deckSize > 0 ? highCostCards / deckSize : 0;
  const energyBalance =
    82 -
    Math.abs(avgCost - 1.08) * 32 -
    Math.max(0, heavyRatio - 0.25) * 65 +
    Math.min(18, energyGenCount * 7);
  const energyCurveScore = clamp(energyBalance);

  // Deck Lean: ideal size scales slightly by Act (Act 1: 12-18, Act 2: 16-24, Act 3: 18-28)
  const targetMax = run.actNumber <= 1 ? 18 : run.actNumber === 2 ? 24 : 28;
  const overSizePenalty = Math.max(0, deckSize - targetMax) * 4.5;
  const basicRatio = deckSize > 0 ? basicCount / deckSize : 0;
  const bloatPenalty = Math.max(0, basicRatio - 0.35) * 45 + curseOrStatusCount * 14;
  const deckLeanScore = clamp(92 - overSizePenalty - bloatPenalty);

  const pillars: DeckPillar[] = [
    {
      key: 'frontload',
      label: 'Frontload',
      score: frontloadScore,
      status: pillarStatus(frontloadScore),
      summary:
        frontloadScore >= 65
          ? 'Strong burst damage to clear Act Elites cleanly.'
          : 'Needs high-impact Attacks to avoid taking chip damage in hallway/Elite fights.',
    },
    {
      key: 'block',
      label: 'Block',
      score: blockScore,
      status: pillarStatus(blockScore),
      summary:
        blockScore >= 65
          ? 'Reliable mitigation density against multi-hit turns.'
          : 'Defensive density is thin; prioritize premium Block or Weak sources.',
    },
    {
      key: 'scaling',
      label: 'Scaling',
      score: scalingScore,
      status: pillarStatus(scalingScore),
      summary:
        scalingScore >= 65
          ? 'Solid Boss-fight scaling online.'
          : 'Lacks long-fight scaling for Act 2/3 Bosses; hunt key Powers or multipliers.',
    },
    {
      key: 'draw',
      label: 'Draw & Cycle',
      score: drawScore,
      status: pillarStatus(drawScore),
      summary:
        drawScore >= 65
          ? 'Consistent hand turnover to hit answers on time.'
          : 'Low card draw; deck risks bricking key turns against Boss patterns.',
    },
    {
      key: 'energyCurve',
      label: 'Energy Curve',
      score: energyCurveScore,
      status: pillarStatus(energyCurveScore),
      summary:
        energyCurveScore >= 65
          ? `Smooth curve (avg ${avgCost} cost) with playable turns.`
          : `Heavy cost curve (avg ${avgCost}); add 0-cost/Energy/Star generation or skip 2+ cost clunk.`,
    },
    {
      key: 'deckLean',
      label: 'Deck Lean',
      score: deckLeanScore,
      status: pillarStatus(deckLeanScore),
      summary:
        deckLeanScore >= 65
          ? `Focused ${deckSize}-card list (${basicCount} basics).`
          : `Deck bloat detected (${deckSize} cards, ${basicCount} basics, ${curseOrStatusCount} curses); tighten picks & remove basics.`,
    },
  ];

  const weakestPillar = [...pillars].sort((a, b) => a.score - b.score)[0];

  // Archetype Detection
  const archetypes: DetectedArchetype[] = [];
  for (const rule of ARCHETYPE_RULES) {
    if (!rule.characters.includes(normalizeSts2Id(run.characterId))) continue;
    const matched = new Set<string>();
    for (const inst of deck) {
      const card = codex.getCard(inst.id);
      if (!card) continue;
      const hay = `${card.name} ${card.description} ${card.keywords.join(' ')} ${card.tags.join(' ')}`;
      if (rule.pattern.test(hay)) {
        matched.add(card.name);
      }
    }
    if (matched.size >= 2) {
      const confidence = clamp(24 + matched.size * 16, 35, 96);
      archetypes.push({
        name: rule.name,
        confidence,
        matchedCards: Array.from(matched).slice(0, 6),
        description: rule.description,
      });
    }
  }
  archetypes.sort((a, b) => b.confidence - a.confidence);

  // Campfire Smith Upgrade Priorities (deduplicated by card ID)
  const seenUpgradeIds = new Set<string>();
  const upgradePriorities: UpgradePriorityItem[] = [];

  for (const inst of deck) {
    if (inst.upgraded) continue;
    const id = normalizeSts2Id(inst.id);
    if (seenUpgradeIds.has(id)) continue;
    seenUpgradeIds.add(id);

    const card = codex.getCard(id);
    if (!card || card.type === 'Curse' || card.type === 'Status') continue;

    const codexScore = codex.getCardScore(id)?.score ?? 45;
    let score = codexScore * 0.48 + 20;
    const deltas: string[] = [];

    const formatUpgradeKey = (rawKey: string): string => {
      const cleaned = rawKey
        .replace(/Power$/i, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/_/g, ' ')
        .trim();
      const lower = cleaned.toLowerCase();
      if (lower === 'cards' || lower === 'draw') return 'Draw';
      if (lower === 'damageback' || lower === 'damage back') return 'Counter Dmg';
      if (lower === 'hp' || lower === 'hploss') return 'HP';
      return cleaned
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
    };

    if (card.upgrade) {
      for (const [k, v] of Object.entries(card.upgrade)) {
        const keyLower = k.toLowerCase();
        const label = formatUpgradeKey(k);
        if (keyLower.includes('cost')) {
          score += 24;
          deltas.push(`Cost ${v}`);
        } else if (keyLower.includes('draw') || keyLower.includes('cards') || keyLower.includes('energy') || keyLower.includes('star')) {
          score += 18;
          deltas.push(`${label} ${v}`);
        } else if (keyLower.includes('damage') || keyLower.includes('block')) {
          const mag = Math.abs(parseInt(String(v), 10) || 3);
          score += Math.min(18, mag * 2.5);
          deltas.push(`${label} ${v}`);
        } else {
          score += 10;
          deltas.push(`${label} ${v}`);
        }
      }
    }

    if (card.type === 'Power') score += 10;
    if (card.rarity === 'Rare') score += 8;
    if (card.rarity === 'Uncommon') score += 4;
    if (isBasicStrike(id)) score -= 35;
    if (isBasicDefend(id)) score -= 30;
    if (id === 'BASH' || id === 'NEUTRALIZE' || id === 'FALLING_STAR' || id === 'UNLEASH') {
      score += 12;
    }

    const deltaSummary =
      deltas.length > 0
        ? deltas.join(', ')
        : card.upgrade_description
          ? 'Improved effect text'
          : 'Numeric stat upgrade';

    const reason =
      deltas.some((d) => d.toLowerCase().includes('cost'))
        ? 'Energy cost reduction immediately smooths every draw cycle.'
        : card.type === 'Power'
          ? 'Permanent combat scaling upgraded for every turn of Boss fights.'
          : isBasicStrike(id) || isBasicDefend(id)
            ? 'Low priority basic card — save Smith for impact cards.'
            : 'High impact upgrade per draw in your current Act.';

    upgradePriorities.push({
      card: inst,
      name: card.name,
      score: clamp(score, 5, 99),
      deltaSummary,
      reason,
    });
  }
  upgradePriorities.sort((a, b) => b.score - a.score);

  // Shop Removal Priorities (deduplicated by card ID)
  const seenRemovalIds = new Set<string>();
  const removalPriorities: RemovalPriorityItem[] = [];
  const strikeHeavy = attackCount >= skillCount;

  for (const inst of deck) {
    const id = normalizeSts2Id(inst.id);
    if (seenRemovalIds.has(id)) continue;
    seenRemovalIds.add(id);

    const card = codex.getCard(id);
    const name = card?.name ?? formatDisplayName(id);
    const codexScore = codex.getCardScore(id)?.score ?? 40;

    let score = 15;
    let reason = 'Keep — contributes useful output to your deck.';

    if (card?.type === 'Curse') {
      score = 98;
      reason = 'Dead draw Curse — highest priority removal at every Shop.';
    } else if (isBasicStrike(id)) {
      score = strikeHeavy ? 88 : 78;
      if (inst.upgraded) score -= 12;
      reason = strikeHeavy
        ? 'Basic Strike dilutes draws now that stronger Attacks are online.'
        : 'Basic Strike scales poorly past Act 1; trim to improve consistency.';
    } else if (isBasicDefend(id)) {
      score = strikeHeavy ? 72 : 84;
      if (inst.upgraded) score -= 12;
      reason = 'Basic Defend loses value against Act 2/3 multi-hits; cut once better Block is drafted.';
    } else if (card?.rarity === 'Common' && codexScore < 35 && run.actNumber >= 2) {
      score = 55;
      reason = `Low-impact Common (Codex ${codexScore}) losing relevance in Act ${run.actNumber}.`;
    } else {
      continue;
    }

    removalPriorities.push({
      card: inst,
      name: inst.upgraded ? `${name}+` : name,
      score: clamp(score),
      reason,
    });
  }
  removalPriorities.sort((a, b) => b.score - a.score);

  return {
    deckSize,
    avgCost,
    attackCount,
    skillCount,
    powerCount,
    curseOrStatusCount,
    basicCount,
    pillars,
    weakestPillar,
    archetypes: archetypes.slice(0, 3),
    upgradePriorities: upgradePriorities.slice(0, 6),
    removalPriorities: removalPriorities.slice(0, 5),
  };
}

/**
 * Evaluates up to 3 offered reward cards against current RunState + Codex empirical metrics
 * and produces a dynamic PICK vs. SKIP recommendation.
 */
export function evaluateDraftRewards(
  offeredCardIds: string[],
  run: RunState,
  codex: CodexIndex,
  precomputedAnalysis?: DeckAnalysis,
): DraftRecommendation {
  const analysis = precomputedAnalysis ?? analyzeDeck(run, codex);
  const skipThreshold = calculateSkipThreshold(run.actNumber, analysis.deckSize, run.ascension);
  const activeArchetypeNames = analysis.archetypes.map((a) => a.name);

  const deckCopies = new Map<string, number>();
  for (const c of run.deck) {
    const id = normalizeSts2Id(c.id);
    deckCopies.set(id, (deckCopies.get(id) ?? 0) + 1);
  }

  const pillarByKey = new Map(analysis.pillars.map((p) => [p.key, p]));

  const evaluations: CardEvaluation[] = offeredCardIds
    .map((rawId) => normalizeSts2Id(rawId))
    .filter(Boolean)
    .map((cardId) => {
      const card = codex.getCard(cardId);
      const scoreEntry = codex.getCardScore(cardId);
      const codexScore = scoreEntry?.score ?? 48;
      const codexWinRate = scoreEntry?.win_rate ?? null;
      const codexPicks = scoreEntry?.picks ?? 0;

      const reasons: string[] = [];
      if (scoreEntry) {
        reasons.push(`Codex Score ${codexScore}/100 (${scoreEntry.win_rate.toFixed(1)}% WR across ${scoreEntry.picks.toLocaleString()} picks)`);
      }

      // 1. Deck Need Fit Bonus (-10 to +22)
      let needFitBonus = 0;
      const frontPillar = pillarByKey.get('frontload')!.score;
      const blockPillar = pillarByKey.get('block')!.score;
      const scalePillar = pillarByKey.get('scaling')!.score;
      const drawPillar = pillarByKey.get('draw')!.score;
      const energyPillar = pillarByKey.get('energyCurve')!.score;

      if (isFrontloadCard(card) && frontPillar < 58) {
        const gain = frontPillar < 38 ? 14 : 9;
        needFitBonus += gain;
        reasons.push(`Fills Frontload gap (+${gain})`);
      }
      if (isBlockCard(card) && blockPillar < 58) {
        const gain = blockPillar < 38 ? 14 : 9;
        needFitBonus += gain;
        reasons.push(`Shore up thin Block (+${gain})`);
      }
      if (isScalingCard(card) && scalePillar < 60) {
        const gain = run.actNumber >= 2 ? 15 : 10;
        needFitBonus += gain;
        reasons.push(`Adds needed Boss Scaling (+${gain})`);
      }
      if (isDrawCard(card) && drawPillar < 60) {
        needFitBonus += 10;
        reasons.push('Boosts Draw consistency (+10)');
      }
      if (isEnergyCard(card) && energyPillar < 62) {
        needFitBonus += 10;
        reasons.push('Smooths Energy/Star curve (+10)');
      }

      // Heavy card clunk penalty when Energy Curve is weak
      if (card && typeof card.cost === 'number' && card.cost >= 2 && energyPillar < 50 && !isEnergyCard(card)) {
        needFitBonus -= 7;
        reasons.push('2+ cost strains current Energy curve (-7)');
      }

      // 2. Archetype Synergy Bonus (0 to +12)
      let synergyBonus = 0;
      if (card && activeArchetypeNames.length > 0) {
        const hay = `${card.name} ${card.description} ${card.keywords.join(' ')} ${card.tags.join(' ')}`;
        for (const rule of ARCHETYPE_RULES) {
          if (activeArchetypeNames.includes(rule.name) && rule.pattern.test(hay)) {
            synergyBonus = Math.min(12, synergyBonus + 9);
            reasons.push(`Synergizes with ${rule.name} (+9)`);
            break;
          }
        }
      }

      // 3. Act Timing Bonus (-8 to +8)
      let actTimingBonus = 0;
      if (card) {
        if (run.actNumber === 1 && isFrontloadCard(card)) {
          actTimingBonus += 6;
          reasons.push('Act 1 Elite frontload timing (+6)');
        } else if (run.actNumber >= 2 && card.rarity === 'Common' && card.type === 'Attack' && !isScalingCard(card) && !isDrawCard(card)) {
          actTimingBonus -= 7;
          reasons.push(`Act ${run.actNumber} penalizes non-scaling Common Attacks (-7)`);
        } else if (run.actNumber >= 2 && (isScalingCard(card) || isDrawCard(card))) {
          actTimingBonus += 5;
        }
      }

      // 4. Duplicate / Dilution Penalty
      const existingCopies = deckCopies.get(cardId) ?? 0;
      let duplicatePenalty = 0;
      if (existingCopies > 0 && card) {
        if (card.type === 'Power') {
          duplicatePenalty = Math.min(18, existingCopies * 9);
          reasons.push(`Already own ${existingCopies}x Power (-${duplicatePenalty})`);
        } else if (existingCopies >= 2 && !/claw|anger|pressure/i.test(card.name)) {
          duplicatePenalty = Math.min(14, (existingCopies - 1) * 7);
          reasons.push(`Diminishing returns on copy #${existingCopies + 1} (-${duplicatePenalty})`);
        }
      }

      // Blend Codex baseline (68% weight) + contextual adjustments
      const rawComposite =
        codexScore * 0.68 +
        18 +
        needFitBonus +
        synergyBonus +
        actTimingBonus -
        duplicatePenalty;

      return {
        cardId,
        name: card?.name ?? formatDisplayName(cardId),
        card,
        compositeScore: clamp(rawComposite, 0, 100),
        codexScore,
        codexWinRate,
        codexPicks,
        needFitBonus,
        synergyBonus,
        actTimingBonus,
        duplicatePenalty,
        reasons,
      };
    });

  evaluations.sort((a, b) => b.compositeScore - a.compositeScore);

  const best = evaluations[0];
  if (!best) {
    return {
      verdict: 'SKIP',
      bestCardId: null,
      bestCardName: null,
      skipThreshold,
      marginVsSkip: -skipThreshold,
      headline: 'Select up to 3 reward cards to compare',
      rationale: `Skip Threshold is ${skipThreshold} for Act ${run.actNumber} (${analysis.deckSize}-card deck).`,
      evaluations: [],
    };
  }

  const marginVsSkip = best.compositeScore - skipThreshold;
  const shouldPick = best.compositeScore >= skipThreshold;

  const runnerUp = evaluations[1];
  const runnerUpText = runnerUp
    ? ` (+${best.compositeScore - runnerUp.compositeScore} over ${runnerUp.name})`
    : '';

  return {
    verdict: shouldPick ? 'PICK' : 'SKIP',
    bestCardId: shouldPick ? best.cardId : null,
    bestCardName: shouldPick ? best.name : null,
    skipThreshold,
    marginVsSkip,
    headline: shouldPick
      ? `PICK ${best.name} (${best.compositeScore}/100)`
      : `SKIP REWARD (Best: ${best.name} at ${best.compositeScore} < ${skipThreshold})`,
    rationale: shouldPick
      ? `${best.name} clears your Act ${run.actNumber} Skip Threshold of ${skipThreshold} by +${marginVsSkip}${runnerUpText}.`
      : `Your ${analysis.deckSize}-card Act ${run.actNumber} deck sets the Skip Threshold at ${skipThreshold}. Adding ${best.name} (${best.compositeScore}) dilutes draws more than it improves your weakest pillar (${analysis.weakestPillar.label}).`,
    evaluations,
  };
}
