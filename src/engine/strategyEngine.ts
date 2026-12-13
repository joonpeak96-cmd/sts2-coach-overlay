import type { CodexAncientPool, CodexMonster, CodexRelic } from '../types/codex';
import type { RunState } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, normalizeSts2Id } from '../utils/formatText';
import { analyzeDeck, type DeckAnalysis } from './draftEngine';

export interface CampfireAdvice {
  verdict: 'SMITH' | 'REST' | 'RELIC_ACTION';
  headline: string;
  healAmount: number;
  hpPercent: number;
  postRestHp: number;
  topUpgradeName: string | null;
  topUpgradeDelta: string | null;
  activeCampfireRelics: Array<{ id: string; name: string; effect: string }>;
  reasons: string[];
}

export interface ShopAdviceItem {
  category: 'Card Removal' | 'Key Relic' | 'Potion Insurance' | 'Card Purchase';
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  estimatedGold: string;
  affordable: boolean;
  action: string;
  rationale: string;
}

export interface ShopAdvice {
  gold: number;
  hasDiscountRelic: boolean;
  discountNote: string | null;
  items: ShopAdviceItem[];
}

export interface AncientRelicEvaluation {
  relicId: string;
  name: string;
  description: string;
  poolName: string;
  condition: string | null;
  codexScore: number;
  codexWinRate: number | null;
  contextualScore: number;
  verdictTag: 'TOP PICK' | 'SOLID' | 'SITUATIONAL' | 'RISKY';
  contextNote: string;
}

export interface AncientAdvice {
  ancient: CodexAncientPool;
  rankedOptions: AncientRelicEvaluation[];
  topRecommendation: AncientRelicEvaluation | null;
}

const CAMPFIRE_RELIC_EFFECTS: Record<string, string> = {
  REGAL_PILLOW: '+15 extra HP healed when Resting.',
  ETERNAL_FEATHER: 'Auto-heals per 5 cards in deck upon entering Rest Sites — strongly favors Smithing.',
  DREAM_CATCHER: 'Adds a card reward when Resting (reduces opportunity cost of Resting).',
  SHOVEL: 'Allows Digging for a random relic at Rest Sites.',
  GIRYA: 'Allows Lifting for +1 permanent Strength (up to 3 times).',
  MEAT_CLEAVER: 'Unlocks extra Rest Site cooking/healing utility.',
  VENERABLE_TEA_SET: 'Resting grants +2 Energy in the next combat.',
  PUMPKIN_CANDLE: 'Provides Rest Site synergy bonus.',
  STONE_HUMIDIFIER: 'Increases max HP / Rest efficiency.',
  MINIATURE_TENT: 'Allows taking multiple Rest Site actions.',
};

/**
 * Campfire Rest vs. Smith advisor factoring HP%, Ascension, Act/floor, campfire relics, and #1 upgrade target.
 */
