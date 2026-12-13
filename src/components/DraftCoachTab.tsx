import React, { useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Flame,
  Plus,
  Scissors,
  Search,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DeckAnalysis, DraftRecommendation } from '../engine/draftEngine';
import type { CodexCard } from '../types/codex';
import type { RunState } from '../types/run';
import { characterColorKey, type CodexIndex } from '../utils/codexLookup';
import { formatDisplayName } from '../utils/formatText';

interface DraftCoachTabProps {
  run: RunState;
  codex: CodexIndex;
  analysis: DeckAnalysis;
  draft: DraftRecommendation;
  offeredCards: string[];
  onChangeOfferedCard: (slotIndex: number, cardId: string) => void;
  onAddCardToDeck: (cardId: string) => void;
  onToggleUpgradeCard: (uid: string) => void;
  onRemoveCardFromDeck: (uid: string) => void;
}

interface CardSearchPickerProps {
  codex: CodexIndex;
  characterColor: string;
  selectedCardId: string;
  placeholder: string;
  onSelect: (cardId: string) => void;
}

const CardSearchPicker: React.FC<CardSearchPickerProps> = ({
  codex,
  characterColor,
  selectedCardId,
  placeholder,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const selectedCard = selectedCardId ? codex.getCard(selectedCardId) : undefined;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = codex.snapshot.cards;
    const filtered: CodexCard[] = [];

    for (const card of all) {
      if (
        !q ||
        card.name.toLowerCase().includes(q) ||
        card.id.toLowerCase().includes(q) ||
        card.color.toLowerCase().includes(q) ||
        card.type.toLowerCase().includes(q)
      ) {
        filtered.push(card);
      }
    }

    // Prioritize current character cards, then colorless, then alphabetical
    filtered.sort((a, b) => {
      const aOwn = a.color === characterColor ? 0 : a.color === 'colorless' ? 1 : 2;
      const bOwn = b.color === characterColor ? 0 : b.color === 'colorless' ? 1 : 2;
      if (aOwn !== bOwn) return aOwn - bOwn;
      const aScore = codex.getCardScore(a.id)?.score ?? 0;
      const bScore = codex.getCardScore(b.id)?.score ?? 0;
      if (!q && bScore !== aScore) return bScore - aScore;
      return a.name.localeCompare(b.name);
    });

    return filtered.slice(0, 32);
  }, [codex, characterColor, query]);

  return (
    <div className="card-search-box">
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <Search
          size={13}
          style={{ position: 'absolute', left: 9, color: 'var(--ash)', pointerEvents: 'none' }}
        />
        <input
          type="text"
          className="input"
          style={{ width: '100%', paddingLeft: 28, paddingRight: 26 }}
          placeholder={selectedCard ? `${selectedCard.name} (${selectedCard.color})` : placeholder}
          value={open ? query : selectedCard ? selectedCard.name : query}
          onFocus={() => {
            setQuery('');
            setOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => setOpen(false), 160);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
        />
        {selectedCardId && (
          <button
            type="button"
            className="chip-action"
            style={{ position: 'absolute', right: 7 }}
            title="Clear slot"
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect('');
              setQuery('');
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {open && (
        <div className="card-dropdown">
          {matches.length === 0 ? (
            <div style={{ padding: '8px 10px', color: 'var(--ash)', fontSize: 12 }}>
              No matching cards among all {codex.snapshot.cards.length} STS2 cards.
            </div>
          ) : (
            matches.map((c) => {
              const sc = codex.getCardScore(c.id)?.score;
              return (
                <button
                  key={c.id}
                  type="button"
                  className="card-dropdown-item"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelect(c.id);
                    setQuery('');
                    setOpen(false);
                  }}
                >
                  <span>
                    <strong>{c.name}</strong>{' '}
                    <span className="muted">
                      · {c.color} · {c.type}
                    </span>
                  </span>
                  <span className="mono" style={{ color: 'var(--brass-bright)' }}>
                    {c.is_x_cost ? 'X' : c.cost ?? '-'}E{sc !== undefined ? ` · ${sc}` : ''}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

export const DraftCoachTab: React.FC<DraftCoachTabProps> = ({
  run,
  codex,
  analysis,
  draft,
  offeredCards,
  onChangeOfferedCard,
  onAddCardToDeck,
  onToggleUpgradeCard,
  onRemoveCardFromDeck,
}) => {
  const charColor = characterColorKey(run.characterId);
  const evalById = useMemo(
    () => new Map(draft.evaluations.map((e) => [e.cardId, e])),
    [draft.evaluations],
  );

  return (
    <>
      {/* Reward Comparator Panel */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Sparkles size={15} />
              3-Card Reward Comparator
            </h2>
            <span className="panel-subtitle">
              Search all {codex.snapshot.cards.length} Spire Codex cards · Dynamic Skip Threshold
              scaled by Act {run.actNumber} &amp; {analysis.deckSize}-card deck
            </span>
          </div>
          <div className="chip-row">
            <span className="badge badge-brass">Skip Threshold: {draft.skipThreshold}</span>
            <span className="badge badge-muted">Weakest: {analysis.weakestPillar.label}</span>
          </div>
        </div>

        <div
          className={`verdict-banner ${
            draft.verdict === 'PICK' ? 'verdict-pick' : 'verdict-skip'
          }`}
        >
          <div>
            <div className="verdict-headline">{draft.headline}</div>
            <div className="stone" style={{ fontSize: 12.5 }}>
              {draft.rationale}
            </div>
          </div>
          <span
            className={`badge ${draft.verdict === 'PICK' ? 'badge-sage' : 'badge-ochre'}`}
            style={{ fontSize: 12, padding: '5px 10px' }}
          >
            {draft.verdict === 'PICK' ? <CheckCircle2 size={14} /> : <SkipForward size={14} />}
            {draft.verdict}
          </span>
        </div>

        <div className="grid-3">
          {[0, 1, 2].map((slotIdx) => {
            const cardId = offeredCards[slotIdx] || '';
            const evalItem = cardId ? evalById.get(cardId) : undefined;
            const card = evalItem?.card ?? (cardId ? codex.getCard(cardId) : undefined);
            const isWinner = draft.verdict === 'PICK' && draft.bestCardId === cardId && Boolean(cardId);

            return (
              <div
                key={slotIdx}
                className={`reward-slot ${isWinner ? 'is-winner' : ''}`}
              >
                <div className="compact-row">
                  <span className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>
                    Reward Slot {slotIdx + 1}
                  </span>
                  {isWinner && <span className="badge badge-sage">BEST PICK</span>}
                  {!isWinner && evalItem && (
                    <span
                      className={`badge ${
                        evalItem.compositeScore >= draft.skipThreshold
                          ? 'badge-brass'
                          : 'badge-muted'
                      }`}
                    >
                      {evalItem.compositeScore >= draft.skipThreshold ? 'Playable' : 'Below Skip'}
                    </span>
                  )}
                </div>

                <CardSearchPicker
                  codex={codex}
                  characterColor={charColor}
                  selectedCardId={cardId}
                  placeholder="Search 595 STS2 cards..."
                  onSelect={(id) => onChangeOfferedCard(slotIdx, id)}
                />

                {card && evalItem ? (
                  <>
                    <div className="compact-row">
                      <div className="chip-row">
                        <span className="badge badge-muted">{card.type}</span>
                        <span className="badge badge-muted">{card.rarity}</span>
                        <span className="badge badge-brass">
                          {card.is_x_cost ? 'X' : card.cost ?? 0}E
                          {card.star_cost ? ` · ${card.star_cost}★` : ''}
                        </span>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span
                          className="mono"
                          style={{
                            fontSize: 20,
                            fontWeight: 700,
                            color:
                              evalItem.compositeScore >= draft.skipThreshold
                                ? 'var(--sage)'
                                : 'var(--ochre)',
                          }}
                        >
                          {evalItem.compositeScore}
                        </span>
                        <span className="muted mono" style={{ fontSize: 11 }}>
                          /100
                        </span>
                      </div>
                    </div>

                    <p className="card-desc">{card.description}</p>

                    <div className="chip-row" style={{ fontSize: 11.5 }}>
                      <span className="badge badge-muted">
                        Codex {evalItem.codexScore}
                      </span>
                      {evalItem.codexWinRate !== null && (
                        <span className="badge badge-steel">
                          {evalItem.codexWinRate.toFixed(1)}% WR
                        </span>
                      )}
                      {evalItem.needFitBonus !== 0 && (
                        <span
                          className={`badge ${
                            evalItem.needFitBonus > 0 ? 'badge-sage' : 'badge-crimson'
                          }`}
                        >
                          Fit {evalItem.needFitBonus > 0 ? `+${evalItem.needFitBonus}` : evalItem.needFitBonus}
                        </span>
                      )}
                      {evalItem.synergyBonus > 0 && (
                        <span className="badge badge-brass">Syn +{evalItem.synergyBonus}</span>
                      )}
                    </div>

                    <ul className="reason-list">
                      {evalItem.reasons.slice(0, 4).map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>

                    <div style={{ marginTop: 'auto', paddingTop: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ width: '100%' }}
                        onClick={() => onAddCardToDeck(card.id)}
                      >
                        <Plus size={13} />
                        Draft {card.name} into Deck
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="muted" style={{ fontSize: 12, padding: '18px 4px', textAlign: 'center' }}>
                    Choose a card to evaluate against your deck &amp; Codex stats.
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 6 Deck Health Pillars */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">6 Deck Health Pillars</h2>
            <span className="panel-subtitle">
              {analysis.attackCount} Attacks · {analysis.skillCount} Skills · {analysis.powerCount}{' '}
              Powers · Avg Cost {analysis.avgCost}E
            </span>
          </div>
          <div className="chip-row">
            {analysis.archetypes.length > 0 ? (
              analysis.archetypes.map((arch) => (
                <span key={arch.name} className="badge badge-brass" title={arch.description}>
                  {arch.name} · {arch.confidence}%
                </span>
              ))
            ) : (
              <span className="badge badge-muted">Open / Flexible Shell</span>
            )}
          </div>
        </div>

        <div className="grid-6">
          {analysis.pillars.map((pillar) => (
            <div key={pillar.key} className="pillar-card">
              <div className="pillar-head">
                <span style={{ fontWeight: 600 }}>{pillar.label}</span>
                <span
                  className="pillar-score"
                  style={{
                    color:
                      pillar.status === 'strong'
                        ? 'var(--sage)'
                        : pillar.status === 'solid'
                          ? 'var(--brass-bright)'
                          : pillar.status === 'thin'
                            ? 'var(--ochre)'
                            : 'var(--crimson)',
                  }}
                >
                  {pillar.score}
                </span>
              </div>
              <div className="bar-track">
                <div
                  className={`bar-fill bar-${pillar.status}`}
                  style={{ width: `${pillar.score}%` }}
                />
              </div>
              <div className="stone" style={{ fontSize: 11.5 }}>
                {pillar.summary}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Campfire Smith & Shop Removal Priorities */}
      <div className="grid-2">
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Flame size={15} />
              Campfire Smith Upgrade Priorities
            </h2>
            <span className="panel-subtitle">Top unupgraded targets</span>
          </div>

          {analysis.upgradePriorities.length === 0 ? (
            <div className="stone" style={{ fontSize: 12.5 }}>
              Every eligible card in this deck is already upgraded.
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Card</th>
                  <th>Upgrade Delta</th>
                  <th style={{ textAlign: 'right' }}>Priority</th>
                </tr>
              </thead>
              <tbody>
                {analysis.upgradePriorities.map((item) => (
                  <tr key={item.card.uid}>
                    <td>
                      <strong>{item.name}</strong>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {item.reason}
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-brass">{item.deltaSummary}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="mono" style={{ color: 'var(--sage)', fontWeight: 600 }}>
                        {item.score}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Scissors size={15} />
              Shop Card Removal Priorities
            </h2>
            <span className="panel-subtitle">Trim bloat to boost draw odds</span>
          </div>

          {analysis.removalPriorities.length === 0 ? (
            <div className="stone" style={{ fontSize: 12.5 }}>
              Deck is already clean with no high-priority cuts.
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Card</th>
                  <th>Why Remove</th>
                  <th style={{ textAlign: 'right' }}>Priority</th>
                </tr>
              </thead>
              <tbody>
                {analysis.removalPriorities.map((item) => (
                  <tr key={item.card.uid}>
                    <td>
                      <strong>{item.name}</strong>
                    </td>
                    <td className="stone" style={{ fontSize: 12 }}>
                      {item.reason}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="mono" style={{ color: 'var(--ochre)', fontWeight: 600 }}>
                        {item.score}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {/* Editable Deck Chips */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Live Deck List ({run.deck.length} Cards)</h2>
            <span className="panel-subtitle">
              Click ↑ to toggle Smith upgrade, × to remove, or add any card to test live pillar shifts
            </span>
          </div>
          <div style={{ width: 250 }}>
            <CardSearchPicker
              codex={codex}
              characterColor={charColor}
              selectedCardId=""
              placeholder="Add card to deck..."
              onSelect={(id) => {
                if (id) onAddCardToDeck(id);
              }}
            />
          </div>
        </div>

        <div className="deck-chips">
          {run.deck.map((inst) => {
            const card = codex.getCard(inst.id);
            const typeClass =
              card?.type === 'Attack'
                ? 'type-attack'
                : card?.type === 'Skill'
                  ? 'type-skill'
                  : card?.type === 'Power'
                    ? 'type-power'
                    : card?.type === 'Curse'
                      ? 'type-curse'
                      : '';
            const label = card?.name ?? formatDisplayName(inst.id);

            return (
              <span
                key={inst.uid}
                className={`deck-chip ${typeClass} ${inst.upgraded ? 'upgraded' : ''}`}
                title={card?.description || label}
              >
                <span className="mono muted" style={{ fontSize: 11 }}>
                  {card?.is_x_cost ? 'X' : inst.costOverride ?? card?.cost ?? '-'}
                </span>
                <span>
                  {label}
                  {inst.upgraded ? '+' : ''}
                </span>
                {inst.enchantment && (
                  <span className="badge badge-brass" style={{ fontSize: 9.5, padding: '1px 4px' }}>
                    {formatDisplayName(inst.enchantment)}
                  </span>
                )}
                <button
                  type="button"
                  className="chip-action"
                  title="Toggle Upgrade"
                  onClick={() => onToggleUpgradeCard(inst.uid)}
                >
                  <ArrowUpCircle size={12} />
                </button>
                <button
                  type="button"
                  className="chip-action"
                  title="Remove from deck"
                  onClick={() => onRemoveCardFromDeck(inst.uid)}
                >
                  <Trash2 size={12} />
                </button>
              </span>
            );
          })}
        </div>
      </section>
    </>
  );
};
