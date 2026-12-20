import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  Calculator,
  Crown,
  Sparkles,
  X,
} from 'lucide-react';
import codexSnapshotRaw from './data/codex-snapshot.json';
import { DEMO_PRESETS, SAMPLE_RUN_HISTORY } from './data/presets';
import { calculateIncomingCombatMath } from './engine/combatMath';
import { solveCombatTurn } from './engine/combatSolver';
import { analyzeDeck, evaluateDraftRewards } from './engine/draftEngine';
import { parseNativeOcrScreen } from './engine/ocrScreenParser';
import {
  buildOllamaRunContext,
  parseOllamaVisionResponse,
  resolveVisionCards,
} from './engine/ollamaParser';
import {
  detectFileKind,
  mergeLiveTelemetry,
  parseHistoryRun,
  parseSts2Save,
} from './engine/saveParser';
import {
  buildSts2RagDecisionPrompt,
  extractMentionedCodexFacts,
  parseSts2DecisionResponse,
} from './engine/sts2RagContext';
import { evaluateCampfireDecision } from './engine/strategyEngine';
import type { CodexEncounterStat, CodexScoreEntry, CodexSnapshot } from './types/codex';
import type {
  LocalAiProvider,
  LocalRuntimeDiscovery,
  OllamaScanReport,
  OllamaStatus,
  OverlayMode,
  OverlayWindowState,
  RunHistoryRecord,
  RunState,
  ScreenScanMode,
  Sts2DecisionReport,
  Sts2DecisionType,
  WatcherBridgePayload,
} from './types/run';
import { createCodexIndex } from './utils/codexLookup';
import { CompactHud } from './components/CompactHud';
import { TopBar } from './components/TopBar';

// Lazy-load full workbench tabs so Compact HUD / Mini Pill boots with minimal JS & memory
const DraftCoachTab = lazy(() =>
  import('./components/DraftCoachTab').then((m) => ({ default: m.DraftCoachTab })),
);
const CombatMathTab = lazy(() =>
  import('./components/CombatMathTab').then((m) => ({ default: m.CombatMathTab })),
);
const BestiaryTab = lazy(() =>
  import('./components/BestiaryTab').then((m) => ({ default: m.BestiaryTab })),
);
const StrategyTab = lazy(() =>
  import('./components/StrategyTab').then((m) => ({ default: m.StrategyTab })),
);
const HistoryTab = lazy(() =>
  import('./components/HistoryTab').then((m) => ({ default: m.HistoryTab })),
);
const OllamaCoachTab = lazy(() =>
  import('./components/OllamaCoachTab').then((m) => ({ default: m.OllamaCoachTab })),
);

type TabKey = 'draft' | 'combat' | 'bestiary' | 'strategy' | 'history' | 'ollama';

const TABS: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'draft', label: 'Draft & Deck Coach', icon: <Sparkles size={14} /> },
  { key: 'combat', label: 'Combat Math & Odds', icon: <Calculator size={14} /> },
  { key: 'bestiary', label: 'Bestiary & Threats', icon: <BookOpen size={14} /> },
  { key: 'strategy', label: 'Campfire, Shop & Ancients', icon: <Crown size={14} /> },
  { key: 'history', label: 'Run History & Habits', icon: <Activity size={14} /> },
  { key: 'ollama', label: 'AI & Screen Engine', icon: <Bot size={14} /> },
];

const INITIAL_CODEX = codexSnapshotRaw as unknown as CodexSnapshot;