export function evaluateCampfireDecision(
  run: RunState,
  codex: CodexIndex,
  precomputed?: DeckAnalysis,
): CampfireAdvice {
  const analysis = precomputed ?? analyzeDeck(run, codex);
  const ownedRelics = new Set(run.relics.map((r) => normalizeSts2Id(r)));

  const hasRegalPillow = ownedRelics.has('REGAL_PILLOW');
  const hasEternalFeather = ownedRelics.has('ETERNAL_FEATHER');
  const hasMiniTent = ownedRelics.has('MINIATURE_TENT');
  const hasGirya = ownedRelics.has('GIRYA');
  const hasShovel = ownedRelics.has('SHOVEL');

  const baseHeal = Math.floor(run.maxHp * 0.3);
  const healAmount = baseHeal + (hasRegalPillow ? 15 : 0);
  const postRestHp = Math.min(run.maxHp, run.currentHp + healAmount);
  const hpPercent = run.maxHp > 0 ? Math.round((run.currentHp / run.maxHp) * 100) : 100;

  const activeCampfireRelics = Array.from(ownedRelics)
    .filter((id) => id in CAMPFIRE_RELIC_EFFECTS)
    .map((id) => ({
      id,
      name: codex.getRelic(id)?.name ?? formatDisplayName(id),
      effect: CAMPFIRE_RELIC_EFFECTS[id],
    }));

  // Rest threshold scales with Ascension and Act danger
  let restThresholdPct = run.actNumber === 1 ? 42 : run.actNumber === 2 ? 48 : 52;
  if (run.ascension >= 5) restThresholdPct += 6;
  if (hasRegalPillow) restThresholdPct += 6;
  if (hasEternalFeather) restThresholdPct -= 10;

  const topUpgrade = analysis.upgradePriorities[0] ?? null;
  const reasons: string[] = [];

  let verdict: CampfireAdvice['verdict'] = 'SMITH';
  let headline = topUpgrade ? `SMITH ${topUpgrade.name}` : 'SMITH BEST UPGRADE';

  if (hasMiniTent) {
    verdict = 'RELIC_ACTION';
    headline = topUpgrade
      ? `MINIATURE TENT: REST + SMITH ${topUpgrade.name}`
      : 'MINIATURE TENT: TAKE MULTIPLE ACTIONS';
    reasons.push('Miniature Tent lets you combine Rest and Smith without sacrificing tempo.');
  } else if (hpPercent <= restThresholdPct) {
    verdict = 'REST';
    headline = `REST (+${healAmount} HP → ${postRestHp}/${run.maxHp})`;
    reasons.push(
      `HP is ${hpPercent}% (below the ${restThresholdPct}% safety threshold for Act ${run.actNumber} A${run.ascension}).`,
    );
    if (hasRegalPillow) {
      reasons.push(`Regal Pillow boosts Rest value to +${healAmount} HP.`);
    }
    if (topUpgrade) {
      reasons.push(`If you hold a strong defensive potion or are facing a weak hallway next, ${topUpgrade.name} is your #1 Smith.`);
    }
  } else {
    verdict = 'SMITH';
    headline = topUpgrade ? `SMITH ${topUpgrade.name}` : 'SMITH KEY CARD';
    reasons.push(
      `HP (${hpPercent}%) sits safely above the ${restThresholdPct}% Act ${run.actNumber} threshold — convert HP buffer into permanent deck power.`,
    );
    if (topUpgrade) {
      reasons.push(`${topUpgrade.name} (${topUpgrade.deltaSummary}) is your highest-EV upgrade (${topUpgrade.score}/100).`);
    }
    if (hasEternalFeather) {
      const featherHeal = Math.floor(run.deck.length / 5) * 3;
      reasons.push(`Eternal Feather already restores ~${featherHeal} HP on entry.`);
    }
    if (hasGirya && (!topUpgrade || topUpgrade.score < 68)) {
      reasons.push('Girya Lift (+1 Strength) is competitive if your deck runs multi-hit Attacks.');
    }
    if (hasShovel && (!topUpgrade || topUpgrade.score < 62)) {
      reasons.push('Shovel Dig is high EV once core upgrades are already Smithed.');
    }
  }

  return {
    verdict,
    headline,
    healAmount,
    hpPercent,
    postRestHp,
    topUpgradeName: topUpgrade?.name ?? null,
    topUpgradeDelta: topUpgrade?.deltaSummary ?? null,
    activeCampfireRelics,
    reasons,
  };
}

/**
 * Shop Gold Efficiency Guide tuned to current gold, deck bloat, Ascension, and discount relics.
 */
