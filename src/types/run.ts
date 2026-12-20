export interface DeckCardInstance {
  uid: string;
  id: string; // Normalized Codex card ID, e.g. "BASH", "STRIKE_IRONCLAD"
  upgraded: boolean;
  upgradeLevel: number;
  enchantment?: string | null;
  costOverride?: number | null;
}

export interface CombatPowerState {
  id: string;
  amount: number;
}

export interface LiveEnemyState {
  id: string;
  name: string;
  currentHp: number;
  maxHp: number;
  block: number;
  intentType: string;
  intentDamage: number;
  intentHits: number;
  intentBlock: number;
  powers: CombatPowerState[];
}

export interface LiveCombatState {
  active: boolean;
  roundNumber: number;
  energy: number;
  maxEnergy: number;
  stars: number;
  playerBlock: number;
  playerPowers: CombatPowerState[];
  hand: DeckCardInstance[];
  drawPile: DeckCardInstance[];
  discardPile: DeckCardInstance[];
  exhaustPile: DeckCardInstance[];
  enemies: LiveEnemyState[];
}

export interface MapPointSummary {
  floor: number;
  roomType: string;
  encounterId?: string | null;
  damageTaken?: number;
  cardsOffered?: string[];
  cardPicked?: string | null;
  skipped?: boolean;
}

export interface RunState {
  source: 'preset' | 'save-file' | 'live-bridge' | 'electron-watcher';
  sourceLabel: string;
  schemaVersion?: number;
  characterId: string; // IRONCLAD | SILENT | NECROBINDER | REGENT | DEFECT
  actId: string; // OVERGROWTH | UNDERDOCKS | HIVE | GLORY
  actNumber: number; // 1, 2, 3
  floor: number;
  ascension: number;
  currentHp: number;
  maxHp: number;
  gold: number;
  deck: DeckCardInstance[];
  relics: string[];
  potions: string[];
  offeredRewards: string[];
  bossEncounterId?: string | null;
  ancientId?: string | null;
  mapHistory: MapPointSummary[];
  liveCombat?: LiveCombatState | null;
  updatedAt?: string;
}

export interface RunHistoryRecord {
  id: string;
  fileName: string;
  characterId: string;
  win: boolean;
  wasAbandoned: boolean;
  ascension: number;
  floorReached: number;
  deckSize: number;
  deckCardIds: string[];
  relicIds: string[];
  killedByEncounter: string | null;
  cardsOfferedCount: number;
  cardsSkippedCount: number;
  timestampMs: number;
  actReached: number;
}

export interface WatcherBridgePayload {
  connected: boolean;
  watchedDirs: string[];
  activeSavePath: string | null;
  activeSaveType: string | null;
  currentRunRaw: unknown | null;
  currentRunMtimeMs: number;
  liveTelemetryPath: string | null;
  liveTelemetryRaw: unknown | null;
  liveTelemetryMtimeMs: number;
  historyRuns: Array<{
    fileName: string;
    mtimeMs: number;
    data: unknown;
  }>;
  lastUpdatedAt: string | null;
}

export type OverlayMode = 'mini' | 'compact' | 'expanded';
export type LocalAiProvider = 'ollama' | 'llama-cpp' | 'lm-studio' | 'openai-compat';
export type ScreenScanMode = 'fast-ocr' | 'vlm';
export type Sts2DecisionType = 'draft' | 'campfire' | 'boss' | 'shop' | 'ancient' | 'combat' | 'custom';

export interface Sts2StructuredDecision {
  verdict: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  primaryCall: string;
  reasons: string[];
  watchOut: string;
}

export interface Sts2DecisionReport {
  decisionType: Sts2DecisionType;
  model: string;
  latencyMs: number;
  timestamp: string;
  decision: Sts2StructuredDecision;
}

export interface OllamaStatus {
  provider?: LocalAiProvider;
  available: boolean;
  baseUrl: string;
  models: string[];
  visionModel: string;
  chatModel: string;
  customModelReady?: boolean;
  customModelName?: string;
  error: string | null;
}

export interface LocalRuntimeDiscovery {
  nativeOcrAvailable: boolean;
  recommendedScreenMode: ScreenScanMode;
  runtimes: {
    ollama: OllamaStatus;
    'llama-cpp': OllamaStatus;
    'lm-studio': OllamaStatus;
  };
}

