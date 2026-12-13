import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Calculator,
  Crown,
  Sparkles,
  X,
} from 'lucide-react';
import codexSnapshotRaw from './data/codex-snapshot.json';
import { DEMO_PRESETS, SAMPLE_RUN_HISTORY } from './data/presets';
import { calculateIncomingCombatMath } from './engine/combatMath';
import { analyzeDeck, evaluateDraftRewards } from './engine/draftEngine';
import {
  detectFileKind,
  mergeLiveTelemetry,
  parseHistoryRun,
  parseSts2Save,
} from './engine/saveParser';
import { evaluateCampfireDecision } from './engine/strategyEngine';
import type { CodexEncounterStat, CodexScoreEntry, CodexSnapshot } from './types/codex';
import type {
  OverlayWindowState,
  RunHistoryRecord,
  RunState,
  WatcherBridgePayload,
} from './types/run';
import { createCodexIndex } from './utils/codexLookup';
import { BestiaryTab } from './components/BestiaryTab';
import { CombatMathTab } from './components/CombatMathTab';
import { CompactHud } from './components/CompactHud';
import { DraftCoachTab } from './components/DraftCoachTab';
import { HistoryTab } from './components/HistoryTab';
import { StrategyTab } from './components/StrategyTab';
import { TopBar } from './components/TopBar';

type TabKey = 'draft' | 'combat' | 'bestiary' | 'strategy' | 'history';

const TABS: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'draft', label: 'Draft & Deck Coach', icon: <Sparkles size={14} /> },
  { key: 'combat', label: 'Combat Math & Odds', icon: <Calculator size={14} /> },
  { key: 'bestiary', label: 'Bestiary & Threats', icon: <BookOpen size={14} /> },
  { key: 'strategy', label: 'Campfire, Shop & Ancients', icon: <Crown size={14} /> },
  { key: 'history', label: 'Run History & Habits', icon: <Activity size={14} /> },
];

const INITIAL_CODEX = codexSnapshotRaw as unknown as CodexSnapshot;

function cloneRun(run: RunState): RunState {
  return JSON.parse(JSON.stringify(run)) as RunState;
}