export function evaluateShopStrategy(
  run: RunState,
  codex: CodexIndex,
  precomputed?: DeckAnalysis,
): ShopAdvice {
  const analysis = precomputed ?? analyzeDeck(run, codex);
  const ownedRelics = new Set(run.relics.map((r) => normalizeSts2Id(r)));
  const hasMembership = ownedRelics.has('MEMBERSHIP_CARD');
  const hasCourier = ownedRelics.has('THE_COURIER');
  const discountFactor = hasMembership && hasCourier ? 0.4 : hasMembership ? 0.5 : hasCourier ? 0.8 : 1;

  const scalePrice = (g: number) => Math.round(g * discountFactor);
  const removalCost = scalePrice(75);
  const potionCost = scalePrice(60);
  const commonRelicCost = scalePrice(150);
  const shopRelicCost = scalePrice(160);
  const rareCardCost = scalePrice(150);

  const topRemoval = analysis.removalPriorities[0];
  const hasCurse = analysis.curseOrStatusCount > 0;
  const openPotionSlots = Math.max(0, 3 - run.potions.length);

  const items: ShopAdviceItem[] = [
    {
      category: 'Card Removal',
      priority: hasCurse || analysis.deckSize >= 18 || analysis.basicCount >= 7 ? 'HIGH' : 'MEDIUM',
      estimatedGold: `${removalCost}g+`,
      affordable: run.gold >= removalCost,
      action: topRemoval ? `Remove ${topRemoval.name}` : 'Remove basic Strike/Defend',
      rationale: hasCurse
        ? 'Purging a Curse immediately recovers draw consistency across every cycle.'
        : 'Card removal compounds value every single combat and keeps draw odds sharp.',
    },
    {
      category: 'Potion Insurance',
      priority: openPotionSlots > 0 && run.currentHp / Math.max(1, run.maxHp) < 0.65 ? 'HIGH' : 'MEDIUM',
      estimatedGold: `${potionCost}–${scalePrice(100)}g`,
      affordable: run.gold >= potionCost,
      action:
        openPotionSlots > 0
          ? `Buy 1 Boss/Elite bailout potion (${openPotionSlots} open ${openPotionSlots === 1 ? 'slot' : 'slots'})`
          : 'Belt full — only swap for premium Boss scaling potions',
      rationale:
        'A 50–75g Strength/Block/Fairy/Swift potion often saves 30+ HP against an Elite or Boss, worth far more than a mediocre card.',
    },
    {
      category: 'Key Relic',
      priority: run.gold >= shopRelicCost ? 'HIGH' : 'LOW',
      estimatedGold: `${commonRelicCost}–${scalePrice(300)}g`,
      affordable: run.gold >= commonRelicCost,
      action: 'Target draw, energy, or scaling relics before buying commons',
      rationale:
        'High-tier relics never dilute your draw pile. Save 250g+ when pathing into an Act 2/3 Shop.',
    },
    {
      category: 'Card Purchase',
      priority: analysis.weakestPillar.score < 48 ? 'HIGH' : 'LOW',
      estimatedGold: `${scalePrice(50)}–${rareCardCost}g`,
      affordable: run.gold >= scalePrice(50),
      action: `Only buy cards fixing ${analysis.weakestPillar.label} (currently ${analysis.weakestPillar.score}/100)`,
      rationale:
        'Avoid impulse-buying average Attacks in Shops; only spend gold on synergy pieces or missing pillar fixes.',
    },
  ];

  const discountNote =
    hasMembership && hasCourier
      ? 'Membership Card + The Courier active (60% off prices).'
      : hasMembership
        ? 'Membership Card active (50% off all shop items).'
        : hasCourier
          ? 'The Courier active (20% off + restocking slots).'
          : null;

  return {
    gold: run.gold,
    hasDiscountRelic: hasMembership || hasCourier,
    discountNote,
    items,
  };
}

/**
 * Evaluates an Ancient's full blessing pool using Spire Codex relic win-rates + live run context.
 */
export function evaluateAncientBlessings(
  ancientId: string,
  run: RunState,
  codex: CodexIndex,
  precomputed?: DeckAnalysis,
): AncientAdvice | null {
  const ancient = codex.ancientsById.get(normalizeSts2Id(ancientId));
  if (!ancient) return null;

  const analysis = precomputed ?? analyzeDeck(run, codex);
  const hpPct = run.maxHp > 0 ? run.currentHp / run.maxHp : 1;

  const rankedOptions: AncientRelicEvaluation[] = [];

  for (const pool of ancient.pools) {
    const isCursePool = /curse/i.test(pool.name);
    for (const entry of pool.relics) {
      const relicId = normalizeSts2Id(entry.id);
      const relic: CodexRelic | undefined = codex.getRelic(relicId);
      const scoreObj = codex.getRelicScore(relicId);
      const codexWinRate = scoreObj && scoreObj.picks > 0 ? scoreObj.win_rate : null;
      // Some starter/Neow relics report score=0 in Spire Codex while carrying empirical win_rate data;
      // fall back smoothly to a win-rate-calibrated score when score === 0.
      const codexScore =
        scoreObj && scoreObj.score > 0
          ? scoreObj.score
          : codexWinRate !== null
            ? Math.max(25, Math.min(96, Math.round((codexWinRate - 12) * 2.4)))
            : 55;

      let contextual = codexScore;
      const notes: string[] = [];

      const descLower = (relic?.description || '').toLowerCase();

      if (isCursePool) {
        contextual -= 6;
        notes.push('Curse trade-off option — ensure you can remove or play around the downside.');
      }
      if (/multiplayer only/i.test(entry.condition || '')) {
        contextual -= 25;
        notes.push('Multiplayer-only pool entry.');
      }
      if (/max hp|heal/i.test(descLower) && hpPct < 0.55) {
        contextual += 10;
        notes.push('High survival value at current HP.');
      }
      if (/gold|merchant|shop/i.test(descLower) && run.actNumber <= 2) {
        contextual += 6;
        notes.push('Early/mid-run economy compounds across upcoming Shops.');
      }
      if (/upgrade|smith/i.test(descLower) && analysis.upgradePriorities.length >= 3) {
        contextual += 7;
        notes.push('Immediate value on unupgraded core cards.');
      }
      if (/remove|transform/i.test(descLower) && analysis.basicCount >= 6) {
        contextual += 8;
        notes.push('Strong deck-thinning value with basics still in deck.');
      }
      if (/energy|draw|hand/i.test(descLower)) {
        contextual += 8;
        notes.push('Energy/draw consistency scales all the way to Act 3 Boss.');
      }

      const clampedScore = Math.max(0, Math.min(100, Math.round(contextual)));
      const verdictTag: AncientRelicEvaluation['verdictTag'] =
        clampedScore >= 76
          ? 'TOP PICK'
          : clampedScore >= 56
            ? 'SOLID'
            : clampedScore >= 38
              ? 'SITUATIONAL'
              : 'RISKY';

      rankedOptions.push({
        relicId,
        name: relic?.name ?? formatDisplayName(relicId),
        description: relic?.description ?? 'Ancient blessing relic.',
        poolName: pool.name,
        condition: entry.condition,
        codexScore,
        codexWinRate,
        contextualScore: clampedScore,
        verdictTag,
        contextNote:
          notes[0] ??
          (codexWinRate !== null
            ? `Empirical ${codexWinRate.toFixed(1)}% win rate across tracked runs.`
            : 'Balanced value for current run state.'),
      });
    }
  }

  rankedOptions.sort((a, b) => b.contextualScore - a.contextualScore);

  return {
    ancient,
    rankedOptions,
    topRecommendation: rankedOptions[0] ?? null,
  };
}

