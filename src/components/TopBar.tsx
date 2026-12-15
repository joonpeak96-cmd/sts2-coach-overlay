import React, { useRef } from 'react';
import {
  Compass,
  EyeOff,
  Lock,
  Unlock,
  Minimize2,
  Maximize2,
  RefreshCw,
  Upload,
  Radio,
  Shield,
  Coins,
  Heart,
  Layers,
  X,
} from 'lucide-react';
import { DEMO_PRESETS } from '../data/presets';
import type { OverlayMode, OverlayWindowState, RunState } from '../types/run';
import { formatDisplayName } from '../utils/formatText';

interface TopBarProps {
  run: RunState;
  activePresetKey: string;
  onSelectPreset: (presetKey: string) => void;
  onUploadFiles: (files: FileList) => void;
  onSyncCodex: () => void;
  isSyncingCodex: boolean;
  codexSyncedAt: string;
  overlayMode: OverlayMode;
  onSetOverlayMode: (mode: OverlayMode) => void;
  opacity: number;
  onChangeOpacity: (value: number) => void;
  overlayState: OverlayWindowState | null;
  onToggleClickThrough: () => void;
  onHideOverlay: () => void;
  onCloseOverlay: () => void;
  bridgeStatus: 'off' | 'connecting' | 'connected' | 'electron';
}

export const TopBar: React.FC<TopBarProps> = ({
  run,
  activePresetKey,
  onSelectPreset,
  onUploadFiles,
  onSyncCodex,
  isSyncingCodex,
  codexSyncedAt,
  overlayMode,
  onSetOverlayMode,
  opacity,
  onChangeOpacity,
  overlayState,
  onToggleClickThrough,
  onHideOverlay,
  onCloseOverlay,
  bridgeStatus,
}) => {
  const compactMode = overlayMode !== 'expanded';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hpRatio = run.maxHp > 0 ? run.currentHp / run.maxHp : 1;
  const isElectron = Boolean(window.spireCoach?.isElectron);

  const syncedDateLabel = (() => {
    try {
      return new Date(codexSyncedAt).toLocaleDateString();
    } catch {
      return 'Snapshot';
    }
  })();

  return (
    <>
      <header className={`top-bar ${compactMode ? 'top-bar-compact' : ''}`}>
        <div className="top-bar-left">
          <div className="brand-mark">
            <div className="brand-crest" aria-hidden="true">
              <Compass size={compactMode ? 13 : 16} />
            </div>
            <div>
              <h1 className="brand-title" style={compactMode ? { fontSize: 13 } : undefined}>
                SPIRE COACH
              </h1>
              {!compactMode && (
                <div className="brand-sub">
                  Slay the Spire 2 Overlay · Codex {syncedDateLabel}
                </div>
              )}
            </div>
          </div>

          {!compactMode && (
            <div className="top-bar-controls no-drag">
              <select
                aria-label="Select demo preset"
                className="select"
                value={activePresetKey}
                onChange={(e) => onSelectPreset(e.target.value)}
              >
                {DEMO_PRESETS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
                {activePresetKey === 'custom-save' && (
                  <option value="custom-save">Loaded Save: {run.sourceLabel}</option>
                )}
              </select>

              <button
                type="button"
                className="btn"
                onClick={() => fileInputRef.current?.click()}
                title="Load .save, .run, or spire_coach_live.json"
              >
                <Upload size={13} />
                Load .save / .run
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".save,.run,.json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />

              <button
                type="button"
                className="btn btn-primary"
                onClick={onSyncCodex}
                disabled={isSyncingCodex}
                title="Refresh live card, relic, potion, and encounter stats from spire-codex.com"
              >
                <RefreshCw size={13} className={isSyncingCodex ? 'spin' : ''} />
                {isSyncingCodex ? 'Syncing...' : 'Sync Codex'}
              </button>
            </div>
          )}
        </div>

        <div className="top-bar-right no-drag">
          <label
            className="metric-pill"
            title="Adjust overlay opacity"
            style={{ cursor: 'pointer', padding: compactMode ? '2px 6px' : undefined }}
          >
            {!compactMode && <span>Opacity</span>}
            <input
              type="range"
              className="range-slider"
              style={compactMode ? { width: 52 } : undefined}
              min={0.25}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => onChangeOpacity(Number(e.target.value))}
            />
            <span className="mono">{Math.round(opacity * 100)}%</span>
          </label>

          {isElectron && (
            <>
              <button
                type="button"
                className={`btn btn-sm ${overlayState?.clickThrough ? 'btn-active' : ''}`}
                onClick={onToggleClickThrough}
                title="Click-through lock (Ctrl/Cmd+Shift+L)"
              >
                {overlayState?.clickThrough ? <Lock size={12} /> : <Unlock size={12} />}
                {!compactMode && (overlayState?.clickThrough ? 'Locked' : 'Lock')}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onHideOverlay}
                title="Hide overlay (Ctrl/Cmd+Shift+O)"
              >
                <EyeOff size={12} />
              </button>
            </>
          )}

          {!compactMode && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onSetOverlayMode('compact')}
              title="Switch to slim Compact HUD"
            >
              <Minimize2 size={13} />
              Compact HUD
            </button>
          )}

          {isElectron && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onCloseOverlay}
              title="Close Spire Coach"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </header>

      {!compactMode && (
        <div className="run-strip">
          <div className="run-metrics">
            <span className="metric-pill brass-pill">
              <strong>{formatDisplayName(run.characterId)}</strong>
              <span>· Act {run.actNumber} ({formatDisplayName(run.actId)})</span>
              <span>· F{run.floor}</span>
              <span>· A{run.ascension}</span>
            </span>

            <span className={`metric-pill ${hpRatio < 0.45 ? 'hp-low' : 'hp-good'}`}>
              <Heart size={12} />
              <strong>
                {run.currentHp}/{run.maxHp}
              </strong>
            </span>

            <span className="metric-pill">
              <Coins size={12} />
              <strong>{run.gold}g</strong>
            </span>

            <span className="metric-pill">
              <Layers size={12} />
              <strong>{run.deck.length}</strong>
              <span>cards</span>
            </span>

            <span className="metric-pill">
              <Shield size={12} />
              <strong>{run.relics.length}</strong>
              <span>relics ·</span>
              <strong>{run.potions.length}</strong>
              <span>potions</span>
            </span>
          </div>

          <div className="chip-row">
            {run.liveCombat?.active && (
              <span className="metric-pill live-pill">
                <Radio size={12} />
                Live Combat · Turn {run.liveCombat.roundNumber} · {run.liveCombat.energy}/{run.liveCombat.maxEnergy}E
              </span>
            )}
            <span className="metric-pill" title="Bridge / Save Watcher status">
              <Radio size={12} />
              {bridgeStatus === 'electron'
                ? 'Save Watcher Active'
                : bridgeStatus === 'connected'
                  ? 'Bridge :43821 Live'
                  : bridgeStatus === 'connecting'
                    ? 'Connecting Bridge...'
                    : 'Standalone / Local Mode'}
            </span>
          </div>
        </div>
      )}
    </>
  );
};
