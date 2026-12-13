export interface IncomingAttackInput {
  id: string;
  label: string;
  baseDamage: number;
  hits: number;
  enemyStrength: number;
  enemyWeak: boolean;
  playerVulnerable: boolean;
}

export interface IncomingAttackBreakdown {
  id: string;
  label: string;
  perHitDamage: number;
  hits: number;
  totalDamage: number;
}

export interface IncomingDamageResult {
  attacks: IncomingAttackBreakdown[];
  totalIncoming: number;
  currentBlock: number;
  hpLoss: number;
  remainingHp: number;
  isLethal: boolean;
  blockNeededForZeroLoss: number;
  minBlockToSurvive: number;
}

/**
 * Exact Slay the Spire 2 per-hit damage calculation:
 *   perHit = floor(max(0, baseDamage + enemyStrength) * (enemyWeak ? 0.75 : 1) * (playerVulnerable ? 1.5 : 1))
 */
export function calculateSingleAttackDamage(
  baseDamage: number,
  hits: number,
  enemyStrength: number,
  enemyWeak: boolean,
  playerVulnerable: boolean,
): { perHitDamage: number; totalDamage: number } {
  const safeHits = Math.max(0, Math.floor(hits));
  if (safeHits === 0) return { perHitDamage: 0, totalDamage: 0 };

  let value = Math.max(0, baseDamage + enemyStrength);
  if (enemyWeak) value *= 0.75;
  if (playerVulnerable) value *= 1.5;

  const perHitDamage = Math.max(0, Math.floor(value));
  return {
    perHitDamage,
    totalDamage: perHitDamage * safeHits,
  };
}

/**
 * Exact player Block card output accounting for Dexterity and Frail (0.75x, floored).
 */
export function calculateBlockOutput(
  baseBlock: number,
  dexterity: number,
  playerFrail: boolean,
): number {
  let value = Math.max(0, baseBlock + dexterity);
  if (playerFrail) value *= 0.75;
  return Math.max(0, Math.floor(value));
}

/**
 * Aggregates multi-enemy / multi-hit incoming damage against current Block and HP.
 */
export function calculateIncomingCombatMath(
  attacks: IncomingAttackInput[],
  currentHp: number,
  currentBlock: number,
): IncomingDamageResult {
  const breakdowns: IncomingAttackBreakdown[] = attacks.map((atk) => {
    const { perHitDamage, totalDamage } = calculateSingleAttackDamage(
      atk.baseDamage,
      atk.hits,
      atk.enemyStrength,
      atk.enemyWeak,
      atk.playerVulnerable,
    );
    return {
      id: atk.id,
      label: atk.label,
      perHitDamage,
      hits: Math.max(0, Math.floor(atk.hits)),
      totalDamage,
    };
  });

  const totalIncoming = breakdowns.reduce((acc, item) => acc + item.totalDamage, 0);
  const safeBlock = Math.max(0, Math.floor(currentBlock));
  const safeHp = Math.max(0, Math.floor(currentHp));

  const hpLoss = Math.max(0, totalIncoming - safeBlock);
  const remainingHp = Math.max(0, safeHp - hpLoss);
  const isLethal = safeHp > 0 && hpLoss >= safeHp;
  const blockNeededForZeroLoss = Math.max(0, totalIncoming - safeBlock);
  const minBlockToSurvive = safeHp > 0 ? Math.max(0, totalIncoming - safeBlock - (safeHp - 1)) : blockNeededForZeroLoss;

  return {
    attacks: breakdowns,
    totalIncoming,
    currentBlock: safeBlock,
    hpLoss,
    remainingHp,
    isLethal,
    blockNeededForZeroLoss,
    minBlockToSurvive,
  };
}

// ---------- Exact Hypergeometric Draw Odds (with Discard Reshuffle) ----------

const LOG_FACT_CACHE: number[] = [0, 0];