/**
 * Generates tailored deck counter-tips for a specific STS2 Boss or Elite monster.
 */
export function buildMonsterCounterTips(
  monster: CodexMonster,
  run: RunState,
  analysis: DeckAnalysis,
): string[] {
  const tips: string[] = [];

  const hasArtifact = monster.innate_powers.some((p) => /artifact/i.test(p.power_id));
  if (hasArtifact) {
    const art = monster.innate_powers.find((p) => /artifact/i.test(p.power_id));
    tips.push(
      `Starts with Artifact (${art?.amount ?? 1}+): strip charges with cheap Weak/Vulnerable before committing key debuffs.`,
    );
  }

  const maxMultiHits = Math.max(
    1,
    ...monster.moves.map((m) => m.damage?.hit_count ?? 1),
  );
  if (maxMultiHits >= 2) {
    tips.push(
      `Multi-hit threat (up to x${maxMultiHits}): Weak, Strength-down, and Thorns/Block-on-hit overperform here.`,
    );
  }

  const maxSingleBurst = Math.max(
    0,
    ...monster.moves.map((m) => {
      const dmg = run.ascension >= 2 ? (m.damage?.ascension ?? m.damage?.normal ?? 0) : (m.damage?.normal ?? 0);
      return dmg * Math.max(1, m.damage?.hit_count ?? 1);
    }),
  );
  if (maxSingleBurst >= 24) {
    const blockPillar = analysis.pillars.find((p) => p.key === 'block')?.score ?? 50;
    tips.push(
      blockPillar < 55
        ? `Heavy burst turn (${maxSingleBurst} dmg) vs your thin Block (${blockPillar}/100): hold a Block or Weak potion.`
        : `Peak burst hits for ${maxSingleBurst} dmg — save high-Block cards or Weak for the spike turn.`,
    );
  }

  const addsStatuses = monster.moves.some((m) => /status|curse|debuff/i.test(m.intent));
  if (addsStatuses) {
    const drawPillar = analysis.pillars.find((p) => p.key === 'draw')?.score ?? 50;
    tips.push(
      drawPillar < 55
        ? `Pollutes your deck with Status/Debuff turns while Draw is ${drawPillar}/100 — prioritize Exhaust, Draw, or burst kills.`
        : 'Uses Status/Debuff turns; leverage your Draw/Exhaust tools to keep cycles clean.',
    );
  }

  const hpScale = run.ascension >= 7
    ? (monster.max_hp_ascension ?? monster.min_hp_ascension ?? monster.max_hp ?? monster.min_hp ?? 0)
    : (monster.max_hp ?? monster.min_hp ?? 0);
  if (hpScale >= 240) {
    const scalePillar = analysis.pillars.find((p) => p.key === 'scaling')?.score ?? 50;
    tips.push(
      scalePillar < 55
        ? `High HP pool (${hpScale}+ HP) tests Scaling (currently ${scalePillar}/100): draft Powers/multipliers before entering.`
        : `Long-fight HP pool (${hpScale}+ HP): deploy your Scaling early on Turn 1–2.`,
    );
  }

  if (tips.length === 0) {
    tips.push(
      `Track the pattern (${monster.attack_pattern?.description || 'Watch intents closely'}) and pace damage cleanly.`,
    );
  }

  return tips.slice(0, 4);
}
