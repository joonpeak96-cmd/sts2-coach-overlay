import type { SolverLine } from './combatSolver';
import { analyzeDeck, evaluateDraftRewards, type DeckAnalysis, type DraftRecommendation } from './draftEngine';
import {
  buildMonsterCounterTips,
  evaluateAncientBlessings,
  evaluateCampfireDecision,
  evaluateShopStrategy,
} from './strategyEngine';
import type { CodexMonster } from '../types/codex';
import type { RunState, Sts2DecisionType, Sts2StructuredDecision } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, normalizeSts2Id } from '../utils/formatText';

export interface Sts2RagOptions {
  offeredCards?: string[];
  question?: string;
  analysis?: DeckAnalysis;
  draft?: DraftRecommendation;
  bestTurnLine?: SolverLine | null;
  ancientId?: string;
}

function findActiveBossMonster(run: RunState, codex: CodexIndex): CodexMonster | null {
  const bossEncId = normalizeSts2Id(run.bossEncounterId || '');
  if (!bossEncId) return null;

  const enc = codex.encountersById.get(bossEncId);
  if (enc && enc.monsters.length > 0) {
    const m = codex.monstersById.get(normalizeSts2Id(enc.monsters[0].id));
    if (m) return m;
  }

  for (const m of codex.snapshot.monsters) {
    if (m.encounters.some((e) => normalizeSts2Id(e.encounter_id) === bossEncId)) {
      return m;
    }
  }
  return null;
}

/**
 * Extracts exact Spire Codex facts for any cards or relics explicitly named in a user's question.
 */
export function extractMentionedCodexFacts(question: string, codex: CodexIndex): string[] {
  if (!question || question.trim().length < 3) return [];
  const qLower = question.toLowerCase();
  const facts: string[] = [];
  const seen = new Set<string>();

  for (const card of codex.snapshot.cards) {
    if (card.name.length < 4) continue;
    if (qLower.includes(card.name.toLowerCase()) && !seen.has(`C:${card.id}`)) {
      seen.add(`C:${card.id}`);
      const sc = codex.getCardScore(card.id);
      const scoreTxt = sc ? `Codex ${sc.score}/100, ${sc.win_rate.toFixed(1)}% WR` : 'No score';
      facts.push(
        `Card ${card.name} (${card.color}, ${card.type}, ${card.is_x_cost ? 'X' : card.cost ?? 0}E, ${scoreTxt}): ${card.description.replace(/\n/g, ' ')}`,
      );
      if (facts.length >= 6) return facts;
    }
  }

  for (const relic of codex.snapshot.relics) {
    if (relic.name.length < 4) continue;
    if (qLower.includes(relic.name.toLowerCase()) && !seen.has(`R:${relic.id}`)) {
      seen.add(`R:${relic.id}`);
      const sc = codex.getRelicScore(relic.id);
      const scoreTxt = sc && sc.picks > 0 ? `${sc.win_rate.toFixed(1)}% WR` : 'Relic';
      facts.push(`Relic ${relic.name} (${scoreTxt}): ${relic.description.replace(/\n/g, ' ')}`);
      if (facts.length >= 8) return facts;
    }
  }

  return facts;
}

/**
 * Builds a compact, high-signal Spire Codex RAG context (~300-450 tokens) tailored to the exact
 * decision type (Draft, Campfire, Boss Prep, Shop, Ancient, Combat, or Custom Question) so the
 * custom `spire-coach-sts2` Ollama model makes grounded, non-hallucinated high-Ascension calls.
 */
