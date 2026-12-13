import type { RunHistoryRecord } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, normalizeSts2Id } from '../utils/formatText';

export interface CharacterHistoryStat {
  characterId: string;
  name: string;
  runs: number;
  wins: number;
  losses: number;
  abandoned: number;
  winRate: number;
  avgDeckSize: number;
  avgFloor: number;
}

export interface NemesisEncounterStat {
  encounterId: string;
  name: string;
  deaths: number;
  codexFatalRate: number | null;
  codexAvgDamage: number | null;
}

export interface HabitDiagnostic {
  severity: 'high' | 'medium' | 'positive';
  title: string;
  metric: string;
  advice: string;
}

export interface HistoryAnalytics {
  totalRuns: number;
  wins: number;
  losses: number;
  abandoned: number;
  winRate: number;
  avgDeckSizeAll: number;
  avgDeckSizeWins: number | null;
  avgDeckSizeLosses: number | null;
  deckSizeDelta: number | null; // losses - wins (positive => overdrafting kills runs)
  skipRateAll: number | null;
  skipRateWins: number | null;
  skipRateLosses: number | null;
  byCharacter: CharacterHistoryStat[];
  nemesisEncounters: NemesisEncounterStat[];
  diagnostics: HabitDiagnostic[];
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1));
}

function calcSkipRate(runs: RunHistoryRecord[]): number | null {
  let offered = 0;
  let skipped = 0;
  for (const r of runs) {
    offered += r.cardsOfferedCount;
    skipped += r.cardsSkippedCount;
  }
  if (offered === 0) return null;
  return Number(((skipped / offered) * 100).toFixed(1));
}

/**
 * Analyzes STS2 run history records to compute win rate, Win vs. Loss deck size,
 * card-skip discipline, per-character stats, deadliest nemesis encounters, and habit fixes.
 */
