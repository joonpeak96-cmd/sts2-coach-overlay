import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileUp,
  RotateCcw,
  Skull,
  Trophy,
} from 'lucide-react';
import { analyzeRunHistory } from '../engine/historyEngine';
import type { RunHistoryRecord } from '../types/run';
import type { CodexIndex } from '../utils/codexLookup';
import { formatDisplayName } from '../utils/formatText';

interface HistoryTabProps {
  historyRuns: RunHistoryRecord[];
  isSampleHistory: boolean;
  codex: CodexIndex;
  onUploadFiles: (files: FileList) => void;
  onResetSampleHistory: () => void;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({
  historyRuns,
  isSampleHistory,
  codex,
  onUploadFiles,
  onResetSampleHistory,
}) => {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const analytics = useMemo(
    () => analyzeRunHistory(historyRuns, codex),
    [historyRuns, codex],
  );

  return (
    <>
      {/* Drag-and-drop loader */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Activity size={15} />
              Run History &amp; Habit Diagnostics
            </h2>
            <span className="panel-subtitle">
              {isSampleHistory
                ? 'Showing sample STS2 run history — drop your own history/*.run or current_run.save files below'
                : `Analyzing ${historyRuns.length} imported STS2 runs`}
            </span>
          </div>
          {!isSampleHistory && (
            <button type="button" className="btn btn-sm" onClick={onResetSampleHistory}>
              <RotateCcw size={12} />
              Restore Sample Runs
            </button>
          )}
        </div>

        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              onUploadFiles(e.dataTransfer.files);
            }
          }}
        >
          <FileUp size={20} color="var(--brass)" />
          <div style={{ marginTop: 6, fontWeight: 600 }}>
            Drop Slay the Spire 2 <code>history/*.run</code> or <code>current_run.save</code> files here
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            Supports STS2 schema v14–v16 saves, multiplayer saves, and batch <code>.run</code> history files
          </div>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".run,.save,.json"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onUploadFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </div>

        {/* KPI Strip */}
        <div className="kpi-grid" style={{ marginTop: 12 }}>
          <div className="kpi-box">
            <div className="kpi-label">Win Rate</div>
            <div className="kpi-value" style={{ color: 'var(--sage)' }}>
              {analytics.winRate}%
            </div>
            <div className="kpi-note">
              {analytics.wins}W – {analytics.losses}L
              {analytics.abandoned > 0 ? ` (${analytics.abandoned} abandoned)` : ''}
            </div>
          </div>

          <div className="kpi-box">
            <div className="kpi-label">Win vs. Loss Deck Size</div>
            <div className="kpi-value">
              {analytics.avgDeckSizeWins ?? '—'}{' '}
              <span className="muted" style={{ fontSize: 14 }}>
                vs
              </span>{' '}
              {analytics.avgDeckSizeLosses ?? '—'}
            </div>
            <div className="kpi-note">
              {analytics.deckSizeDelta !== null
                ? analytics.deckSizeDelta > 0
                  ? `Losses average +${analytics.deckSizeDelta} more cards`
                  : `Consistent deck discipline (${analytics.avgDeckSizeAll} avg)`
                : `Avg ${analytics.avgDeckSizeAll} cards`}
            </div>
          </div>

          <div className="kpi-box">
            <div className="kpi-label">Card-Skip Discipline</div>
            <div className="kpi-value" style={{ color: 'var(--brass-bright)' }}>
              {analytics.skipRateAll !== null ? `${analytics.skipRateAll}%` : '—'}
            </div>
            <div className="kpi-note">
              {analytics.skipRateWins !== null && analytics.skipRateLosses !== null
                ? `Wins ${analytics.skipRateWins}% · Losses ${analytics.skipRateLosses}%`
                : 'Target 30–45% in Act 2/3'}
            </div>
          </div>

          <div className="kpi-box">
            <div className="kpi-label">Deadliest Nemesis</div>
            <div className="kpi-value" style={{ fontSize: 16, marginTop: 6, color: 'var(--crimson)' }}>
              {analytics.nemesisEncounters[0]?.name ?? 'None'}
            </div>
            <div className="kpi-note">
              {analytics.nemesisEncounters[0]
                ? `${analytics.nemesisEncounters[0].deaths} fatal run(s)`
                : 'Zero recorded deaths'}
            </div>
          </div>
        </div>
      </section>

      {/* Personalized Habit-Fix Diagnostics */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Personalized Habit-Fix Diagnostics</h2>
          <span className="panel-subtitle">Actionable leaks detected across your tracked runs</span>
        </div>

        <div className="grid-2">
          {analytics.diagnostics.map((diag, idx) => (
            <div
              key={idx}
              className="panel"
              style={{
                background: 'var(--bg-inset)',
                borderColor:
                  diag.severity === 'high'
                    ? 'rgba(207, 89, 77, 0.45)'
                    : diag.severity === 'positive'
                      ? 'rgba(99, 164, 116, 0.45)'
                      : 'var(--brass-border)',
              }}
            >
              <div className="compact-row" style={{ marginBottom: 6 }}>
                <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {diag.severity === 'high' ? (
                    <AlertTriangle size={14} color="var(--crimson)" />
                  ) : diag.severity === 'positive' ? (
                    <CheckCircle2 size={14} color="var(--sage)" />
                  ) : (
                    <Activity size={14} color="var(--brass)" />
                  )}
                  {diag.title}
                </strong>
                <span
                  className={`badge ${
                    diag.severity === 'high'
                      ? 'badge-crimson'
                      : diag.severity === 'positive'
                        ? 'badge-sage'
                        : 'badge-ochre'
                  }`}
                >
                  {diag.metric}
                </span>
              </div>
              <div className="stone" style={{ fontSize: 12.5 }}>
                {diag.advice}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Per-Character Stats & Deadliest Nemesis Encounters */}
      <div className="grid-2">
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Trophy size={15} />
              Per-Character Performance
            </h2>
          </div>

          <table className="data-table">
            <thead>
              <tr>
                <th>Character</th>
                <th style={{ textAlign: 'right' }}>Record</th>
                <th style={{ textAlign: 'right' }}>Win %</th>
                <th style={{ textAlign: 'right' }}>Avg Deck</th>
                <th style={{ textAlign: 'right' }}>Avg Floor</th>
              </tr>
            </thead>
            <tbody>
              {analytics.byCharacter.map((ch) => (
                <tr key={ch.characterId}>
                  <td>
                    <strong>{ch.name}</strong>
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {ch.wins}W – {ch.losses}L
                  </td>
                  <td
                    className="mono"
                    style={{
                      textAlign: 'right',
                      color: ch.winRate >= 40 ? 'var(--sage)' : 'var(--ochre)',
                      fontWeight: 600,
                    }}
                  >
                    {ch.winRate}%
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {ch.avgDeckSize}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    F{ch.avgFloor}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Skull size={15} />
              Deadliest Nemesis Encounters
            </h2>
            <span className="panel-subtitle">Cross-referenced with Spire Codex global lethality</span>
          </div>

          {analytics.nemesisEncounters.length === 0 ? (
            <div className="stone">No fatal encounters recorded yet.</div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Encounter</th>
                  <th style={{ textAlign: 'right' }}>Your Deaths</th>
                  <th style={{ textAlign: 'right' }}>Codex Fatal %</th>
                  <th style={{ textAlign: 'right' }}>Codex Avg Dmg</th>
                </tr>
              </thead>
              <tbody>
                {analytics.nemesisEncounters.map((nem) => (
                  <tr key={nem.encounterId}>
                    <td>
                      <strong>{nem.name}</strong>
                    </td>
                    <td className="mono" style={{ textAlign: 'right', color: 'var(--crimson)', fontWeight: 700 }}>
                      {nem.deaths}
                    </td>
                    <td className="mono stone" style={{ textAlign: 'right' }}>
                      {nem.codexFatalRate !== null ? `${nem.codexFatalRate}%` : '—'}
                    </td>
                    <td className="mono stone" style={{ textAlign: 'right' }}>
                      {nem.codexAvgDamage !== null ? nem.codexAvgDamage.toFixed(1) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {/* Run Log Table */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Recent Tracked Runs ({historyRuns.length})</h2>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th>Result</th>
              <th>Character</th>
              <th>Asc</th>
              <th>Floor</th>
              <th>Deck</th>
              <th>Skip Rate</th>
              <th>Killed By / File</th>
            </tr>
          </thead>
          <tbody>
            {historyRuns.slice(0, 20).map((r) => {
              const skipPct =
                r.cardsOfferedCount > 0
                  ? `${Math.round((r.cardsSkippedCount / r.cardsOfferedCount) * 100)}%`
                  : '—';
              return (
                <tr key={r.id}>
                  <td>
                    <span
                      className={`badge ${
                        r.win
                          ? 'badge-sage'
                          : r.wasAbandoned
                            ? 'badge-muted'
                            : 'badge-crimson'
                      }`}
                    >
                      {r.win ? 'WIN' : r.wasAbandoned ? 'ABANDON' : 'LOSS'}
                    </span>
                  </td>
                  <td>
                    <strong>{formatDisplayName(r.characterId)}</strong>
                  </td>
                  <td className="mono">A{r.ascension}</td>
                  <td className="mono">F{r.floorReached}</td>
                  <td className="mono">{r.deckSize}</td>
                  <td className="mono">{skipPct}</td>
                  <td className="stone">
                    {r.killedByEncounter ? formatDisplayName(r.killedByEncounter) : r.fileName}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
};
