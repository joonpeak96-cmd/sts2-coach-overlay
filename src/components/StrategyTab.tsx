import React, { useMemo, useState } from 'react';
import { Coins, Crown, Flame, Hammer, Heart, Sparkles } from 'lucide-react';
import type { DeckAnalysis } from '../engine/draftEngine';
import {
  evaluateAncientBlessings,
  evaluateCampfireDecision,
  evaluateShopStrategy,
} from '../engine/strategyEngine';
import type { RunState } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';

interface StrategyTabProps {
  run: RunState;
  codex: CodexIndex;
  analysis: DeckAnalysis;
}

const ANCIENT_ORDER = [
  'NEOW',
  'DARV',
  'TEZCATARA',
  'PAEL',
  'NONUPEIPE',
  'OROBAS',
  'TANX',
  'VAKUU',
];

export const StrategyTab: React.FC<StrategyTabProps> = ({ run, codex, analysis }) => {
  const [selectedAncientId, setSelectedAncientId] = useState<string>('NEOW');
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const campfire = useMemo(
    () => evaluateCampfireDecision(run, codex, analysis),
    [run, codex, analysis],
  );

  const shop = useMemo(
    () => evaluateShopStrategy(run, codex, analysis),
    [run, codex, analysis],
  );

  const orderedAncients = useMemo(() => {
    return ANCIENT_ORDER.map((id) => codex.ancientsById.get(id)).filter(Boolean);
  }, [codex]);

  const ancientAdvice = useMemo(
    () => evaluateAncientBlessings(selectedAncientId, run, codex, analysis),
    [selectedAncientId, run, codex, analysis],
  );

  const toggleCompare = (relicId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(relicId)) return prev.filter((id) => id !== relicId);
      if (prev.length >= 3) return [...prev.slice(1), relicId];
      return [...prev, relicId];
    });
  };

  const comparedItems = useMemo(() => {
    if (!ancientAdvice) return [];
    const byId = new Map(ancientAdvice.rankedOptions.map((o) => [o.relicId, o]));
    return compareIds
      .map((id) => byId.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.contextualScore - a.contextualScore);
  }, [ancientAdvice, compareIds]);

  return (
    <>
      {/* Top Row: Campfire Advisor & Shop Gold Efficiency */}
      <div className="grid-2">
        {/* Campfire Rest vs Smith Advisor */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                <Flame size={15} />
                Campfire: Rest vs. Smith Advisor
              </h2>
              <span className="panel-subtitle">
                HP%, Ascension {run.ascension}, Act {run.actNumber}, Campfire relics &amp; #1 Smith target
              </span>
            </div>
            <span
              className={`badge ${
                campfire.verdict === 'SMITH'
                  ? 'badge-sage'
                  : campfire.verdict === 'REST'
                    ? 'badge-crimson'
                    : 'badge-brass'
              }`}
            >
              {campfire.verdict}
            </span>
          </div>

          <div
            className={`verdict-banner ${
              campfire.verdict === 'SMITH'
                ? 'verdict-pick'
                : campfire.verdict === 'REST'
                  ? 'verdict-lethal'
                  : 'verdict-skip'
            }`}
          >
            <div>
              <div className="verdict-headline">{campfire.headline}</div>
              <div className="stone" style={{ fontSize: 12 }}>
                Current HP: <strong className="mono">{campfire.hpPercent}%</strong> ({run.currentHp}/
                {run.maxHp}) · Rest restores{' '}
                <strong className="mono">+{campfire.healAmount} HP</strong> (→ {campfire.postRestHp}
                /{run.maxHp})
              </div>
            </div>
            {campfire.verdict === 'SMITH' ? (
              <Hammer size={18} color="var(--sage)" />
            ) : (
              <Heart size={18} color="var(--crimson)" />
            )}
          </div>

          <ul className="reason-list" style={{ marginBottom: 10 }}>
            {campfire.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>

          {campfire.activeCampfireRelics.length > 0 && (
            <div className="pattern-box">
              <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase', marginBottom: 4 }}>
                Active Campfire Relics Detected
              </div>
              {campfire.activeCampfireRelics.map((rel) => (
                <div key={rel.id} style={{ fontSize: 12 }}>
                  <strong style={{ color: 'var(--brass-bright)' }}>{rel.name}:</strong> {rel.effect}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Shop Gold Efficiency Guide */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                <Coins size={15} />
                Shop Gold Efficiency Guide
              </h2>
              <span className="panel-subtitle">
                Live budget priorities for <strong className="mono">{shop.gold}g</strong>
              </span>
            </div>
            {shop.discountNote && <span className="badge badge-sage">Discount Active</span>}
          </div>

          {shop.discountNote && (
            <div className="pattern-box" style={{ marginBottom: 10 }}>
              {shop.discountNote}
            </div>
          )}

          <table className="data-table">
            <thead>
              <tr>
                <th>Purchase</th>
                <th>Cost</th>
                <th>Priority</th>
              </tr>
            </thead>
            <tbody>
              {shop.items.map((item) => (
                <tr key={item.category}>
                  <td>
                    <strong>{item.category}:</strong> {item.action}
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      {item.rationale}
                    </div>
                  </td>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                    <span style={{ color: item.affordable ? 'var(--brass-bright)' : 'var(--ash)' }}>
                      {item.estimatedGold}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        item.priority === 'HIGH'
                          ? 'badge-sage'
                          : item.priority === 'MEDIUM'
                            ? 'badge-brass'
                            : 'badge-muted'
                      }`}
                    >
                      {item.priority}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* 8-Ancient Blessing Comparator */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Crown size={15} />
              8-Ancient Blessing Comparator
            </h2>
            <span className="panel-subtitle">
              Empirical Spire Codex relic scores blended with your live HP, deck size, and Act · Click
              up to 3 options to compare side-by-side
            </span>
          </div>
          {compareIds.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setCompareIds([])}
            >
              Clear 3-Pick Comparison ({compareIds.length}/3)
            </button>
          )}
        </div>

        <div className="subtabs" style={{ marginBottom: 12 }}>
          {orderedAncients.map((anc) => {
            if (!anc) return null;
            return (
              <button
                key={anc.id}
                type="button"
                className={`btn btn-sm ${selectedAncientId === anc.id ? 'btn-active' : ''}`}
                onClick={() => {
                  setSelectedAncientId(anc.id);
                  setCompareIds([]);
                }}
              >
                {anc.name}
              </button>
            );
          })}
        </div>

        {ancientAdvice && (
          <>
            <div className="pattern-box" style={{ marginBottom: 12 }}>
              <div className="compact-row">
                <div>
                  <strong style={{ color: 'var(--brass-bright)', fontFamily: 'var(--font-display)' }}>
                    {ancientAdvice.ancient.name}
                  </strong>{' '}
                  <span className="badge badge-muted" style={{ marginLeft: 6 }}>
                    {ancientAdvice.ancient.selection}
                  </span>
                </div>
                {ancientAdvice.topRecommendation && (
                  <span className="badge badge-sage">
                    <Sparkles size={11} /> Top Pool Pick: {ancientAdvice.topRecommendation.name} (
                    {ancientAdvice.topRecommendation.contextualScore})
                  </span>
                )}
              </div>
              <div className="stone" style={{ marginTop: 4 }}>
                {ancientAdvice.ancient.description}
              </div>
            </div>

            {comparedItems.length > 0 && (
              <div className="verdict-banner verdict-pick" style={{ marginBottom: 12 }}>
                <div style={{ width: '100%' }}>
                  <div className="verdict-headline" style={{ fontSize: 14, marginBottom: 6 }}>
                    Offered Blessing Comparison — Best Choice: {comparedItems[0].name} (
                    {comparedItems[0].contextualScore}/100)
                  </div>
                  <div className="grid-3">
                    {comparedItems.map((opt, idx) => (
                      <div key={opt.relicId} className="kpi-box">
                        <div className="compact-row">
                          <strong>{opt.name}</strong>
                          <span className={`badge ${idx === 0 ? 'badge-sage' : 'badge-muted'}`}>
                            {idx === 0 ? 'PICK' : `${opt.contextualScore}`}
                          </span>
                        </div>
                        <div className="stone" style={{ fontSize: 11.5, marginTop: 4 }}>
                          {opt.description}
                        </div>
                        <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                          Codex {opt.codexScore}
                          {opt.codexWinRate !== null ? ` · ${opt.codexWinRate.toFixed(1)}% WR` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <table className="data-table">
              <thead>
                <tr>
                  <th>Blessing / Relic</th>
                  <th>Pool &amp; Effect</th>
                  <th style={{ textAlign: 'right' }}>Codex</th>
                  <th style={{ textAlign: 'right' }}>Live EV</th>
                  <th>Tier</th>
                  <th style={{ textAlign: 'right' }}>Compare</th>
                </tr>
              </thead>
              <tbody>
                {ancientAdvice.rankedOptions.map((opt) => {
                  const isSelected = compareIds.includes(opt.relicId);
                  return (
                    <tr key={`${opt.poolName}-${opt.relicId}`}>
                      <td>
                        <strong>{opt.name}</strong>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {opt.poolName}
                        </div>
                      </td>
                      <td>
                        <div className="stone" style={{ fontSize: 12 }}>
                          {opt.description}
                        </div>
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                          {opt.contextNote}
                          {opt.condition ? ` · Condition: ${opt.condition}` : ''}
                        </div>
                      </td>
                      <td className="mono" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {opt.codexScore}
                        {opt.codexWinRate !== null && (
                          <div className="muted" style={{ fontSize: 11 }}>
                            {opt.codexWinRate.toFixed(1)}%
                          </div>
                        )}
                      </td>
                      <td
                        className="mono"
                        style={{
                          textAlign: 'right',
                          fontWeight: 700,
                          color:
                            opt.contextualScore >= 76
                              ? 'var(--sage)'
                              : opt.contextualScore >= 56
                                ? 'var(--brass-bright)'
                                : 'var(--ochre)',
                        }}
                      >
                        {opt.contextualScore}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            opt.verdictTag === 'TOP PICK'
                              ? 'badge-sage'
                              : opt.verdictTag === 'SOLID'
                                ? 'badge-brass'
                                : opt.verdictTag === 'SITUATIONAL'
                                  ? 'badge-ochre'
                                  : 'badge-crimson'
                          }`}
                        >
                          {opt.verdictTag}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${isSelected ? 'btn-active' : ''}`}
                          onClick={() => toggleCompare(opt.relicId)}
                        >
                          {isSelected ? 'Selected' : 'Compare'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>
    </>
  );
};