export function analyzeRunHistory(
  runs: RunHistoryRecord[],
  codex: CodexIndex,
): HistoryAnalytics {
  const totalRuns = runs.length;
  const winRuns = runs.filter((r) => r.win);
  const lossRuns = runs.filter((r) => !r.win);
  const abandonedRuns = runs.filter((r) => r.wasAbandoned && !r.win);

  const wins = winRuns.length;
  const losses = lossRuns.length;
  const abandoned = abandonedRuns.length;
  const winRate = totalRuns > 0 ? Number(((wins / totalRuns) * 100).toFixed(1)) : 0;

  const avgDeckSizeAll = avg(runs.map((r) => r.deckSize)) ?? 0;
  const avgDeckSizeWins = avg(winRuns.map((r) => r.deckSize));
  const avgDeckSizeLosses = avg(lossRuns.map((r) => r.deckSize));
  const deckSizeDelta =
    avgDeckSizeWins !== null && avgDeckSizeLosses !== null
      ? Number((avgDeckSizeLosses - avgDeckSizeWins).toFixed(1))
      : null;

  const skipRateAll = calcSkipRate(runs);
  const skipRateWins = calcSkipRate(winRuns);
  const skipRateLosses = calcSkipRate(lossRuns);

  // Per-character breakdown
  const charGroups = new Map<string, RunHistoryRecord[]>();
  for (const r of runs) {
    const id = normalizeSts2Id(r.characterId) || 'IRONCLAD';
    const arr = charGroups.get(id) ?? [];
    arr.push(r);
    charGroups.set(id, arr);
  }

  const byCharacter: CharacterHistoryStat[] = Array.from(charGroups.entries())
    .map(([characterId, list]) => {
      const chWins = list.filter((r) => r.win).length;
      const chAband = list.filter((r) => r.wasAbandoned && !r.win).length;
      return {
        characterId,
        name: codex.charactersById.get(characterId)?.name ?? formatDisplayName(characterId),
        runs: list.length,
        wins: chWins,
        losses: list.length - chWins,
        abandoned: chAband,
        winRate: Number(((chWins / list.length) * 100).toFixed(1)),
        avgDeckSize: avg(list.map((r) => r.deckSize)) ?? 0,
        avgFloor: avg(list.map((r) => r.floorReached)) ?? 0,
      };
    })
    .sort((a, b) => b.runs - a.runs);

  // Deadliest Nemesis Encounters
  const deathCounts = new Map<string, number>();
  for (const r of lossRuns) {
    if (!r.killedByEncounter) continue;
    const id = normalizeSts2Id(r.killedByEncounter);
    deathCounts.set(id, (deathCounts.get(id) ?? 0) + 1);
  }

  const nemesisEncounters: NemesisEncounterStat[] = Array.from(deathCounts.entries())
    .map(([encounterId, deaths]) => {
      const encMeta = codex.encountersById.get(encounterId);
      const stat = codex.getEncounterStat(encounterId);
      const codexFatalRate =
        stat && stat.total > 0 ? Number(((stat.fatal / stat.total) * 100).toFixed(2)) : null;
      return {
        encounterId,
        name: encMeta?.name ?? formatDisplayName(encounterId),
        deaths,
        codexFatalRate,
        codexAvgDamage: stat ? stat.avg_damage : null,
      };
    })
    .sort((a, b) => b.deaths - a.deaths)
    .slice(0, 6);

  // Personalized Habit-Fix Diagnostics
  const diagnostics: HabitDiagnostic[] = [];

  if (totalRuns === 0) {
    diagnostics.push({
      severity: 'medium',
      title: 'Drop history/*.run files to unlock personal diagnostics',
      metric: '0 runs',
      advice: 'Connect the live Save Watcher or drop STS2 .run files here to measure your deck size, skip discipline, and nemesis fights.',
    });
  } else {
    if (deckSizeDelta !== null && deckSizeDelta >= 3) {
      diagnostics.push({
        severity: 'high',
        title: 'Overdrafting on Losing Runs',
        metric: `Losses ${avgDeckSizeLosses} vs Wins ${avgDeckSizeWins} cards`,
        advice: `Your losses average +${deckSizeDelta} more cards than your wins. Trust the Act 2/3 Skip Threshold and avoid adding mediocre commons once your core engine is online.`,
      });
    } else if (avgDeckSizeAll > 30) {
      diagnostics.push({
        severity: 'high',
        title: 'Consistent Deck Bloat',
        metric: `${avgDeckSizeAll} avg cards`,
        advice: 'Decks over 30 cards delay key Powers and Block answers. Prioritize Shop removals and skip rewards that do not beat your top 10 cards.',
      });
    } else if (avgDeckSizeWins !== null && avgDeckSizeWins <= 24) {
      diagnostics.push({
        severity: 'positive',
        title: 'Tight Winning Deck Discipline',
        metric: `${avgDeckSizeWins} avg win deck`,
        advice: 'Your winning decks stay lean and consistent, allowing faster reshuffles back to core scaling and Block.',
      });
    }

    if (skipRateAll !== null) {
      if (skipRateAll < 22) {
        diagnostics.push({
          severity: 'high',
          title: 'Low Card-Skip Discipline',
          metric: `${skipRateAll}% skip rate`,
          advice: 'You take nearly 4 out of 5 card rewards. Strong Ascension players typically skip 30–45% of Act 2/3 card rewards to protect draw quality.',
        });
      } else if (skipRateWins !== null && skipRateLosses !== null && skipRateWins - skipRateLosses >= 8) {
        diagnostics.push({
          severity: 'medium',
          title: 'Skipping Correlates Strongly with Wins',
          metric: `Wins ${skipRateWins}% vs Losses ${skipRateLosses}% skip`,
          advice: 'You win significantly more often when you exercise restraint on mid-run rewards. Keep passing marginal cards.',
        });
      } else if (skipRateAll >= 30) {
        diagnostics.push({
          severity: 'positive',
          title: 'Healthy Card-Skip Discipline',
          metric: `${skipRateAll}% skip rate`,
          advice: 'You regularly pass low-impact rewards, preserving high-value draw odds in Act 2 and Act 3.',
        });
      }
    }

    const act1Deaths = lossRuns.filter((r) => !r.wasAbandoned && r.floorReached <= 16).length;
    if (losses >= 3 && act1Deaths / losses >= 0.45) {
      diagnostics.push({
        severity: 'high',
        title: 'Act 1 Survival / Frontload Bottleneck',
        metric: `${act1Deaths}/${losses} losses in Act 1`,
        advice: 'Nearly half your losses end in Act 1. Draft 2–3 efficient frontload Attacks early and enter Elites with at least one offensive/defensive potion.',
      });
    }

    if (abandoned >= 2 && abandoned / totalRuns >= 0.25) {
      diagnostics.push({
        severity: 'medium',
        title: 'High Early-Abandon Rate',
        metric: `${abandoned}/${totalRuns} runs abandoned`,
        advice: 'Playing out rough Act 1 starts improves crisis navigation and potion/pathing skill more than resetting for high-rolls.',
      });
    }

    if (nemesisEncounters[0] && nemesisEncounters[0].deaths >= 2) {
      const nem = nemesisEncounters[0];
      diagnostics.push({
        severity: 'medium',
        title: `Nemesis Encounter: ${nem.name}`,
        metric: `${nem.deaths} deaths`,
        advice: `Review ${nem.name}'s state machine and Ascension damage spikes in the Bestiary tab before pathing into it.`,
      });
    }
  }

  return {
    totalRuns,
    wins,
    losses,
    abandoned,
    winRate,
    avgDeckSizeAll,
    avgDeckSizeWins,
    avgDeckSizeLosses,
    deckSizeDelta,
    skipRateAll,
    skipRateWins,
    skipRateLosses,
    byCharacter,
    nemesisEncounters,
    diagnostics,
  };
}
