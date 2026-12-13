import React from 'react';
import { AlertTriangle, Flame, Heart, Layers, Shield, Sparkles } from 'lucide-react';
import type { DeckAnalysis, DraftRecommendation } from '../engine/draftEngine';
import type { CampfireAdvice } from '../engine/strategyEngine';
import type { IncomingDamageResult } from '../engine/combatMath';
import type { RunState } from '../types/run';
import { formatDisplayName } from '../utils/formatText';

interface CompactHudProps {
  run: RunState;
  analysis: DeckAnalysis;
  draft: DraftRecommendation;
  campfire: CampfireAdvice;
  liveIncoming: IncomingDamageResult | null;
  onExpand: () => void;
}

export const CompactHud: React.FC<CompactHudProps> = ({
  run,
  analysis,
  draft,
  campfire,
  liveIncoming,
  onExpand,
}) => {
  return (
    <div className="compact-hud">
      <div className="compact-row">
        <div>
          <strong style={{ color: 'var(--brass-bright)', fontFamily: 'var(--font-display)' }}>
            {formatDisplayName(run.characterId)}
          </strong>
          <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
            Act {run.actNumber} ({formatDisplayName(run.actId)}) · F{run.floor} · A{run.ascension}
          </span>
        </div>
        <span className="badge badge-brass">Skip ≥ {draft.skipThreshold}</span>
      </div>

      <div className="chip-row">
        <span className="metric-pill">
          <Heart size={12} />
          <strong>
            {run.currentHp}/{run.maxHp}
          </strong>
        </span>
        <span className="metric-pill">
          <Layers size={12} />
          <strong>{run.deck.length}</strong> cards
        </span>
        <span className="metric-pill">
          <strong>{run.gold}g</strong>
        </span>
      </div>

      {liveIncoming && (
        <div
          className={`verdict-banner ${liveIncoming.isLethal ? 'verdict-lethal' : ''}`}
          style={{ marginBottom: 0, padding: '8px 10px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            {liveIncoming.isLethal ? (
              <AlertTriangle size={15} color="var(--crimson)" />
            ) : (
              <Shield size={15} color="var(--steel)" />
            )}
            <span style={{ fontSize: 12.5 }}>
              Incoming <strong className="mono">{liveIncoming.totalIncoming}</strong> · Need{' '}
              <strong className="mono">{liveIncoming.blockNeededForZeroLoss}</strong> Block
            </span>
          </div>
          {liveIncoming.isLethal && <span className="badge badge-crimson">LETHAL</span>}
        </div>
      )}

      <div className="panel" style={{ padding: '9px 11px' }}>
        <div className="compact-row" style={{ marginBottom: 4 }}>
          <span style={{ fontSize: 11.5, color: 'var(--ash)', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={12} color="var(--brass)" /> DRAFT VERDICT
          </span>
          <span className={`badge ${draft.verdict === 'PICK' ? 'badge-sage' : 'badge-ochre'}`}>
            {draft.verdict}
          </span>
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{draft.headline}</div>
      </div>

      <div className="panel" style={{ padding: '9px 11px' }}>
        <div className="compact-row" style={{ marginBottom: 4 }}>
          <span style={{ fontSize: 11.5, color: 'var(--ash)', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Flame size={12} color="var(--ochre)" /> NEXT CAMPFIRE
          </span>
          <span className="badge badge-brass">{campfire.verdict}</span>
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{campfire.headline}</div>
        <div style={{ fontSize: 11.5, color: 'var(--stone)', marginTop: 3 }}>
          Weakest Pillar: <strong>{analysis.weakestPillar.label}</strong> ({analysis.weakestPillar.score}/100)
        </div>
      </div>

      <div className="compact-row" style={{ fontSize: 11, color: 'var(--ash)' }}>
        <span>Hotkeys: Ctrl+Shift+O (Hide) · Ctrl+Shift+L (Lock)</span>
        <button type="button" className="btn btn-sm btn-primary" onClick={onExpand}>
          Full View
        </button>
      </div>
    </div>
  );
};
