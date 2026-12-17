import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator, Cpu, Dices, Plus, Shield, Swords, Trash2 } from 'lucide-react';
import {
  calculateBlockOutput,
  calculateDrawOddsWithReshuffle,
  calculateIncomingCombatMath,
  type IncomingAttackInput,
} from '../engine/combatMath';
import { solveCombatTurn } from '../engine/combatSolver';
import { isBlockCard } from '../engine/draftEngine';
import type { DeckCardInstance, RunState } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName, formatPercent, normalizeSts2Id } from '../utils/formatText';

interface CombatMathTabProps {
  run: RunState;
  codex: CodexIndex;
}

function countByCategory(cards: DeckCardInstance[], codex: CodexIndex, pinnedId: string) {
  let block = 0;
  let attack = 0;
  let power = 0;
  let pinned = 0;
  const normPinned = normalizeSts2Id(pinnedId);

  for (const inst of cards) {
    const id = normalizeSts2Id(inst.id);
    const card = codex.getCard(id);
    if (isBlockCard(card)) block += 1;
    if (card?.type === 'Attack') attack += 1;
    if (card?.type === 'Power') power += 1;
    if (normPinned && id === normPinned) pinned += 1;
  }

  return { block, attack, power, pinned };
}

export const CombatMathTab: React.FC<CombatMathTabProps> = ({ run, codex }) => {
  const [playerHp, setPlayerHp] = useState(run.currentHp);
  const [playerBlock, setPlayerBlock] = useState(run.liveCombat?.playerBlock ?? 0);
  const [playerVuln, setPlayerVuln] = useState(
    Boolean(run.liveCombat?.playerPowers.some((p) => p.id === 'VULNERABLE' && p.amount > 0)),
  );
  const [playerFrail, setPlayerFrail] = useState(
    Boolean(run.liveCombat?.playerPowers.some((p) => p.id === 'FRAIL' && p.amount > 0)),
  );
  const [playerDex, setPlayerDex] = useState(
    run.liveCombat?.playerPowers.find((p) => p.id === 'DEXTERITY')?.amount ?? 0,
  );
  const [playerStrength, setPlayerStrength] = useState(
    run.liveCombat?.playerPowers.find((p) => p.id === 'STRENGTH')?.amount ?? 0,
  );
  const [solverEnergy, setSolverEnergy] = useState(run.liveCombat?.energy ?? 3);
  const [enemyHp, setEnemyHp] = useState(run.liveCombat?.enemies[0]?.currentHp ?? 88);
  const [sampleCardBlock, setSampleCardBlock] = useState(8);

  const [attacks, setAttacks] = useState<IncomingAttackInput[]>([
    {
      id: 'atk-1',
      label: 'Enemy 1',
      baseDamage: 14,
      hits: 2,
      enemyStrength: 2,
      enemyWeak: false,
      playerVulnerable: false,
    },
  ]);

  // Draw odds state
  const uniqueDeckCards = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of run.deck) {
      const id = normalizeSts2Id(c.id);
      if (!seen.has(id)) {
        seen.set(id, codex.getCard(id)?.name ?? formatDisplayName(id));
      }
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [run.deck, codex]);

  const [pinnedCardId, setPinnedCardId] = useState<string>(
    uniqueDeckCards.find((c) => !/^STRIKE_|^DEFEND_/.test(c.id))?.id ?? uniqueDeckCards[0]?.id ?? '',
  );
  const [drawsToSimulate, setDrawsToSimulate] = useState(5);
  const [manualDrawSize, setManualDrawSize] = useState<number>(
    run.liveCombat?.active ? run.liveCombat.drawPile.length : Math.max(4, Math.floor(run.deck.length * 0.55)),
  );
  const [manualDiscardSize, setManualDiscardSize] = useState<number>(
    run.liveCombat?.active ? run.liveCombat.discardPile.length : Math.max(0, run.deck.length - Math.max(4, Math.floor(run.deck.length * 0.55))),
  );
  const [useLivePiles, setUseLivePiles] = useState(Boolean(run.liveCombat?.active));

  // Sync state when preset or live save changes
  useEffect(() => {
    setPlayerHp(run.currentHp);
    const live = run.liveCombat;
    if (live?.active) {
      setPlayerBlock(live.playerBlock);
      const isVuln = live.playerPowers.some((p) => p.id === 'VULNERABLE' && p.amount > 0);
      const isFrail = live.playerPowers.some((p) => p.id === 'FRAIL' && p.amount > 0);
      const dex = live.playerPowers.find((p) => p.id === 'DEXTERITY')?.amount ?? 0;
      setPlayerVuln(isVuln);
      setPlayerFrail(isFrail);
      setPlayerDex(dex);
      setPlayerStrength(live.playerPowers.find((p) => p.id === 'STRENGTH')?.amount ?? 0);
      setSolverEnergy(live.energy);
      setEnemyHp(live.enemies[0]?.currentHp ?? 88);

      if (live.enemies.length > 0) {
        setAttacks(
          live.enemies.map((en, idx) => ({
            id: `live-enemy-${idx}`,
            label: en.name,
            baseDamage: en.intentDamage,
            hits: en.intentHits,
            enemyStrength: en.powers.find((p) => p.id === 'STRENGTH')?.amount ?? 0,
            enemyWeak: en.powers.some((p) => p.id === 'WEAK' && p.amount > 0),
            playerVulnerable: isVuln,
          })),
        );
      }
      setUseLivePiles(true);
      setManualDrawSize(live.drawPile.length);
      setManualDiscardSize(live.discardPile.length);
    } else {
      setPlayerBlock(0);
      setPlayerVuln(false);
      setPlayerFrail(false);
      setPlayerDex(0);
      setPlayerStrength(0);
      setSolverEnergy(3);
      setEnemyHp(run.actNumber === 1 ? 68 : run.actNumber === 2 ? 120 : 190);
      setUseLivePiles(false);
      const half = Math.max(4, Math.floor(run.deck.length * 0.55));
      setManualDrawSize(half);
      setManualDiscardSize(Math.max(0, run.deck.length - half));
      setAttacks([
        {
          id: 'atk-default-1',
          label: `Act ${run.actNumber} Threat`,
          baseDamage: run.actNumber === 1 ? 12 : run.actNumber === 2 ? 16 : 22,
          hits: run.actNumber >= 2 ? 2 : 1,
          enemyStrength: run.actNumber >= 2 ? 2 : 0,
          enemyWeak: false,
          playerVulnerable: false,
        },
      ]);
    }
  }, [run]);

  useEffect(() => {
    if (uniqueDeckCards.length > 0 && !uniqueDeckCards.some((c) => c.id === pinnedCardId)) {
      const preferred = uniqueDeckCards.find((c) => !/^STRIKE_|^DEFEND_/.test(c.id)) ?? uniqueDeckCards[0];
      setPinnedCardId(preferred.id);
    }
  }, [uniqueDeckCards, pinnedCardId]);

  // Synchronize global playerVulnerable flag into attack rows
  const effectiveAttacks = useMemo(
    () => attacks.map((a) => ({ ...a, playerVulnerable: playerVuln })),
    [attacks, playerVuln],
  );

  const damageResult = useMemo(
    () => calculateIncomingCombatMath(effectiveAttacks, playerHp, playerBlock),
    [effectiveAttacks, playerHp, playerBlock],
  );

  const effectiveBlockCard = useMemo(
    () => calculateBlockOutput(sampleCardBlock, playerDex, playerFrail),
    [sampleCardBlock, playerDex, playerFrail],
  );

  // Hypergeometric pile counts
  const pileCounts = useMemo(() => {
    const live = run.liveCombat;
    if (useLivePiles && live?.active) {
      return {
        mode: 'live' as const,
        drawSize: live.drawPile.length,
        discardSize: live.discardPile.length,
        draw: countByCategory(live.drawPile, codex, pinnedCardId),
        discard: countByCategory(live.discardPile, codex, pinnedCardId),
      };
    }

    const totalCounts = countByCategory(run.deck, codex, pinnedCardId);
    const totalDeck = Math.max(1, run.deck.length);
    const drawN = Math.max(0, Math.min(totalDeck, manualDrawSize));
    const discardN = Math.max(0, Math.min(totalDeck - drawN, manualDiscardSize));

    const splitCount = (k: number) => {
      const inDraw = Math.min(drawN, Math.round((k * drawN) / totalDeck));
      const inDiscard = Math.min(discardN, Math.max(0, k - inDraw));
      return { inDraw, inDiscard };
    };

    const blk = splitCount(totalCounts.block);
    const atk = splitCount(totalCounts.attack);
    const pwr = splitCount(totalCounts.power);
    const pin = splitCount(totalCounts.pinned);

    return {
      mode: 'estimated' as const,
      drawSize: drawN,
      discardSize: discardN,
      draw: { block: blk.inDraw, attack: atk.inDraw, power: pwr.inDraw, pinned: pin.inDraw },
      discard: {
        block: blk.inDiscard,
        attack: atk.inDiscard,
        power: pwr.inDiscard,
        pinned: pin.inDiscard,
      },
    };
  }, [useLivePiles, run.liveCombat, run.deck, codex, pinnedCardId, manualDrawSize, manualDiscardSize]);

  const drawOddsRows = useMemo(() => {
    const pinnedName = codex.getCard(pinnedCardId)?.name ?? formatDisplayName(pinnedCardId);
    const categories = [
      { key: 'block', label: 'Block Cards', dK: pileCounts.draw.block, sK: pileCounts.discard.block, badge: 'badge-steel' },
      { key: 'attack', label: 'Attack Cards', dK: pileCounts.draw.attack, sK: pileCounts.discard.attack, badge: 'badge-crimson' },
      { key: 'power', label: 'Power Cards', dK: pileCounts.draw.power, sK: pileCounts.discard.power, badge: 'badge-brass' },
      { key: 'pinned', label: `Pinned: ${pinnedName}`, dK: pileCounts.draw.pinned, sK: pileCounts.discard.pinned, badge: 'badge-sage' },
    ];

    return categories.map((cat) => ({
      ...cat,
      odds: calculateDrawOddsWithReshuffle(
        pileCounts.drawSize,
        cat.dK,
        pileCounts.discardSize,
        cat.sK,
        drawsToSimulate,
      ),
    }));
  }, [pileCounts, drawsToSimulate, pinnedCardId, codex]);

  // Deterministic Beam-Search Combat Turn Solver (<5ms on CPU)
  const solverHand = useMemo(() => {
    if (run.liveCombat?.active && run.liveCombat.hand.length > 0) {
      return run.liveCombat.hand;
    }
    return run.deck.slice(0, 5);
  }, [run.liveCombat, run.deck]);

  const turnSolution = useMemo(() => {
    const solverEnemies = effectiveAttacks.map((atk, idx) => ({
      id: atk.id,
      name: atk.label,
      hp: idx === 0 ? Math.max(1, enemyHp) : Math.max(1, Math.round(enemyHp * 0.7)),
      block: run.liveCombat?.enemies[idx]?.block ?? 0,
      intentDamage: atk.baseDamage,
      intentHits: atk.hits,
      strength: atk.enemyStrength,
      weak: atk.enemyWeak,
      vulnerable: false,
    }));

    return solveCombatTurn(
      solverHand,
      {
        hp: playerHp,
        maxHp: run.maxHp,
        block: playerBlock,
        energy: solverEnergy,
        stars: run.liveCombat?.stars ?? 0,
        strength: playerStrength,
        dexterity: playerDex,
        weak: false,
        vulnerable: playerVuln,
        frail: playerFrail,
      },
      solverEnemies,
      codex,
    );
  }, [
    effectiveAttacks,
    enemyHp,
    run.liveCombat,
    run.maxHp,
    solverHand,
    playerHp,
    playerBlock,
    solverEnergy,
    playerStrength,
    playerDex,
    playerVuln,
    playerFrail,
    codex,
  ]);

  const updateAttack = (id: string, patch: Partial<IncomingAttackInput>) => {
    setAttacks((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  return (
    <>
    <div className="grid-asymmetric">
      {/* Left: Exact Incoming Damage Calculator */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Calculator size={15} />
              Exact Incoming Damage Calculator
            </h2>
            <span className="panel-subtitle">
              Strength, Weak (0.75×), Vulnerable (1.5×), Frail (0.75×), per-hit floor, multi-hits
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() =>
              setAttacks((prev) => [
                ...prev,
                {
                  id: `atk-${Date.now()}`,
                  label: `Enemy ${prev.length + 1}`,
                  baseDamage: 10,
                  hits: 1,
                  enemyStrength: 0,
                  enemyWeak: false,
                  playerVulnerable: playerVuln,
                },
              ])
            }
          >
            <Plus size={13} />
            Add Attacker
          </button>
        </div>

        {/* Verdict / Lethal Alert Banner */}
        <div
          className={`verdict-banner ${
            damageResult.isLethal
              ? 'verdict-lethal'
              : damageResult.hpLoss === 0
                ? 'verdict-pick'
                : 'verdict-skip'
          }`}
        >
          <div>
            <div className="verdict-headline">
              {damageResult.isLethal
                ? `LETHAL INCOMING: ${damageResult.totalIncoming} DMG (${damageResult.hpLoss} HP LOSS)`
                : damageResult.hpLoss === 0
                  ? `FULL BLOCKED — 0 HP LOSS`
                  : `TAKING ${damageResult.hpLoss} HP LOSS (${damageResult.remainingHp} HP REMAINING)`}
            </div>
            <div className="stone" style={{ fontSize: 12.5 }}>
              Need <strong className="mono">{damageResult.blockNeededForZeroLoss}</strong> more Block
              for 0 HP loss
              {damageResult.isLethal
                ? ` · Need at least ${damageResult.minBlockToSurvive} Block to survive at 1 HP`
                : ''}
            </div>
          </div>
          {damageResult.isLethal ? (
            <span className="badge badge-crimson" style={{ fontSize: 12, padding: '5px 10px' }}>
              <AlertTriangle size={14} /> LETHAL
            </span>
          ) : (
            <span className="badge badge-steel" style={{ fontSize: 12, padding: '5px 10px' }}>
              <Shield size={14} /> {damageResult.totalIncoming} IN
            </span>
          )}
        </div>

        {/* Player Defenses Row */}
        <div className="kpi-grid" style={{ marginBottom: 12 }}>
          <label className="kpi-box">
            <span className="kpi-label">Player HP</span>
            <input
              type="number"
              className="input input-mono"
              style={{ width: '100%', marginTop: 4 }}
              min={0}
              value={playerHp}
              onChange={(e) => setPlayerHp(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
          <label className="kpi-box">
            <span className="kpi-label">Current Block</span>
            <input
              type="number"
              className="input input-mono"
              style={{ width: '100%', marginTop: 4 }}
              min={0}
              value={playerBlock}
              onChange={(e) => setPlayerBlock(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
          <label className="kpi-box">
            <span className="kpi-label">Dexterity</span>
            <input
              type="number"
              className="input input-mono"
              style={{ width: '100%', marginTop: 4 }}
              value={playerDex}
              onChange={(e) => setPlayerDex(Number(e.target.value) || 0)}
            />
          </label>
          <div className="kpi-box">
            <span className="kpi-label">Debuffs on Player</span>
            <div className="chip-row" style={{ marginTop: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${playerVuln ? 'btn-danger' : ''}`}
                onClick={() => setPlayerVuln((v) => !v)}
              >
                Vuln 1.5×
              </button>
              <button
                type="button"
                className={`btn btn-sm ${playerFrail ? 'btn-active' : ''}`}
                onClick={() => setPlayerFrail((v) => !v)}
              >
                Frail 0.75×
              </button>
            </div>
          </div>
        </div>

        {/* Enemy Attack Rows */}
        <table className="data-table">
          <thead>
            <tr>
              <th>Enemy</th>
              <th>Base</th>
              <th>Hits</th>
              <th>Enemy Str</th>
              <th>Weak</th>
              <th style={{ textAlign: 'right' }}>Result</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {attacks.map((atk, idx) => {
              const res = damageResult.attacks[idx];
              return (
                <tr key={atk.id}>
                  <td>
                    <input
                      type="text"
                      className="input"
                      style={{ width: 118 }}
                      value={atk.label}
                      onChange={(e) => updateAttack(atk.id, { label: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      className="input input-mono"
                      style={{ width: 62 }}
                      min={0}
                      value={atk.baseDamage}
                      onChange={(e) =>
                        updateAttack(atk.id, { baseDamage: Math.max(0, Number(e.target.value) || 0) })
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      className="input input-mono"
                      style={{ width: 54 }}
                      min={1}
                      max={15}
                      value={atk.hits}
                      onChange={(e) =>
                        updateAttack(atk.id, { hits: Math.max(1, Number(e.target.value) || 1) })
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      className="input input-mono"
                      style={{ width: 58 }}
                      value={atk.enemyStrength}
                      onChange={(e) =>
                        updateAttack(atk.id, { enemyStrength: Number(e.target.value) || 0 })
                      }
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`btn btn-sm ${atk.enemyWeak ? 'btn-active' : ''}`}
                      onClick={() => updateAttack(atk.id, { enemyWeak: !atk.enemyWeak })}
                    >
                      {atk.enemyWeak ? '0.75×' : 'No'}
                    </button>
                  </td>
                  <td style={{ textAlign: 'right' }} className="mono">
                    <strong>{res?.totalDamage ?? 0}</strong>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {res?.perHitDamage ?? 0} × {res?.hits ?? 1}
                    </div>
                  </td>
                  <td>
                    {attacks.length > 1 && (
                      <button
                        type="button"
                        className="chip-action"
                        title="Remove attacker"
                        onClick={() => setAttacks((prev) => prev.filter((a) => a.id !== atk.id))}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Frail / Dexterity Block Card Preview */}
        <div
          className="panel"
          style={{
            marginTop: 12,
            padding: '10px 12px',
            background: 'var(--bg-inset)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={14} color="var(--steel)" />
            <span style={{ fontSize: 12.5 }}>Block Card Output Check:</span>
            <input
              type="number"
              className="input input-mono"
              style={{ width: 64 }}
              min={0}
              value={sampleCardBlock}
              onChange={(e) => setSampleCardBlock(Math.max(0, Number(e.target.value) || 0))}
            />
            <span className="muted" style={{ fontSize: 12 }}>
              base {playerDex !== 0 ? `${playerDex > 0 ? '+' : ''}${playerDex} Dex` : ''}{' '}
              {playerFrail ? '× 0.75 Frail' : ''}
            </span>
          </div>
          <span className="badge badge-steel mono" style={{ fontSize: 13 }}>
            Yields {effectiveBlockCard} Block
          </span>
        </div>
      </section>

      {/* Right: Exact Hypergeometric Draw Odds (with Reshuffle) */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Dices size={15} />
              Hypergeometric Draw Odds
            </h2>
            <span className="panel-subtitle">
              Exact without-replacement probability + Discard Pile reshuffle math
            </span>
          </div>
          {run.liveCombat?.active && (
            <button
              type="button"
              className={`btn btn-sm ${useLivePiles ? 'btn-active' : ''}`}
              onClick={() => setUseLivePiles((v) => !v)}
            >
              {useLivePiles ? 'Live Piles' : 'Manual Split'}
            </button>
          )}
        </div>

        {/* Controls */}
        <div className="grid-2" style={{ marginBottom: 12 }}>
          <label className="kpi-box">
            <span className="kpi-label">Next Draws (1–10)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <input
                type="range"
                className="range-slider"
                style={{ flex: 1 }}
                min={1}
                max={10}
                value={drawsToSimulate}
                onChange={(e) => setDrawsToSimulate(Number(e.target.value))}
              />
              <span className="mono" style={{ fontSize: 16, fontWeight: 700, color: 'var(--brass-bright)' }}>
                {drawsToSimulate}
              </span>
            </div>
          </label>

          <label className="kpi-box">
            <span className="kpi-label">Pinned Target Card</span>
            <select
              className="select"
              style={{ width: '100%', marginTop: 4 }}
              value={pinnedCardId}
              onChange={(e) => setPinnedCardId(e.target.value)}
            >
              {uniqueDeckCards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Pile Size Controls */}
        <div className="grid-2" style={{ marginBottom: 12 }}>
          <label className="kpi-box">
            <span className="kpi-label">
              Draw Pile ({pileCounts.mode === 'live' ? 'Live' : 'Adjustable'})
            </span>
            {pileCounts.mode === 'live' ? (
              <div className="kpi-value">{pileCounts.drawSize} cards</div>
            ) : (
              <input
                type="number"
                className="input input-mono"
                style={{ width: '100%', marginTop: 4 }}
                min={0}
                max={run.deck.length}
                value={manualDrawSize}
                onChange={(e) => {
                  const v = Math.max(0, Math.min(run.deck.length, Number(e.target.value) || 0));
                  setManualDrawSize(v);
                  setManualDiscardSize(Math.max(0, run.deck.length - v));
                }}
              />
            )}
          </label>
          <label className="kpi-box">
            <span className="kpi-label">
              Discard Pile ({pileCounts.mode === 'live' ? 'Live' : 'Adjustable'})
            </span>
            {pileCounts.mode === 'live' ? (
              <div className="kpi-value">{pileCounts.discardSize} cards</div>
            ) : (
              <input
                type="number"
                className="input input-mono"
                style={{ width: '100%', marginTop: 4 }}
                min={0}
                max={run.deck.length}
                value={manualDiscardSize}
                onChange={(e) =>
                  setManualDiscardSize(Math.max(0, Math.min(run.deck.length, Number(e.target.value) || 0)))
                }
              />
            )}
          </label>
        </div>

        {drawsToSimulate > pileCounts.drawSize && pileCounts.discardSize > 0 && (
          <div className="pattern-box" style={{ marginBottom: 10 }}>
            <strong>Reshuffle Triggered:</strong> Draws all {pileCounts.drawSize} Draw Pile cards,
            then reshuffles {pileCounts.discardSize} Discard cards to draw{' '}
            {Math.min(drawsToSimulate - pileCounts.drawSize, pileCounts.discardSize)} more.
          </div>
        )}

        <table className="data-table">
          <thead>
            <tr>
              <th>Category</th>
              <th>Draw / Disc</th>
              <th style={{ textAlign: 'right' }}>≥1 Hit</th>
              <th style={{ textAlign: 'right' }}>≥2 Hits</th>
              <th style={{ textAlign: 'right' }}>E[X]</th>
            </tr>
          </thead>
          <tbody>
            {drawOddsRows.map((row) => (
              <tr key={row.key}>
                <td>
                  <span className={`badge ${row.badge}`}>{row.label}</span>
                </td>
                <td className="mono muted">
                  {row.dK} / {row.sK}
                </td>
                <td
                  className="mono"
                  style={{
                    textAlign: 'right',
                    fontWeight: 700,
                    color:
                      row.odds.probAtLeastOne >= 0.75
                        ? 'var(--sage)'
                        : row.odds.probAtLeastOne >= 0.45
                          ? 'var(--brass-bright)'
                          : 'var(--ochre)',
                  }}
                >
                  {formatPercent(row.odds.probAtLeastOne)}
                </td>
                <td className="mono stone" style={{ textAlign: 'right' }}>
                  {formatPercent(row.odds.probAtLeastTwo)}
                </td>
                <td className="mono" style={{ textAlign: 'right' }}>
                  {row.odds.expectedCopies.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {run.liveCombat?.active && (
          <div style={{ marginTop: 12 }}>
            <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', marginBottom: 6 }}>
              <Swords size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
              Current Live Hand ({run.liveCombat.hand.length}) · Draw ({run.liveCombat.drawPile.length}) · Discard ({run.liveCombat.discardPile.length})
            </div>
            <div className="deck-chips">
              {run.liveCombat.hand.map((c) => (
                <span key={c.uid} className={`deck-chip ${c.upgraded ? 'upgraded' : ''}`}>
                  {codex.getCard(c.id)?.name ?? formatDisplayName(c.id)}
                  {c.upgraded ? '+' : ''}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>

    {/* Beam-Search Combat Turn Solver (0 VRAM, <5ms CPU play-order optimizer) */}
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">
            <Cpu size={15} />
            Beam-Search Combat Turn Solver
          </h2>
          <span className="panel-subtitle">
            Deterministic play-order optimizer (buff/Vulnerable sequencing, lethal check &amp; HP preservation) ·{' '}
            {turnSolution.statesExplored} lines searched in {turnSolution.solveTimeMs}ms (0% GPU)
          </span>
        </div>
        <div className="chip-row">
          <label className="metric-pill">
            <span>Energy</span>
            <input
              type="number"
              className="input input-mono"
              style={{ width: 46, padding: '2px 5px' }}
              min={0}
              max={10}
              value={solverEnergy}
              onChange={(e) => setSolverEnergy(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
          <label className="metric-pill">
            <span>Str</span>
            <input
              type="number"
              className="input input-mono"
              style={{ width: 46, padding: '2px 5px' }}
              value={playerStrength}
              onChange={(e) => setPlayerStrength(Number(e.target.value) || 0)}
            />
          </label>
          <label className="metric-pill">
            <span>Target HP</span>
            <input
              type="number"
              className="input input-mono"
              style={{ width: 58, padding: '2px 5px' }}
              min={1}
              value={enemyHp}
              onChange={(e) => setEnemyHp(Math.max(1, Number(e.target.value) || 1))}
            />
          </label>
        </div>
      </div>

      <div
        className={`verdict-banner ${
          turnSolution.bestLine.isLethal || turnSolution.bestLine.hpLoss === 0
            ? 'verdict-pick'
            : 'verdict-skip'
        }`}
      >
        <div>
          <div className="verdict-headline" style={{ fontSize: 14.5 }}>
            #1 OPTIMAL LINE: {turnSolution.bestLine.summary}
          </div>
          <div className="stone" style={{ fontSize: 12 }}>
            Hand evaluated ({run.liveCombat?.active ? 'Live Hand' : 'Sample 5-card draw from deck'}):{' '}
            {solverHand
              .map((c) => `${codex.getCard(c.id)?.name ?? formatDisplayName(c.id)}${c.upgraded ? '+' : ''}`)
              .join(', ')}
          </div>
        </div>
        <span
          className={`badge ${
            turnSolution.bestLine.isLethal
              ? 'badge-sage'
              : turnSolution.bestLine.hpLoss === 0
                ? 'badge-steel'
                : 'badge-brass'
          }`}
        >
          {turnSolution.bestLine.isLethal
            ? 'EXACT LETHAL'
            : turnSolution.bestLine.hpLoss === 0
              ? '0 HP LOSS'
              : `${turnSolution.bestLine.hpLoss} HP LOSS`}
        </span>
      </div>

      <table className="data-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Ordered Card Sequence</th>
            <th style={{ textAlign: 'right' }}>Damage</th>
            <th style={{ textAlign: 'right' }}>Block</th>
            <th style={{ textAlign: 'right' }}>HP Loss</th>
            <th style={{ textAlign: 'right' }}>Energy Left</th>
          </tr>
        </thead>
        <tbody>
          {turnSolution.topLines.map((line, idx) => (
            <tr key={idx}>
              <td>
                <span className={`badge ${idx === 0 ? 'badge-sage' : 'badge-muted'}`}>
                  #{idx + 1}
                </span>
              </td>
              <td>
                {line.steps.length === 0 ? (
                  <span className="muted">End Turn</span>
                ) : (
                  <span>
                    {line.steps.map((s, si) => (
                      <span key={`${s.cardUid}-${si}`}>
                        {si > 0 ? ' → ' : ''}
                        <strong>{s.cardName}</strong>
                        <span className="muted" style={{ fontSize: 11 }}>
                          {' '}
                          ({s.effectNote})
                        </span>
                      </span>
                    ))}
                  </span>
                )}
              </td>
              <td className="mono" style={{ textAlign: 'right', color: 'var(--crimson)' }}>
                {line.totalDamageDealt}
              </td>
              <td className="mono" style={{ textAlign: 'right', color: 'var(--steel)' }}>
                +{line.totalBlockGained}
              </td>
              <td
                className="mono"
                style={{
                  textAlign: 'right',
                  fontWeight: 700,
                  color: line.hpLoss === 0 ? 'var(--sage)' : 'var(--ochre)',
                }}
              >
                {line.hpLoss}
              </td>
              <td className="mono muted" style={{ textAlign: 'right' }}>
                {line.energyLeft}E
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
    </>
  );
};