export interface OllamaVisionResult {
  screenType: 'card_reward' | 'combat' | 'shop' | 'campfire' | 'event' | 'ancient' | 'map' | 'unknown';
  offeredCards: string[];
  matchedCardIds: string[];
  handCards: string[];
  enemyIntentSummary: string;
  incomingDamage: number;
  energyRemaining: number | null;
  playerBlock: number | null;
  tacticalCall: string;
  reasoning: string;
}

export interface OllamaScanReport {
  timestamp: string;
  mode?: ScreenScanMode;
  model: string;
  latencyMs: number;
  sourceName?: string;
  vision: OllamaVisionResult;
}

export interface OverlayWindowState {
  clickThrough: boolean;
  opacity: number;
  compact: boolean;
  mode?: OverlayMode;
  dock?: 'left' | 'right';
  visible: boolean;
}

export interface ElectronSpireCoachAPI {
  isElectron: boolean;
  getOverlayState: () => Promise<OverlayWindowState>;
  setOpacity: (value: number) => Promise<number>;
  setClickThrough: (locked: boolean) => Promise<boolean>;
  setCompact: (compact: boolean) => Promise<boolean>;
  setMode?: (mode: OverlayMode) => Promise<OverlayMode>;
  setDock?: (side: 'left' | 'right') => Promise<'left' | 'right'>;
  toggleVisibility: () => Promise<boolean>;
  closeWindow?: () => Promise<void>;
  getSaveState: () => Promise<WatcherBridgePayload | null>;
  rescanSaves: () => Promise<WatcherBridgePayload | null>;
  getOllamaStatus?: (payload?: string | { provider: LocalAiProvider; baseUrl?: string }) => Promise<OllamaStatus>;
  detectLocalRuntimes?: (customUrls?: Record<string, string>) => Promise<LocalRuntimeDiscovery>;
  startOllama?: (baseUrl?: string) => Promise<OllamaStatus>;
  scanScreenWithOcr?: () => Promise<{
    engine: string;
    latencyMs: number;
    text: string;
    width: number;
    height: number;
    lines: Array<{ text: string; x: number; y: number; w: number; h: number }>;
    sourceName?: string;
    captureType?: string;
  }>;
  scanImageWithOcr?: (imageBase64: string) => Promise<{
    engine: string;
    latencyMs: number;
    text: string;
    width: number;
    height: number;
    lines: Array<{ text: string; x: number; y: number; w: number; h: number }>;
  }>;
  scanScreenWithOllama?: (payload: {
    mode?: ScreenScanMode;
    provider?: LocalAiProvider;
    model?: string;
    runContext: Record<string, unknown>;
    baseUrl?: string;
  }) => Promise<{
    mode?: ScreenScanMode;
    provider?: LocalAiProvider;
    model?: string;
    engine?: string;
    latencyMs: number;
    rawContent?: string;
    text?: string;
    width?: number;
    height?: number;
    lines?: Array<{ text: string; x: number; y: number; w: number; h: number }>;
    sourceName?: string;
    captureType?: string;
  }>;
  askOllamaCoach?: (payload: {
    question: string;
    provider?: LocalAiProvider;
    model?: string;
    runContext: Record<string, unknown>;
    imageBase64?: string | null;
    baseUrl?: string;
  }) => Promise<{
    provider?: LocalAiProvider;
    model: string;
    latencyMs: number;
    answer: string;
  }>;
  createCustomSts2Model?: (payload?: {
    baseModel?: string;
    numThread?: number;
    baseUrl?: string;
  }) => Promise<OllamaStatus>;
  askSts2Decision?: (payload: {
    ragPrompt: string;
    provider?: LocalAiProvider;
    model?: string;
    baseUrl?: string;
  }) => Promise<{
    provider?: LocalAiProvider;
    model: string;
    latencyMs: number;
    rawContent: string;
  }>;
  onOverlayState: (cb: (state: OverlayWindowState) => void) => () => void;
  onSaveUpdate: (cb: (state: WatcherBridgePayload) => void) => () => void;
  onOllamaHotkeyScan?: (cb: () => void) => () => void;
}

declare global {
  interface Window {
    spireCoach?: ElectronSpireCoachAPI;
  }
}