function cloneRun(run: RunState): RunState {
  return typeof structuredClone === 'function'
    ? structuredClone(run)
    : (JSON.parse(JSON.stringify(run)) as RunState);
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

  const [overlayMode, setOverlayMode] = useState<OverlayMode>(
    isOverlayMode ? 'compact' : 'expanded',
  );
  const [dockSide, setDockSide] = useState<'left' | 'right'>('right');
  const [opacity, setOpacity] = useState<number>(isOverlayMode ? 0.88 : 0.96);
  const [overlayState, setOverlayState] = useState<OverlayWindowState | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<'off' | 'connecting' | 'connected' | 'electron'>(
    window.spireCoach?.isElectron ? 'electron' : enableBridge ? 'connecting' : 'off',
  );
  const [isSyncingCodex, setIsSyncingCodex] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  // Local AI & Instant OCR Screen Engine state
  const [scanMode, setScanMode] = useState<ScreenScanMode>('fast-ocr');
  const [aiProvider, setAiProvider] = useState<LocalAiProvider>('ollama');
  const [customBaseUrl, setCustomBaseUrl] = useState<string>('http://127.0.0.1:1234');
  const [runtimeDiscovery, setRuntimeDiscovery] = useState<LocalRuntimeDiscovery | null>(null);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus>({
    provider: 'ollama',
    available: false,
    baseUrl: 'http://127.0.0.1:11434',
    models: [],
    visionModel: 'qwen2.5vl:3b',
    chatModel: 'spire-coach-sts2:fast',
    customModelReady: false,
    error: null,
  });
  const [visionModel, setVisionModel] = useState<string>('qwen2.5vl:3b');
  const [chatModel, setChatModel] = useState<string>('spire-coach-sts2:fast');
  const [isStartingOllama, setIsStartingOllama] = useState<boolean>(false);
  const [isBuildingCustomModel, setIsBuildingCustomModel] = useState<boolean>(false);
  const [isDeciding, setIsDeciding] = useState<boolean>(false);
  const [lastDecision, setLastDecision] = useState<Sts2DecisionReport | null>(null);
  const [isScanningScreen, setIsScanningScreen] = useState<boolean>(false);
  const [lastScan, setLastScan] = useState<OllamaScanReport | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isAskingCoach, setIsAskingCoach] = useState<boolean>(false);
  const [qaHistory, setQaHistory] = useState<
    Array<{ question: string; answer: string; model: string; latencyMs: number }>
  >([]);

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
          setOfferedCards(
            merged.offeredRewards.length > 0 ? merged.offeredRewards.slice(0, 3) : [],
          );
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
      setOverlayMode(st.mode ?? (st.compact ? 'compact' : 'expanded'));
      if (st.dock) setDockSide(st.dock);
    });
    api.getSaveState().then((st) => applyWatcherPayload(st, 'electron-watcher'));

    const unsubOverlay = api.onOverlayState((st) => {
      setOverlayState(st);
      setOpacity(st.opacity);
      setOverlayMode(st.mode ?? (st.compact ? 'compact' : 'expanded'));
      if (st.dock) setDockSide(st.dock);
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

  const handleSetOverlayMode = useCallback((nextMode: OverlayMode) => {
    setOverlayMode(nextMode);
    if (window.spireCoach?.isElectron) {
      if (window.spireCoach.setMode) {
        window.spireCoach.setMode(nextMode);
      } else {
        window.spireCoach.setCompact(nextMode !== 'expanded');
      }
    }
  }, []);

  const handleToggleDock = useCallback(() => {
    setDockSide((prev) => {
      const next = prev === 'right' ? 'left' : 'right';
      if (window.spireCoach?.isElectron && window.spireCoach.setDock) {
        window.spireCoach.setDock(next);
      }
      return next;
    });
  }, []);

  const handleCloseOverlay = useCallback(() => {
    if (window.spireCoach?.isElectron && window.spireCoach.closeWindow) {
      window.spireCoach.closeWindow();
    }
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

  // Probe local AI runtimes & selected provider (only runs in Electron or when ?bridge=1 is explicitly active)
  const refreshOllamaStatus = useCallback(async () => {
    try {
      const targetUrl = aiProvider === 'openai-compat' ? customBaseUrl : undefined;
      let st: OllamaStatus | null = null;

      if (window.spireCoach?.detectLocalRuntimes) {
        const disc = await window.spireCoach.detectLocalRuntimes();
        setRuntimeDiscovery(disc);
      } else if (enableBridge) {
        const disc = (await fetch('http://127.0.0.1:43821/api/ai/runtimes').then((r) =>
          r.json(),
        )) as LocalRuntimeDiscovery;
        setRuntimeDiscovery(disc);
      }

      if (window.spireCoach?.getOllamaStatus) {
        st = await window.spireCoach.getOllamaStatus({ provider: aiProvider, baseUrl: targetUrl });
      } else if (enableBridge) {
        const qs = new URLSearchParams({ provider: aiProvider });
        if (targetUrl) qs.set('baseUrl', targetUrl);
        st = (await fetch(`http://127.0.0.1:43821/api/ollama/status?${qs.toString()}`).then((r) =>
          r.json(),
        )) as OllamaStatus;
      }

      if (st) {
        setOllamaStatus(st);
        if (st.models.length > 0) {
          setVisionModel((prev) => (st!.models.includes(prev) ? prev : st!.visionModel));
          setChatModel((prev) => (st!.models.includes(prev) ? prev : st!.chatModel));
        }
      }
      return st;
    } catch {
      return null;
    }
  }, [enableBridge, aiProvider, customBaseUrl]);

  useEffect(() => {
    if (window.spireCoach?.isElectron || enableBridge) {
      refreshOllamaStatus();
    }
  }, [enableBridge, refreshOllamaStatus]);

  const handleStartOllama = useCallback(async () => {
    setIsStartingOllama(true);
    setScanError(null);
    try {
      let st: OllamaStatus | null = null;
      if (window.spireCoach?.startOllama) {
        st = await window.spireCoach.startOllama();
      } else if (enableBridge) {
        st = (await fetch('http://127.0.0.1:43821/api/ollama/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }).then((r) => r.json())) as OllamaStatus;
      }
      if (st) {
        setOllamaStatus(st);
        if (st.available && st.models.length > 0) {
          setVisionModel((prev) => (st!.models.includes(prev) ? prev : st!.visionModel));
          setChatModel((prev) => (st!.models.includes(prev) ? prev : st!.chatModel));
          setToast(`Ollama online (${st.models.join(', ')})`);
        } else {
          setScanError(st.error || 'Could not start Ollama locally');
        }
      } else {
        setScanError('Start Ollama locally or launch via Electron overlay / ?bridge=1');
      }
    } finally {
      setIsStartingOllama(false);
    }
  }, [enableBridge]);

  const applyVisionScanPayload = useCallback(
    (payload: { model: string; latencyMs: number; rawContent: string; sourceName?: string }) => {
      const parsed = parseOllamaVisionResponse(payload.rawContent);
      const resolved = resolveVisionCards(parsed, codex, run.characterId);
      setLastScan({
        timestamp: new Date().toISOString(),
        model: payload.model,
        latencyMs: payload.latencyMs,
        sourceName: payload.sourceName,
        vision: resolved,
      });
      if (resolved.matchedCardIds.length > 0) {
        setOfferedCards(resolved.matchedCardIds.slice(0, 3));
      }
    },
    [codex, run.characterId],
  );

  const handleScanScreen = useCallback(async () => {
    if (isScanningScreen) return;
    setIsScanningScreen(true);
    setScanError(null);
    try {
      if (!window.spireCoach?.scanScreenWithOllama) {
        setScanError('Live window capture requires Electron overlay — paste a screenshot (Ctrl+V) in web mode.');
        return;
      }

      // Mode 1: Instant Windows Native OCR (~0.3s, 0 VRAM, zero game lag!)
      if (scanMode === 'fast-ocr' && window.spireCoach.scanScreenWithOcr) {
        const ocr = await window.spireCoach.scanScreenWithOcr();
        const vision = parseNativeOcrScreen(ocr, run, codex);
        setLastScan({
          timestamp: new Date().toISOString(),
          mode: 'fast-ocr',
          model: 'Windows OCR + Codex',
          latencyMs: ocr.latencyMs,
          sourceName: ocr.sourceName,
          vision,
        });
        if (vision.matchedCardIds.length > 0) {
          setOfferedCards(vision.matchedCardIds.slice(0, 3));
        }
        return;
      }

      // Mode 2: Local Vision LLM (Ollama / llama.cpp / LM Studio)
      let currentStatus = await refreshOllamaStatus();
      if (!currentStatus?.available && aiProvider === 'ollama' && window.spireCoach.startOllama) {
        currentStatus = await window.spireCoach.startOllama();
        if (currentStatus) setOllamaStatus(currentStatus);
      }
      if (!currentStatus?.available) {
        setScanError(currentStatus?.error || `${aiProvider} is not running locally`);
        return;
      }

      const runContext = buildOllamaRunContext(run, codex, analysis, draft);
      const chosenVision = currentStatus.models.includes(visionModel)
        ? visionModel
        : currentStatus.visionModel;

      const result = await window.spireCoach.scanScreenWithOllama({
        mode: 'vlm',
        provider: aiProvider,
        baseUrl: aiProvider === 'openai-compat' ? customBaseUrl : undefined,
        model: chosenVision,
        runContext,
      });
      applyVisionScanPayload({
        model: result.model || chosenVision,
        latencyMs: result.latencyMs,
        rawContent: result.rawContent || '',
        sourceName: result.sourceName,
      });
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Screen scan failed');
    } finally {
      setIsScanningScreen(false);
    }
  }, [
    isScanningScreen,
    scanMode,
    aiProvider,
    customBaseUrl,
    refreshOllamaStatus,
    run,
    codex,
    analysis,
    draft,
    visionModel,
    applyVisionScanPayload,
  ]);

  const handleAnalyzeUploadedImage = useCallback(
    async (imageBase64: string, sourceName: string) => {
      if (isScanningScreen) return;
      setIsScanningScreen(true);
      setScanError(null);
      try {
        // Instant OCR path for pasted/uploaded screenshots
        if (scanMode === 'fast-ocr') {
          if (window.spireCoach?.scanImageWithOcr) {
            const ocr = await window.spireCoach.scanImageWithOcr(imageBase64);
            const vision = parseNativeOcrScreen(ocr, run, codex);
            setLastScan({
              timestamp: new Date().toISOString(),
              mode: 'fast-ocr',
              model: 'Windows OCR + Codex',
              latencyMs: ocr.latencyMs,
              sourceName,
              vision,
            });
            if (vision.matchedCardIds.length > 0) setOfferedCards(vision.matchedCardIds.slice(0, 3));
            return;
          }
          if (enableBridge) {
            const res = await fetch('http://127.0.0.1:43821/api/ocr/scan-image', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ imageBase64 }),
            });
            const ocr = await res.json();
            if (!res.ok) throw new Error(ocr.error || 'OCR scan failed');
            const vision = parseNativeOcrScreen(ocr, run, codex);
            setLastScan({
              timestamp: new Date().toISOString(),
              mode: 'fast-ocr',
              model: 'Windows OCR + Codex',
              latencyMs: ocr.latencyMs,
              sourceName,
              vision,
            });
            if (vision.matchedCardIds.length > 0) setOfferedCards(vision.matchedCardIds.slice(0, 3));
            return;
          }
        }

        const runContext = buildOllamaRunContext(run, codex, analysis, draft);
        if (enableBridge || window.spireCoach?.isElectron) {
          const res = await fetch('http://127.0.0.1:43821/api/ollama/analyze-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64,
              provider: aiProvider,
              baseUrl: aiProvider === 'openai-compat' ? customBaseUrl : undefined,
              model: visionModel,
              runContext,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Vision request failed');
          applyVisionScanPayload({ ...data, sourceName });
        } else {
          setScanError('Launch with Electron overlay or ?bridge=1 to analyze screenshots locally.');
        }
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Image analysis failed');
      } finally {
        setIsScanningScreen(false);
      }
    },
    [
      isScanningScreen,
      scanMode,
      aiProvider,
      customBaseUrl,
      run,
      codex,
      analysis,
      draft,
      enableBridge,
      visionModel,
      applyVisionScanPayload,
    ],
  );

  const handleBuildCustomModel = useCallback(
    async (baseModel: string) => {
      if (isBuildingCustomModel) return;
      setIsBuildingCustomModel(true);
      setScanError(null);
      try {
        let st: OllamaStatus | null = null;
        if (window.spireCoach?.createCustomSts2Model) {
          st = await window.spireCoach.createCustomSts2Model({ baseModel, numThread: 4 });
        } else if (enableBridge) {
          const res = await fetch('http://127.0.0.1:43821/api/ollama/create-sts2-model', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ baseModel, numThread: 4 }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to build spire-coach-sts2');
          st = data as OllamaStatus;
        } else {
          throw new Error('Launch Electron overlay or ?bridge=1 to build spire-coach-sts2 locally.');
        }

        if (st) {
          setOllamaStatus(st);
          setAiProvider('ollama');
          setChatModel(st.chatModel);
          setToast(`Custom STS2 Ollama model built & activated (${st.chatModel})`);
        }
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Failed to build custom STS2 model');
      } finally {
        setIsBuildingCustomModel(false);
      }
    },
    [isBuildingCustomModel, enableBridge],
  );

  const handleRequestDecision = useCallback(
    async (decisionType: Sts2DecisionType) => {
      if (isDeciding) return;
      setIsDeciding(true);
      setScanError(null);
      try {
        let currentStatus = await refreshOllamaStatus();
        if (!currentStatus?.available && aiProvider === 'ollama' && window.spireCoach?.startOllama) {
          currentStatus = await window.spireCoach.startOllama();
          if (currentStatus) setOllamaStatus(currentStatus);
        }

        const ragPrompt = buildSts2RagDecisionPrompt(decisionType, run, codex, {
          offeredCards,
          analysis,
          draft,
        });

        const chosenModel =
          currentStatus?.models.includes(chatModel)
            ? chatModel
            : currentStatus?.chatModel || chatModel;

        let result: { model: string; latencyMs: number; rawContent: string };

        if (window.spireCoach?.askSts2Decision) {
          result = await window.spireCoach.askSts2Decision({
            ragPrompt,
            provider: aiProvider,
            baseUrl: aiProvider === 'openai-compat' ? customBaseUrl : undefined,
            model: chosenModel,
          });
        } else if (enableBridge) {
          const res = await fetch('http://127.0.0.1:43821/api/ollama/decision', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ragPrompt,
              provider: aiProvider,
              baseUrl: aiProvider === 'openai-compat' ? customBaseUrl : undefined,
              model: chosenModel,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'STS2 decision failed');
          result = data;
        } else {
          throw new Error('Launch Electron overlay or ?bridge=1 to query spire-coach-sts2.');
        }

        const decision = parseSts2DecisionResponse(result.rawContent);
        setLastDecision({
          decisionType,
          model: result.model,
          latencyMs: result.latencyMs,
          timestamp: new Date().toISOString(),
          decision,
        });
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'STS2 decision failed');
      } finally {
        setIsDeciding(false);
      }
    },
    [
      isDeciding,
      refreshOllamaStatus,
      aiProvider,
      customBaseUrl,
      run,
      codex,
      offeredCards,
      analysis,
      draft,
      chatModel,
      enableBridge,
    ],
  );

  const handleAskOllamaCoach = useCallback(
    async (question: string) => {
      if (isAskingCoach) return;
      setIsAskingCoach(true);
      setScanError(null);
      try {
        let currentStatus = await refreshOllamaStatus();
        if (!currentStatus?.available && aiProvider === 'ollama' && window.spireCoach?.startOllama) {
          currentStatus = await window.spireCoach.startOllama();
          if (currentStatus) setOllamaStatus(currentStatus);
        }

        const runContext = buildOllamaRunContext(run, codex, analysis, draft);
        const ragFacts = extractMentionedCodexFacts(question, codex);
        const groundedQuestion =
          ragFacts.length > 0
            ? `${question}\n\nVerified Spire Codex facts:\n${ragFacts.join('\n')}`
            : question;
        const chosenModel =
          currentStatus?.models.includes(chatModel)
            ? chatModel
            : currentStatus?.chatModel || chatModel;
        let result: { model: string; latencyMs: number; answer: string };

        if (window.spireCoach?.askOllamaCoach) {
          result = await window.spireCoach.askOllamaCoach({
            question: groundedQuestion,
            provider: aiProvider,
            baseUrl: aiProvider === 'openai-compat' ? customBaseUrl : undefined,
            model: chosenModel,
            runContext,
          });
        } else if (enableBridge) {
          const res = await fetch('http://127.0.0.1:43821/api/ollama/ask', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              question: groundedQuestion,
              provider: aiProvider,
              baseUrl: aiProvider === 'openai-compat' ? customBaseUrl : undefined,
              model: chosenModel,
              runContext,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Local AI ask failed');
          result = data;
        } else {
          throw new Error('Launch Electron overlay or open with ?bridge=1 to chat with local AI.');
        }

        setQaHistory((prev) => [
          { question, answer: result.answer, model: result.model, latencyMs: result.latencyMs },
          ...prev,
        ]);
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Local AI request failed');
      } finally {
        setIsAskingCoach(false);
      }
    },
    [
      isAskingCoach,
      refreshOllamaStatus,
      aiProvider,
      customBaseUrl,
      run,
      codex,
      analysis,
      draft,
      chatModel,
      enableBridge,
    ],
  );

  // Listen to Electron global hotkey Ctrl/Cmd+Shift+S
  useEffect(() => {
    const api = window.spireCoach;
    if (!api?.onOllamaHotkeyScan) return;
    return api.onOllamaHotkeyScan(() => {
      handleScanScreen();
    });
  }, [handleScanScreen]);
  const liveIncoming = useMemo(() => {
    const live = run.liveCombat;
    if (live?.active && live.enemies.length > 0) {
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
    }

    if (lastScan && lastScan.vision.incomingDamage > 0) {
      return calculateIncomingCombatMath(
        [
          {
            id: 'ollama-scan-incoming',
            label: lastScan.vision.enemyIntentSummary || 'Visible Enemy Intent',
            baseDamage: lastScan.vision.incomingDamage,
            hits: 1,
            enemyStrength: 0,
            enemyWeak: false,
            playerVulnerable: false,
          },
        ],
        run.currentHp,
        lastScan.vision.playerBlock ?? 0,
      );
    }

    return null;
  }, [run.liveCombat, run.currentHp, lastScan]);

  const liveBestTurnLine = useMemo(() => {
    const live = run.liveCombat;
    if (!live?.active || live.hand.length === 0 || live.enemies.length === 0) return null;
    const playerStr = live.playerPowers.find((p) => p.id === 'STRENGTH')?.amount ?? 0;
    const playerDex = live.playerPowers.find((p) => p.id === 'DEXTERITY')?.amount ?? 0;
    const playerWeak = live.playerPowers.some((p) => p.id === 'WEAK' && p.amount > 0);
    const playerVuln = live.playerPowers.some((p) => p.id === 'VULNERABLE' && p.amount > 0);
    const playerFrail = live.playerPowers.some((p) => p.id === 'FRAIL' && p.amount > 0);

    return solveCombatTurn(
      live.hand,
      {
        hp: run.currentHp,
        maxHp: run.maxHp,
        block: live.playerBlock,
        energy: live.energy,
        stars: live.stars,
        strength: playerStr,
        dexterity: playerDex,
        weak: playerWeak,
        vulnerable: playerVuln,
        frail: playerFrail,
      },
      live.enemies.map((e, i) => ({
        id: `live-solve-${i}`,
        name: e.name,
        hp: Math.max(1, e.currentHp),
        block: e.block,
        intentDamage: e.intentDamage,
        intentHits: e.intentHits,
        strength: e.powers.find((p) => p.id === 'STRENGTH')?.amount ?? 0,
        weak: e.powers.some((p) => p.id === 'WEAK' && p.amount > 0),
        vulnerable: e.powers.some((p) => p.id === 'VULNERABLE' && p.amount > 0),
      })),
      codex,
    ).bestLine;
  }, [run.liveCombat, run.currentHp, run.maxHp, codex]);

  const isCompactView = overlayMode !== 'expanded';
  const hasOfferedCards = offeredCards.some((c) => Boolean(c));

  return (
    <div
      className={`app-shell ${isOverlayMode ? 'is-overlay' : ''} ${
        isCompactView ? 'is-compact' : ''
      } ${overlayMode === 'mini' ? 'is-mini' : ''}`}
      style={!window.spireCoach?.isElectron ? { opacity } : undefined}
    >
      {overlayMode !== 'mini' && (
        <TopBar
          run={run}
          activePresetKey={activePresetKey}
          onSelectPreset={handleSelectPreset}
          onUploadFiles={handleUploadFiles}
          onSyncCodex={handleSyncCodex}
          isSyncingCodex={isSyncingCodex}
          codexSyncedAt={codexSnapshot.syncedAt}
          overlayMode={overlayMode}
          onSetOverlayMode={handleSetOverlayMode}
          opacity={opacity}
          onChangeOpacity={handleChangeOpacity}
          overlayState={overlayState}
          onToggleClickThrough={handleToggleClickThrough}
          onHideOverlay={handleHideOverlay}
          onCloseOverlay={handleCloseOverlay}
          bridgeStatus={bridgeStatus}
        />
      )}

      {toast && !isCompactView && (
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

      {isCompactView ? (
        <CompactHud
          run={run}
          mode={overlayMode}
          dock={dockSide}
          analysis={analysis}
          draft={draft}
          campfire={campfire}
          liveIncoming={liveIncoming}
          liveBestTurnLine={liveBestTurnLine}
          hasOfferedCards={hasOfferedCards}
          scanMode={scanMode}
          ollamaStatus={ollamaStatus}
          isScanning={isScanningScreen}
          lastScan={lastScan}
          scanError={scanError}
          isDeciding={isDeciding}
          lastDecision={lastDecision}
          onRequestDecision={handleRequestDecision}
          onScanScreen={handleScanScreen}
          onSetMode={handleSetOverlayMode}
          onToggleDock={handleToggleDock}
          onOpenFullPanel={() => handleSetOverlayMode('expanded')}
          onClose={handleCloseOverlay}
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
            <Suspense
              fallback={
                <div className="panel muted" style={{ textAlign: 'center', padding: 24 }}>
                  Loading module...
                </div>
              }
            >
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

            {activeTab === 'ollama' && (
              <OllamaCoachTab
                run={run}
                codex={codex}
                draft={draft}
                scanMode={scanMode}
                onChangeScanMode={setScanMode}
                aiProvider={aiProvider}
                onChangeAiProvider={setAiProvider}
                customBaseUrl={customBaseUrl}
                onChangeCustomBaseUrl={setCustomBaseUrl}
                runtimeDiscovery={runtimeDiscovery}
                ollamaStatus={ollamaStatus}
                visionModel={visionModel}
                chatModel={chatModel}
                onChangeVisionModel={setVisionModel}
                onChangeChatModel={setChatModel}
                onRefreshStatus={refreshOllamaStatus}
                onStartOllama={handleStartOllama}
                isStartingOllama={isStartingOllama}
                onBuildCustomModel={handleBuildCustomModel}
                isBuildingCustomModel={isBuildingCustomModel}
                isDeciding={isDeciding}
                lastDecision={lastDecision}
                onRequestDecision={handleRequestDecision}
                isScanning={isScanningScreen}
                lastScan={lastScan}
                scanError={scanError}
                onScanScreen={handleScanScreen}
                onAnalyzeUploadedImage={handleAnalyzeUploadedImage}
                onAskCoach={handleAskOllamaCoach}
                isAsking={isAskingCoach}
                qaHistory={qaHistory}
                onOpenDraftTab={() => setActiveTab('draft')}
              />
            )}
            </Suspense>
          </main>
        </>
      )}
    </div>
  );
};

export default App;