export const App: React.FC = () => {
  const queryParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const isOverlayMode = queryParams.get('overlay') === '1' || Boolean(window.spireCoach?.isElectron);
  const enableBridge = queryParams.get('bridge') === '1';

  const [codexSnapshot, setCodexSnapshot] = useState<CodexSnapshot>(INITIAL_CODEX);
  const codex = useMemo(() => createCodexIndex(codexSnapshot), [codexSnapshot]);

  const [activeTab, setActiveTab] = useState<TabKey>('draft');
  const [activePresetKey, setActivePresetKey] = useState<string>(DEMO_PRESETS[0].key);
  const [run, setRun] = useState<RunState>(() => cloneRun(DEMO_PRESETS[0].run));
  const [offeredCards, setOfferedCards] = useState<string[]>(() => [
    ...DEMO_PRESETS[0].run.offeredRewards.slice(0, 3),
  ]);

  const [historyRuns, setHistoryRuns] = useState<RunHistoryRecord[]>(SAMPLE_RUN_HISTORY);
  const [isSampleHistory, setIsSampleHistory] = useState<boolean>(true);

  const [compactMode, setCompactMode] = useState<boolean>(false);
  const [opacity, setOpacity] = useState<number>(0.96);
  const [overlayState, setOverlayState] = useState<OverlayWindowState | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<'off' | 'connecting' | 'connected' | 'electron'>(
    window.spireCoach?.isElectron ? 'electron' : enableBridge ? 'connecting' : 'off',
  );
  const [isSyncingCodex, setIsSyncingCodex] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (isOverlayMode) {
      document.body.classList.add('overlay-transparent');
    } else {
      document.body.classList.remove('overlay-transparent');
    }
  }, [isOverlayMode]);

  const applyWatcherPayload = useCallback(
    (payload: WatcherBridgePayload | null, sourceType: 'electron-watcher' | 'live-bridge') => {
      if (!payload) return;

      if (payload.currentRunRaw) {
        const parsed = parseSts2Save(
          payload.currentRunRaw,
          sourceType,
          payload.activeSavePath || 'current_run.save',
        );
        if (parsed) {
          const merged = payload.liveTelemetryRaw
            ? mergeLiveTelemetry(parsed, payload.liveTelemetryRaw)
            : parsed;
          setRun(merged);
          setActivePresetKey('custom-save');
          if (merged.offeredRewards.length > 0) {
            setOfferedCards(merged.offeredRewards.slice(0, 3));
          }
        }
      } else if (payload.liveTelemetryRaw) {
        setRun((prev) => mergeLiveTelemetry(prev, payload.liveTelemetryRaw));
      }

      if (Array.isArray(payload.historyRuns) && payload.historyRuns.length > 0) {
        const parsedHist = payload.historyRuns
          .map((h) => parseHistoryRun(h.data, h.fileName, h.mtimeMs))
          .filter((r): r is RunHistoryRecord => r !== null);
        if (parsedHist.length > 0) {
          setHistoryRuns(parsedHist);
          setIsSampleHistory(false);
        }
      }
    },
    [],
  );

  // Electron IPC integration
  useEffect(() => {
    const api = window.spireCoach;
    if (!api?.isElectron) return;

    setBridgeStatus('electron');
    api.getOverlayState().then((st) => {
      setOverlayState(st);
      setOpacity(st.opacity);
      setCompactMode(st.compact);
    });
    api.getSaveState().then((st) => applyWatcherPayload(st, 'electron-watcher'));

    const unsubOverlay = api.onOverlayState((st) => {
      setOverlayState(st);
      setOpacity(st.opacity);
      setCompactMode(st.compact);
    });
    const unsubSaves = api.onSaveUpdate((st) => applyWatcherPayload(st, 'electron-watcher'));

    return () => {
      unsubOverlay();
      unsubSaves();
    };
  }, [applyWatcherPayload]);

  // Local HTTP + SSE bridge integration (only when ?bridge=1 is explicitly enabled)
  useEffect(() => {
    if (!enableBridge || window.spireCoach?.isElectron) return;

    const bridgeBase = 'http://127.0.0.1:43821';
    setBridgeStatus('connecting');

    let es: EventSource | null = null;
    try {
      es = new EventSource(`${bridgeBase}/api/events`);
      es.addEventListener('state', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as WatcherBridgePayload;
          setBridgeStatus('connected');
          applyWatcherPayload(payload, 'live-bridge');
        } catch {
          // ignore malformed frames
        }
      });
      es.onopen = () => setBridgeStatus('connected');
      es.onerror = () => setBridgeStatus('connecting');
    } catch {
      setBridgeStatus('off');
    }

    return () => {
      if (es) es.close();
    };
  }, [enableBridge, applyWatcherPayload]);

  // Preset switch handler
  const handleSelectPreset = useCallback((presetKey: string) => {
    const found = DEMO_PRESETS.find((p) => p.key === presetKey);
    if (!found) return;
    setActivePresetKey(found.key);
    const cloned = cloneRun(found.run);
    setRun(cloned);
    setOfferedCards([...cloned.offeredRewards.slice(0, 3)]);
    setToast(`Loaded preset: ${found.label}`);
  }, []);

  // File upload / drop handler (.save, .run, spire_coach_live.json)
  const handleUploadFiles = useCallback(async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const importedHistory: RunHistoryRecord[] = [];
    let loadedSave = false;
    let loadedTelemetry = false;
    let errors = 0;

    for (const file of files) {
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const kind = detectFileKind(json);

        if (kind === 'history' || file.name.endsWith('.run')) {
          const rec = parseHistoryRun(json, file.name, file.lastModified);
          if (rec) importedHistory.push(rec);
        } else if (kind === 'live-telemetry') {
          setRun((prev) => mergeLiveTelemetry(prev, json));
          loadedTelemetry = true;
        } else if (kind === 'save' || file.name.endsWith('.save')) {
          const parsed = parseSts2Save(json, 'save-file', file.name);
          if (parsed) {
            setRun(parsed);
            setActivePresetKey('custom-save');
            if (parsed.offeredRewards.length > 0) {
              setOfferedCards(parsed.offeredRewards.slice(0, 3));
            }
            loadedSave = true;
          }
        } else {
          errors += 1;
        }
      } catch {
        errors += 1;
      }
    }

    if (importedHistory.length > 0) {
      setHistoryRuns((prev) =>
        isSampleHistory ? importedHistory : [...importedHistory, ...prev],
      );
      setIsSampleHistory(false);
      setActiveTab('history');
    }

    const parts: string[] = [];
    if (loadedSave) parts.push('Loaded active STS2 save');
    if (loadedTelemetry) parts.push('Merged live combat telemetry');
    if (importedHistory.length > 0) parts.push(`Imported ${importedHistory.length} run history file(s)`);
    if (errors > 0) parts.push(`${errors} file(s) could not be parsed`);
    if (parts.length > 0) setToast(parts.join(' · '));
  }, [isSampleHistory]);

  // Live Spire Codex refresh button
  const handleSyncCodex = useCallback(async () => {
    setIsSyncingCodex(true);
    try {
      const base = 'https://spire-codex.com';
      const [cardsScores, relicsScores, potionsScores, encStatsRes] = await Promise.all([
        fetch(`${base}/api/runs/scores/cards`).then((r) => r.json()),
        fetch(`${base}/api/runs/scores/relics`).then((r) => r.json()),
        fetch(`${base}/api/runs/scores/potions`).then((r) => r.json()),
        fetch(`${base}/api/runs/encounter-stats?limit=150`).then((r) => r.json()),
      ]);

      const nextEncounterStats: Record<string, CodexEncounterStat> = {
        ...codexSnapshot.encounterStats,
      };
      if (Array.isArray(encStatsRes?.encounters)) {
        for (const es of encStatsRes.encounters) {
          if (es?.encounter_id) {
            nextEncounterStats[es.encounter_id] = es as CodexEncounterStat;
          }
        }
      }

      const syncedAt = new Date().toISOString();
      setCodexSnapshot((prev) => ({
        ...prev,
        syncedAt,
        scores: {
          cards: (cardsScores as Record<string, CodexScoreEntry>) || prev.scores.cards,
          relics: (relicsScores as Record<string, CodexScoreEntry>) || prev.scores.relics,
          potions: (potionsScores as Record<string, CodexScoreEntry>) || prev.scores.potions,
        },
        encounterStats: nextEncounterStats,
      }));
      setToast('Synced live empirical scores & encounter stats from spire-codex.com');
    } catch {
      setToast('Offline or Spire Codex unreachable — using embedded offline snapshot');
    } finally {
      setIsSyncingCodex(false);
    }
  }, [codexSnapshot.encounterStats]);

  // Deck mutations
  const handleChangeOfferedCard = useCallback((slotIndex: number, cardId: string) => {
    setOfferedCards((prev) => {
      const next = [prev[0] || '', prev[1] || '', prev[2] || ''];
      next[slotIndex] = cardId;
      return next;
    });
  }, []);

  const handleAddCardToDeck = useCallback((cardId: string) => {
    setRun((prev) => ({
      ...prev,
      deck: [
        ...prev.deck,
        {
          uid: `added-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          id: cardId,
          upgraded: false,
          upgradeLevel: 0,
          enchantment: null,
        },
      ],
    }));
  }, []);

  const handleToggleUpgradeCard = useCallback((uid: string) => {
    setRun((prev) => ({
      ...prev,
      deck: prev.deck.map((c) =>
        c.uid === uid
          ? { ...c, upgraded: !c.upgraded, upgradeLevel: c.upgraded ? 0 : 1 }
          : c,
      ),
    }));
  }, []);

  const handleRemoveCardFromDeck = useCallback((uid: string) => {
    setRun((prev) => ({
      ...prev,
      deck: prev.deck.filter((c) => c.uid !== uid),
    }));
  }, []);

  // Overlay controls
  const handleChangeOpacity = useCallback((val: number) => {
    setOpacity(val);
    if (window.spireCoach?.isElectron) {
      window.spireCoach.setOpacity(val);
    }
  }, []);

  const handleToggleCompact = useCallback(() => {
    setCompactMode((prev) => {
      const next = !prev;
      if (window.spireCoach?.isElectron) {
        window.spireCoach.setCompact(next);
      }
      return next;
    });
  }, []);

  const handleToggleClickThrough = useCallback(() => {
    if (window.spireCoach?.isElectron) {
      window.spireCoach.setClickThrough(!overlayState?.clickThrough);
    }
  }, [overlayState?.clickThrough]);

  const handleHideOverlay = useCallback(() => {
    if (window.spireCoach?.isElectron) {
      window.spireCoach.toggleVisibility();
    }
  }, []);

  // Derived coaching analyses
  const analysis = useMemo(() => analyzeDeck(run, codex), [run, codex]);
  const draft = useMemo(
    () => evaluateDraftRewards(offeredCards, run, codex, analysis),
    [offeredCards, run, codex, analysis],
  );
  const campfire = useMemo(
    () => evaluateCampfireDecision(run, codex, analysis),
    [run, codex, analysis],
  );
  const liveIncoming = useMemo(() => {
    const live = run.liveCombat;
    if (!live?.active || live.enemies.length === 0) return null;
    const vuln = live.playerPowers.some((p) => p.id === 'VULNERABLE' && p.amount > 0);
    return calculateIncomingCombatMath(
      live.enemies.map((e, i) => ({
        id: `hud-e-${i}`,
        label: e.name,
        baseDamage: e.intentDamage,
        hits: e.intentHits,
        enemyStrength: e.powers.find((p) => p.id === 'STRENGTH')?.amount ?? 0,
        enemyWeak: e.powers.some((p) => p.id === 'WEAK' && p.amount > 0),
        playerVulnerable: vuln,
      })),
      run.currentHp,
      live.playerBlock,
    );
  }, [run.liveCombat, run.currentHp]);

  return (
    <div
      className={`app-shell ${isOverlayMode ? 'is-overlay' : ''} ${
        compactMode ? 'is-compact' : ''
      }`}
      style={!window.spireCoach?.isElectron ? { opacity } : undefined}
    >
      <TopBar
        run={run}
        activePresetKey={activePresetKey}
        onSelectPreset={handleSelectPreset}
        onUploadFiles={handleUploadFiles}
        onSyncCodex={handleSyncCodex}
        isSyncingCodex={isSyncingCodex}
        codexSyncedAt={codexSnapshot.syncedAt}
        compactMode={compactMode}
        onToggleCompact={handleToggleCompact}
        opacity={opacity}
        onChangeOpacity={handleChangeOpacity}
        overlayState={overlayState}
        onToggleClickThrough={handleToggleClickThrough}
        onHideOverlay={handleHideOverlay}
        bridgeStatus={bridgeStatus}
      />

      {toast && !compactMode && (
        <div className="status-toast" role="status">
          <span>{toast}</span>
          <button
            type="button"
            className="chip-action"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {compactMode ? (
        <CompactHud
          run={run}
          analysis={analysis}
          draft={draft}
          campfire={campfire}
          liveIncoming={liveIncoming}
          onExpand={handleToggleCompact}
        />
      ) : (
        <>
          <nav className="tab-nav" aria-label="Coaching modules">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`tab-btn ${activeTab === t.key ? 'active' : ''}`}
                onClick={() => setActiveTab(t.key)}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </nav>

          <main className="main-content">
            {activeTab === 'draft' && (
              <DraftCoachTab
                run={run}
                codex={codex}
                analysis={analysis}
                draft={draft}
                offeredCards={offeredCards}
                onChangeOfferedCard={handleChangeOfferedCard}
                onAddCardToDeck={handleAddCardToDeck}
                onToggleUpgradeCard={handleToggleUpgradeCard}
                onRemoveCardFromDeck={handleRemoveCardFromDeck}
              />
            )}

            {activeTab === 'combat' && <CombatMathTab run={run} codex={codex} />}

            {activeTab === 'bestiary' && (
              <BestiaryTab run={run} codex={codex} analysis={analysis} />
            )}

            {activeTab === 'strategy' && (
              <StrategyTab run={run} codex={codex} analysis={analysis} />
            )}

            {activeTab === 'history' && (
              <HistoryTab
                historyRuns={historyRuns}
                isSampleHistory={isSampleHistory}
                codex={codex}
                onUploadFiles={handleUploadFiles}
                onResetSampleHistory={() => {
                  setHistoryRuns(SAMPLE_RUN_HISTORY);
                  setIsSampleHistory(true);
                }}
              />
            )}
          </main>
        </>
      )}
    </div>
  );
};

export default App;
