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

export interface OverlayWindowState {
  clickThrough: boolean;
  opacity: number;
  compact: boolean;
  visible: boolean;
}

export interface ElectronSpireCoachAPI {
  isElectron: boolean;
  getOverlayState: () => Promise<OverlayWindowState>;
  setOpacity: (value: number) => Promise<number>;
  setClickThrough: (locked: boolean) => Promise<boolean>;
  setCompact: (compact: boolean) => Promise<boolean>;
  toggleVisibility: () => Promise<boolean>;
  getSaveState: () => Promise<WatcherBridgePayload | null>;
  rescanSaves: () => Promise<WatcherBridgePayload | null>;
  onOverlayState: (cb: (state: OverlayWindowState) => void) => () => void;
  onSaveUpdate: (cb: (state: WatcherBridgePayload) => void) => () => void;
}

declare global {
  interface Window {
    spireCoach?: ElectronSpireCoachAPI;
  }
}
