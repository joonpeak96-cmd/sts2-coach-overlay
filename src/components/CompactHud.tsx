import React from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  Cpu,
  Flame,
  Heart,
  Layers,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  Shield,
  Skull,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { IncomingDamageResult } from '../engine/combatMath';
import type { SolverLine } from '../engine/combatSolver';
import type { DeckAnalysis, DraftRecommendation } from '../engine/draftEngine';
import type { CampfireAdvice } from '../engine/strategyEngine';
import type {
  OllamaScanReport,
  OllamaStatus,
  OverlayMode,
  RunState,
  ScreenScanMode,
  Sts2DecisionReport,
  Sts2DecisionType,
} from '../types/run';
import { formatDisplayName } from '../utils/formatText';

interface CompactHudProps {
  run: RunState;
  mode: OverlayMode;
  dock: 'left' | 'right';
  analysis: DeckAnalysis;
  draft: DraftRecommendation;
  campfire: CampfireAdvice;
  liveIncoming: IncomingDamageResult | null;
  liveBestTurnLine: SolverLine | null;
  hasOfferedCards: boolean;
  scanMode: ScreenScanMode;
  ollamaStatus: OllamaStatus;
  isScanning: boolean;
  lastScan: OllamaScanReport | null;
  scanError: string | null;
  isDeciding: boolean;
  lastDecision: Sts2DecisionReport | null;
  onRequestDecision: (type: Sts2DecisionType) => void;
  onScanScreen: () => void;
  onSetMode: (mode: OverlayMode) => void;
  onToggleDock: () => void;
  onOpenFullPanel: () => void;
  onClose?: () => void;
}