function logFactorial(n: number): number {
  if (n <= 1) return 0;
  for (let i = LOG_FACT_CACHE.length; i <= n; i += 1) {
    LOG_FACT_CACHE[i] = LOG_FACT_CACHE[i - 1] + Math.log(i);
  }
  return LOG_FACT_CACHE[n];
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

/**
 * Exact hypergeometric PMF: P(X = k) when drawing `draws` without replacement
 * from population `popSize` containing `successes` target items.
 */
export function hypergeometricPmf(
  popSize: number,
  successes: number,
  draws: number,
  k: number,
): number {
  const N = Math.max(0, Math.floor(popSize));
  const K = Math.max(0, Math.min(N, Math.floor(successes)));
  const n = Math.max(0, Math.min(N, Math.floor(draws)));

  if (k < 0 || k > n || k > K || n - k > N - K) return 0;
  if (N === 0) return k === 0 ? 1 : 0;

  const logP = logChoose(K, k) + logChoose(N - K, n - k) - logChoose(N, n);
  const p = Math.exp(logP);
  return Math.max(0, Math.min(1, p));
}

/**
 * Exact probability of drawing at least `minMatches` target cards from a single pile.
 */
export function hypergeometricAtLeast(
  popSize: number,
  successes: number,
  draws: number,
  minMatches = 1,
): number {
  if (minMatches <= 0) return 1;
  const N = Math.max(0, Math.floor(popSize));
  const K = Math.max(0, Math.min(N, Math.floor(successes)));
  const n = Math.max(0, Math.min(N, Math.floor(draws)));

  if (K < minMatches || n < minMatches || N === 0) return 0;
  if (minMatches === 1) {
    const pZero = hypergeometricPmf(N, K, n, 0);
    return Math.max(0, Math.min(1, 1 - pZero));
  }

  let prob = 0;
  const maxK = Math.min(K, n);
  for (let k = minMatches; k <= maxK; k += 1) {
    prob += hypergeometricPmf(N, K, n, k);
  }
  return Math.max(0, Math.min(1, prob));
}

export interface ReshuffleDrawOdds {
  drawCount: number;
  probAtLeastOne: number;
  probAtLeastTwo: number;
  expectedCopies: number;
  triggersReshuffle: boolean;
  postReshuffleDraws: number;
}

/**
 * Exact probability of drawing >= 1 and >= 2 target cards in the next `cardsToDraw` draws,
 * accurately modeling Draw Pile exhaustion followed by Discard Pile reshuffle.
 */
export function calculateDrawOddsWithReshuffle(
  drawPileSize: number,
  drawMatches: number,
  discardPileSize: number,
  discardMatches: number,
  cardsToDraw: number,
): ReshuffleDrawOdds {
  const D = Math.max(0, Math.floor(drawPileSize));
  const dK = Math.max(0, Math.min(D, Math.floor(drawMatches)));
  const S = Math.max(0, Math.floor(discardPileSize));
  const sK = Math.max(0, Math.min(S, Math.floor(discardMatches)));
  const n = Math.max(0, Math.floor(cardsToDraw));

  if (n === 0 || (D === 0 && S === 0)) {
    return {
      drawCount: n,
      probAtLeastOne: 0,
      probAtLeastTwo: 0,
      expectedCopies: 0,
      triggersReshuffle: false,
      postReshuffleDraws: 0,
    };
  }

  // No reshuffle needed: all draws come from Draw Pile
  if (n <= D) {
    const probAtLeastOne = hypergeometricAtLeast(D, dK, n, 1);
    const probAtLeastTwo = hypergeometricAtLeast(D, dK, n, 2);
    const expectedCopies = D > 0 ? (n * dK) / D : 0;
    return {
      drawCount: n,
      probAtLeastOne,
      probAtLeastTwo,
      expectedCopies,
      triggersReshuffle: false,
      postReshuffleDraws: 0,
    };
  }

  // Reshuffle triggered: all D cards from Draw Pile are drawn first (yielding all dK matches),
  // then `rem` cards are drawn without replacement from the reshuffled Discard Pile.
  const rem = Math.min(n - D, S);

  const probAtLeastOne =
    dK >= 1 ? 1 : rem > 0 ? hypergeometricAtLeast(S, sK, rem, 1) : 0;

  let probAtLeastTwo = 0;
  if (dK >= 2) {
    probAtLeastTwo = 1;
  } else if (dK === 1) {
    probAtLeastTwo = rem > 0 ? hypergeometricAtLeast(S, sK, rem, 1) : 0;
  } else {
    probAtLeastTwo = rem > 0 ? hypergeometricAtLeast(S, sK, rem, 2) : 0;
  }

  const expectedCopies = dK + (S > 0 ? (rem * sK) / S : 0);

  return {
    drawCount: n,
    probAtLeastOne,
    probAtLeastTwo,
    expectedCopies,
    triggersReshuffle: rem > 0,
    postReshuffleDraws: rem,
  };
}