export function buildSts2RagDecisionPrompt(
  decisionType: Sts2DecisionType,
  run: RunState,
  codex: CodexIndex,
  options: Sts2RagOptions = {},
): string {
  const analysis = options.analysis ?? analyzeDeck(run, codex);
  const offeredCards = options.offeredCards ?? run.offeredRewards ?? [];
  const draft = options.draft ?? evaluateDraftRewards(offeredCards, run, codex, analysis);
  const campfire = evaluateCampfireDecision(run, codex, analysis);

  const lines: string[] = [];

  lines.push(
    `RUN STATE: ${formatDisplayName(run.characterId)} | Act ${run.actNumber} (${formatDisplayName(run.actId)}) Floor ${run.floor} | Ascension ${run.ascension} | HP ${run.currentHp}/${run.maxHp} (${Math.round((run.currentHp / Math.max(1, run.maxHp)) * 100)}%) | Gold ${run.gold}g | Deck ${run.deck.length} cards`,
  );

  lines.push(
    `DECK PILLARS: ${analysis.pillars.map((p) => `${p.label}=${p.score}`).join(', ')} | Weakest=${analysis.weakestPillar.label} (${analysis.weakestPillar.score}) | SkipThreshold=${draft.skipThreshold}`,
  );

  if (analysis.archetypes.length > 0) {
    lines.push(
      `ARCHETYPES: ${analysis.archetypes.map((a) => `${a.name} (${a.confidence}%)`).join(', ')}`,
    );
  }

  // Owned relics (compact effects)
  const relicBriefs = run.relics.slice(0, 8).map((id) => {
    const r = codex.getRelic(id);
    return r ? `${r.name}: ${r.description.replace(/\n/g, ' ').slice(0, 85)}` : formatDisplayName(id);
  });
  if (relicBriefs.length > 0) {
    lines.push(`RELICS: ${relicBriefs.join(' | ')}`);
  }

  if (run.potions.length > 0) {
    lines.push(
      `POTIONS: ${run.potions.map((p) => codex.getPotion(p)?.name ?? formatDisplayName(p)).join(', ')}`,
    );
  }

  // Active Act Boss Dossier
  const boss = findActiveBossMonster(run, codex);
  if (boss) {
    const bossHp =
      run.ascension >= 7
        ? (boss.max_hp_ascension ?? boss.min_hp_ascension ?? boss.max_hp ?? boss.min_hp)
        : (boss.max_hp ?? boss.min_hp);
    const innate = boss.innate_powers
      .map((p) => `${formatDisplayName(p.power_id)}${p.amount ? ` ${p.amount}` : ''}`)
      .join(', ');
    const pattern = boss.attack_pattern?.description || 'Variable pattern';
    const encStat = run.bossEncounterId ? codex.getEncounterStat(run.bossEncounterId) : undefined;
    const fatalPct =
      encStat && encStat.total > 0 ? `${((encStat.fatal / encStat.total) * 100).toFixed(1)}% fatal` : '';
    lines.push(
      `ACT BOSS: ${boss.name} (${bossHp ?? '?'} HP${innate ? `, Innate: ${innate}` : ''}${fatalPct ? `, ${fatalPct}` : ''}) | Pattern: ${pattern}`,
    );
    if (decisionType === 'boss' || decisionType === 'draft' || decisionType === 'campfire') {
      const tips = buildMonsterCounterTips(boss, run, analysis);
      lines.push(`BOSS COUNTER-TIPS: ${tips.slice(0, 2).join(' ')}`);
    }
  }

  // Decision-specific Codex grounding
  if (decisionType === 'draft') {
    if (draft.evaluations.length > 0) {
      lines.push('OFFERED CARD REWARDS (SPIRE CODEX VERIFIED):');
      for (const ev of draft.evaluations) {
        const desc = ev.card?.description?.replace(/\n/g, ' ') || '';
        const costStr = ev.card?.is_x_cost ? 'X' : `${ev.card?.cost ?? 0}`;
        lines.push(
          `- ${ev.name} [${ev.card?.type ?? 'Card'}, ${costStr}E, Codex=${ev.codexScore}/100${ev.codexWinRate !== null ? `, WR=${ev.codexWinRate.toFixed(1)}%` : ''}, Composite=${ev.compositeScore}]: ${desc}`,
        );
      }
      lines.push(`CODEX ENGINE BASELINE: ${draft.verdict} — ${draft.headline}`);
    } else {
      lines.push('NO REWARD CARDS SELECTED — advise which card archetypes/effects to draft next.');
    }
  } else if (decisionType === 'campfire') {
    lines.push(
      `CAMPFIRE MATH: Rest heals +${campfire.healAmount} HP (to ${campfire.postRestHp}/${run.maxHp}). Deterministic verdict: ${campfire.verdict} (${campfire.headline}).`,
    );
    lines.push(
      `TOP SMITH CANDIDATES: ${analysis.upgradePriorities
        .slice(0, 3)
        .map((u) => `${u.name} (${u.deltaSummary}, score ${u.score})`)
        .join(' | ')}`,
    );
  } else if (decisionType === 'shop') {
    const shop = evaluateShopStrategy(run, codex, analysis);
    lines.push(
      `SHOP BUDGET: ${shop.gold}g${shop.discountNote ? ` (${shop.discountNote})` : ''}. Priorities: ${shop.items
        .map((i) => `${i.category} [${i.priority}, ${i.estimatedGold}]: ${i.action}`)
        .join(' | ')}`,
    );
    if (analysis.removalPriorities.length > 0) {
      lines.push(
        `REMOVAL TARGETS: ${analysis.removalPriorities
          .slice(0, 3)
          .map((r) => `${r.name} (${r.score})`)
          .join(', ')}`,
      );
    }
  } else if (decisionType === 'ancient') {
    const targetAncient = options.ancientId || run.ancientId || 'NEOW';
    const anc = evaluateAncientBlessings(targetAncient, run, codex, analysis);
    if (anc) {
      lines.push(`ANCIENT: ${anc.ancient.name} (${anc.ancient.selection})`);
      lines.push(
        `TOP POOL OPTIONS: ${anc.rankedOptions
          .slice(0, 5)
          .map((o) => `${o.name} (EV ${o.contextualScore}, ${o.verdictTag}): ${o.description.replace(/\n/g, ' ').slice(0, 75)}`)
          .join(' | ')}`,
      );
    }
  } else if (decisionType === 'combat') {
    if (options.bestTurnLine) {
      lines.push(`BEAM-SEARCH SOLVER #1 LINE: ${options.bestTurnLine.summary}`);
    }
    if (run.liveCombat?.active) {
      lines.push(
        `LIVE COMBAT: Turn ${run.liveCombat.roundNumber}, Energy ${run.liveCombat.energy}/${run.liveCombat.maxEnergy}, Player Block ${run.liveCombat.playerBlock}, Hand: ${run.liveCombat.hand
          .map((c) => codex.getCard(c.id)?.name ?? formatDisplayName(c.id))
          .join(', ')}`,
      );
    }
  }

  // Deck summary (compact grouped counts)
  const counts = new Map<string, number>();
  for (const c of run.deck) {
    const label = `${codex.getCard(c.id)?.name ?? formatDisplayName(c.id)}${c.upgraded ? '+' : ''}`;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const deckList = Array.from(counts.entries())
    .map(([name, qty]) => (qty > 1 ? `${qty}x ${name}` : name))
    .join(', ');
  lines.push(`DECK: ${deckList}`);

  if (options.question) {
    const mentioned = extractMentionedCodexFacts(options.question, codex);
    if (mentioned.length > 0) {
      lines.push(`REFERENCED CODEX FACTS:\n${mentioned.join('\n')}`);
    }
  }

  const taskInstruction =
    decisionType === 'draft'
      ? 'Decide whether to PICK one offered card or SKIP to protect draw consistency.'
      : decisionType === 'campfire'
        ? 'Decide whether to SMITH (name the exact card), REST, or take a Campfire relic action.'
        : decisionType === 'boss'
          ? 'Give a concrete game plan to beat the current Act Boss and what to prioritize over the next few floors.'
          : decisionType === 'shop'
            ? 'Give the highest-EV way to spend or save your current gold at the Merchant.'
            : decisionType === 'ancient'
              ? 'Recommend the best Ancient blessing to hunt and which downside/curse traps to avoid.'
              : decisionType === 'combat'
                ? 'Give the sharpest tactical combat priority for this turn and the next reshuffle.'
                : options.question || 'Give the highest-EV strategic call for this run right now.';

  lines.push('');
  lines.push(`TASK: ${taskInstruction}`);
  lines.push(
    'Return ONLY valid JSON: {"verdict":"SHORT 2-5 WORD CALL","confidence":"HIGH|MEDIUM|LOW","primary_call":"One decisive sentence (<=22 words)","reasons":["2 or 3 crisp data-backed reasons citing exact cards/pillars/boss"],"watch_out":"One concrete risk to play around (<=18 words)"}',
  );

  return lines.join('\n');
}

/**
 * Parses a structured JSON decision from `spire-coach-sts2` with safe fallback.
 */
export function parseSts2DecisionResponse(rawContent: string): Sts2StructuredDecision {
  const fallback: Sts2StructuredDecision = {
    verdict: 'TACTICAL CALL',
    confidence: 'MEDIUM',
    primaryCall: (rawContent || 'No response received.').split('\n')[0].slice(0, 140),
    reasons: rawContent
      ? rawContent
          .split('\n')
          .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
          .filter(Boolean)
          .slice(0, 3)
      : [],
    watchOut: '',
  };

  if (!rawContent || typeof rawContent !== 'string') return fallback;

  let jsonText = rawContent.trim();
  const fenced = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    jsonText = fenced[1].trim();
  } else {
    const first = jsonText.indexOf('{');
    const last = jsonText.lastIndexOf('}');
    if (first >= 0 && last > first) {
      jsonText = jsonText.slice(first, last + 1);
    }
  }

  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const confRaw = String(parsed.confidence || 'MEDIUM').toUpperCase();
    const confidence: Sts2StructuredDecision['confidence'] =
      confRaw === 'HIGH' || confRaw === 'LOW' ? confRaw : 'MEDIUM';

    const reasons = Array.isArray(parsed.reasons)
      ? parsed.reasons
          .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
          .map((r) => r.trim())
          .slice(0, 4)
      : fallback.reasons;

    return {
      verdict:
        typeof parsed.verdict === 'string' && parsed.verdict.trim()
          ? parsed.verdict.trim().toUpperCase()
          : 'TACTICAL CALL',
      confidence,
      primaryCall:
        typeof parsed.primary_call === 'string' && parsed.primary_call.trim()
          ? parsed.primary_call.trim()
          : fallback.primaryCall,
      reasons,
      watchOut: typeof parsed.watch_out === 'string' ? parsed.watch_out.trim() : '',
    };
  } catch {
    return fallback;
  }
}