export const CompactHud: React.FC<CompactHudProps> = ({
  run,
  mode,
  dock,
  analysis,
  draft,
  campfire,
  liveIncoming,
  liveBestTurnLine,
  hasOfferedCards,
  scanMode,
  ollamaStatus,
  isScanning,
  lastScan,
  scanError,
  isDeciding,
  lastDecision,
  onRequestDecision,
  onScanScreen,
  onSetMode,
  onToggleDock,
  onOpenFullPanel,
  onClose,
}) => {
  const isElectron = Boolean(window.spireCoach?.isElectron);

  // Ultra-slim single-line Mini Pill: never blocks cards or enemies
  if (mode === 'mini') {
    return (
      <div className="mini-pill-bar">
        <div className="mini-pill-info">
          <span className="mini-pill-title">{formatDisplayName(run.characterId)}</span>
          <span className="mono muted">F{run.floor}</span>
          <span className="mono" style={{ color: 'var(--sage)' }}>
            {run.currentHp}/{run.maxHp}
          </span>
        </div>

        <div className="chip-row no-drag" style={{ gap: 4 }}>
          {isElectron && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ padding: '3px 7px' }}
              disabled={isScanning}
              onClick={onScanScreen}
              title="Scan STS2 screen with Ollama (Ctrl+Shift+S)"
            >
              <Camera size={11} />
              {isScanning ? '...' : 'Scan'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '3px 6px' }}
            onClick={() => onSetMode('compact')}
            title="Show Compact HUD"
          >
            <Maximize2 size={11} />
          </button>
          {isElectron && onClose && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '3px 6px' }}
              onClick={onClose}
              title="Close Spire Coach"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="compact-hud">
      {/* Quiet Run Header */}
      <div className="compact-row">
        <div>
          <strong
            style={{
              color: 'var(--brass-bright)',
              fontFamily: 'var(--font-display)',
              fontSize: 13.5,
            }}
          >
            {formatDisplayName(run.characterId)}
          </strong>
          <span className="muted" style={{ marginLeft: 7, fontSize: 11.5 }}>
            Act {run.actNumber} ({formatDisplayName(run.actId)}) · F{run.floor} · A{run.ascension}
          </span>
        </div>
        <span className="badge badge-brass">Skip ≥ {draft.skipThreshold}</span>
      </div>

      {/* Slim Stats Strip */}
      <div className="chip-row" style={{ gap: 6 }}>
        <span className="metric-pill" style={{ padding: '2px 7px', fontSize: 11.5 }}>
          <Heart size={11} />
          <strong>
            {run.currentHp}/{run.maxHp}
          </strong>
        </span>
        <span className="metric-pill" style={{ padding: '2px 7px', fontSize: 11.5 }}>
          <Layers size={11} />
          <strong>{run.deck.length}</strong>
        </span>
        <span className="metric-pill" style={{ padding: '2px 7px', fontSize: 11.5 }}>
          <strong>{run.gold}g</strong>
        </span>
        {run.bossEncounterId && (
          <span
            className="metric-pill"
            style={{ padding: '2px 7px', fontSize: 11.5 }}
            title="Current Act Boss"
          >
            <Skull size={11} color="var(--crimson)" />
            <span>{formatDisplayName(run.bossEncounterId)}</span>
          </span>
        )}
      </div>

      {/* Live Incoming Damage (from companion mod OR Ollama screen scan) */}
      {liveIncoming && (
        <div
          className={`verdict-banner ${liveIncoming.isLethal ? 'verdict-lethal' : ''}`}
          style={{ marginBottom: 0, padding: '7px 9px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {liveIncoming.isLethal ? (
              <AlertTriangle size={14} color="var(--crimson)" />
            ) : (
              <Shield size={14} color="var(--steel)" />
            )}
            <span style={{ fontSize: 12 }}>
              In <strong className="mono">{liveIncoming.totalIncoming}</strong> · Need{' '}
              <strong className="mono">{liveIncoming.blockNeededForZeroLoss}</strong> Blk
            </span>
          </div>
          {liveIncoming.isLethal && <span className="badge badge-crimson">LETHAL</span>}
        </div>
      )}

      {/* Beam-Search Best Turn Line (when live hand is active) */}
      {liveBestTurnLine && liveBestTurnLine.steps.length > 0 && (
        <div className="panel" style={{ padding: '7px 10px' }}>
          <div className="compact-row" style={{ marginBottom: 2 }}>
            <span
              style={{
                fontSize: 11,
                color: 'var(--ash)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Cpu size={11} color="var(--sage)" /> TURN SOLVER
            </span>
            <span
              className={`badge ${
                liveBestTurnLine.isLethal
                  ? 'badge-sage'
                  : liveBestTurnLine.hpLoss === 0
                    ? 'badge-steel'
                    : 'badge-brass'
              }`}
            >
              {liveBestTurnLine.isLethal
                ? 'LETHAL'
                : `${liveBestTurnLine.hpLoss} HP LOSS`}
            </span>
          </div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ivory)' }}>
            {liveBestTurnLine.steps.map((s) => s.cardName).join(' → ')}
          </div>
        </div>
      )}

      {/* Fast Screen Scan Call (Instant Windows OCR ~0.3s or Local VLM) */}
      <div className="panel" style={{ padding: '8px 10px' }}>
        <div className="compact-row" style={{ marginBottom: 4 }}>
          <span
            style={{
              fontSize: 11,
              color: 'var(--ash)',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            {scanMode === 'fast-ocr' ? (
              <Zap size={11} color="var(--sage)" />
            ) : (
              <Camera size={11} color="var(--brass)" />
            )}{' '}
            {scanMode === 'fast-ocr' ? 'INSTANT OCR SCAN' : 'LOCAL VLM SCAN'}
          </span>
          {isElectron ? (
            <button
              type="button"
              className="btn btn-sm btn-primary no-drag"
              style={{ padding: '2px 8px', fontSize: 11 }}
              disabled={isScanning}
              onClick={onScanScreen}
              title="Scan Slay the Spire 2 window (Ctrl+Shift+S)"
            >
              {isScanning ? 'Scanning...' : 'Scan (Ctrl+Shift+S)'}
            </button>
          ) : (
            <span className={`badge ${ollamaStatus.available ? 'badge-sage' : 'badge-muted'}`}>
              {scanMode === 'fast-ocr' ? 'OCR' : ollamaStatus.available ? 'Ready' : 'Local'}
            </span>
          )}
        </div>

        {scanError ? (
          <div style={{ fontSize: 11.5, color: 'var(--crimson)' }}>{scanError}</div>
        ) : lastScan ? (
          <>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ivory)' }}>
              {lastScan.vision.tacticalCall}
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              {lastScan.vision.enemyIntentSummary
                ? `Intent: ${lastScan.vision.enemyIntentSummary} · `
                : ''}
              {lastScan.vision.screenType.replace('_', ' ')} ·{' '}
              {lastScan.latencyMs < 1000
                ? `${lastScan.latencyMs}ms`
                : `${(lastScan.latencyMs / 1000).toFixed(1)}s`}
            </div>
          </>
        ) : (
          <div className="muted" style={{ fontSize: 11.5 }}>
            Press <strong>Ctrl+Shift+S</strong> on any reward/combat screen — Instant OCR reads
            cards in ~0.3s (0 VRAM).
          </div>
        )}
      </div>

      {/* Codex Draft Verdict (when cards offered/scanned) OR Weakest Pillar + Campfire */}
      {hasOfferedCards ? (
        <div className="panel" style={{ padding: '8px 10px' }}>
          <div className="compact-row" style={{ marginBottom: 3 }}>
            <span
              style={{
                fontSize: 11,
                color: 'var(--ash)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Sparkles size={11} color="var(--brass)" /> CODEX VERDICT
            </span>
            <span className={`badge ${draft.verdict === 'PICK' ? 'badge-sage' : 'badge-ochre'}`}>
              {draft.verdict}
            </span>
          </div>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{draft.headline}</div>
        </div>
      ) : (
        <div className="panel" style={{ padding: '8px 10px' }}>
          <div className="compact-row" style={{ marginBottom: 3 }}>
            <span
              style={{
                fontSize: 11,
                color: 'var(--ash)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Flame size={11} color="var(--ochre)" /> NEXT CAMPFIRE &amp; FOCUS
            </span>
            <span className="badge badge-brass">{campfire.verdict}</span>
          </div>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{campfire.headline}</div>
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
            Weakest Pillar: <strong>{analysis.weakestPillar.label}</strong> (
            {analysis.weakestPillar.score}/100)
          </div>
        </div>
      )}

      {/* Custom spire-coach-sts2 AI Call */}
      {lastDecision && (
        <div className="panel" style={{ padding: '7px 10px', borderColor: 'var(--brass-border-strong)' }}>
          <div className="compact-row" style={{ marginBottom: 2 }}>
            <span
              style={{
                fontSize: 10.5,
                color: 'var(--brass-bright)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Bot size={11} /> {lastDecision.model}
            </span>
            <span className="badge badge-sage">{lastDecision.decision.verdict}</span>
          </div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ivory)' }}>
            {lastDecision.decision.primaryCall}
          </div>
        </div>
      )}

      {/* Quick Overlay Actions */}
      <div className="compact-row no-drag" style={{ gap: 6 }}>
        <div className="chip-row" style={{ gap: 4 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSetMode('mini')}
            title="Collapse to tiny top bar"
          >
            <Minimize2 size={11} />
            Mini
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={isDeciding}
            onClick={() =>
              onRequestDecision(
                hasOfferedCards ? 'draft' : liveBestTurnLine ? 'combat' : 'boss',
              )
            }
            title="Ask custom spire-coach-sts2 Ollama model for a Codex-grounded call"
          >
            <Bot size={11} />
            {isDeciding ? '...' : 'AI Call'}
          </button>
          {isElectron && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onToggleDock}
              title={`Snap overlay to ${dock === 'right' ? 'Left' : 'Right'} edge`}
            >
              {dock === 'right' ? <PanelLeft size={11} /> : <PanelRight size={11} />}
            </button>
          )}
        </div>

        <button type="button" className="btn btn-sm btn-primary" onClick={onOpenFullPanel}>
          <Maximize2 size={11} />
          Full Panel
        </button>
      </div>
    </div>
  );
};
