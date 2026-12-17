// Zero-mod automatic read-only Save Watcher for Slay the Spire 2.
//
// Auto-discovers and watches:
//  - current_run.save
//  - current_run_mp.save
//  - history/<run>.run
//  - spire_coach_live.json (optional read-only companion mod live combat telemetry)
//
// Cross-platform search roots:
//  - Windows:      %APPDATA%\SlayTheSpire2\steam\*\profile*\saves
//  - macOS:        ~/Library/Application Support/SlayTheSpire2/steam/<steamId>/profile<N>/saves
//  - Linux native: ~/.local/share/SlayTheSpire2/steam/<steamId>/profile<N>/saves
//  - Steam Deck / Proton (AppID 2868840):
//                  ~/.local/share/Steam/steamapps/compatdata/2868840/pfx/drive_c/users/steamuser/AppData/Roaming/SlayTheSpire2/...
//                  ~/.steam/steam/steamapps/compatdata/2868840/pfx/drive_c/users/steamuser/AppData/Roaming/SlayTheSpire2/...
//                  ~/.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/compatdata/2868840/...
import EventEmitter from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROTON_APP_ID = '2868840';

export function getCandidateBaseRoots(env = process.env, platform = process.platform, homeDir = os.homedir()) {
  const roots = new Set();

  if (env.STS2_SAVE_DIR) {
    roots.add(path.resolve(env.STS2_SAVE_DIR));
  }

  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    roots.add(path.join(appData, 'SlayTheSpire2'));
  } else if (platform === 'darwin') {
    roots.add(path.join(homeDir, 'Library', 'Application Support', 'SlayTheSpire2'));
  } else {
    // Linux native + Steam Deck / Proton + Flatpak Steam
    const xdgData = env.XDG_DATA_HOME || path.join(homeDir, '.local', 'share');
    roots.add(path.join(xdgData, 'SlayTheSpire2'));
    roots.add(path.join(homeDir, '.local', 'share', 'SlayTheSpire2'));

    const steamRoots = [
      path.join(homeDir, '.local', 'share', 'Steam'),
      path.join(homeDir, '.steam', 'steam'),
      path.join(homeDir, '.steam', 'root'),
      path.join(homeDir, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
    ];
    for (const steamRoot of steamRoots) {
      roots.add(
        path.join(
          steamRoot,
          'steamapps',
          'compatdata',
          PROTON_APP_ID,
          'pfx',
          'drive_c',
          'users',
          'steamuser',
          'AppData',
          'Roaming',
          'SlayTheSpire2',
        ),
      );
    }
  }

  return Array.from(roots);
}

function safeReaddir(dirPath) {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

export function discoverSaveDirectories(customRoots) {
  const baseRoots = customRoots && customRoots.length > 0 ? customRoots : getCandidateBaseRoots();
  const discovered = new Set();

  for (const base of baseRoots) {
    if (!fs.existsSync(base)) continue;

    // Direct save directory override (e.g. STS2_SAVE_DIR points straight to saves/)
    if (
      fs.existsSync(path.join(base, 'current_run.save')) ||
      fs.existsSync(path.join(base, 'current_run_mp.save')) ||
      fs.existsSync(path.join(base, 'spire_coach_live.json')) ||
      fs.existsSync(path.join(base, 'history'))
    ) {
      discovered.add(base);
    }

    // Standard layout: <base>/steam/<steamId>/profile<N>/saves
    const steamDir = path.join(base, 'steam');
    if (fs.existsSync(steamDir)) {
      for (const steamUser of safeReaddir(steamDir)) {
        if (!steamUser.isDirectory()) continue;
        const userDir = path.join(steamDir, steamUser.name);
        for (const profile of safeReaddir(userDir)) {
          if (!profile.isDirectory() || !/^profile/i.test(profile.name)) continue;
          const savesDir = path.join(userDir, profile.name, 'saves');
          if (fs.existsSync(savesDir)) {
            discovered.add(savesDir);
          }
          // Also check if history/ or saves live directly under profile dir
          const profileDir = path.join(userDir, profile.name);
          if (
            fs.existsSync(path.join(profileDir, 'current_run.save')) ||
            fs.existsSync(path.join(profileDir, 'history'))
          ) {
            discovered.add(profileDir);
          }
        }
      }
    }

    // Fallback non-steam / default profile layout: <base>/default/profile*/saves or <base>/profile*/saves
    for (const entry of safeReaddir(base)) {
      if (!entry.isDirectory()) continue;
      if (/^profile/i.test(entry.name)) {
        const savesDir = path.join(base, entry.name, 'saves');
        if (fs.existsSync(savesDir)) discovered.add(savesDir);
      }
    }
  }

  return Array.from(discovered);
}

function readJsonSafely(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      path: filePath,
      mtimeMs: stat.mtimeMs,
      data: parsed,
    };
  } catch {
    // Save file may be mid-write; caller debounce will retry on next fs event or poll
    return null;
  }
}

export class SaveWatcher extends EventEmitter {
  constructor(options = {}) {
    super();
    this.customRoots = options.roots || null;
    this.pollIntervalMs = options.pollIntervalMs ?? 3500;
    this.debounceMs = options.debounceMs ?? 180;
    this.maxHistoryFiles = options.maxHistoryFiles ?? 120;

    this.watchers = new Map();
    this.pollTimer = null;
    this.debounceTimer = null;
    this.watchedDirs = [];
    this.lastFingerprint = '';
    // Per-file mtime caches: avoids re-reading & re-parsing unchanged saves and 120 history/*.run files
    this.fileCache = new Map();
    this.historyCache = new Map();
    this.lastHistoryKey = '';
    this.cachedHistoryRuns = [];
    this.state = {
      connected: true,
      watchedDirs: [],
      activeSavePath: null,
      activeSaveType: null,
      currentRunRaw: null,
      currentRunMtimeMs: 0,
      liveTelemetryPath: null,
      liveTelemetryRaw: null,
      liveTelemetryMtimeMs: 0,
      historyRuns: [],
      lastUpdatedAt: null,
    };
  }

  start() {
    this.rescan();
    this.pollTimer = setInterval(() => {
      this.rescan();
    }, this.pollIntervalMs);
    if (this.pollTimer.unref) this.pollTimer.unref();
    return this;
  }

  stop() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {
        // ignore close errors
      }
    }
    this.watchers.clear();
  }

  getState() {
    return this.state;
  }

  scheduleRead() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.readAll();
    }, this.debounceMs);
  }

  attachWatcher(dirPath) {
    if (this.watchers.has(dirPath) || !fs.existsSync(dirPath)) return;
    try {
      const watcher = fs.watch(dirPath, { persistent: false }, () => {
        this.scheduleRead();
      });
      watcher.on('error', () => {
        try {
          watcher.close();
        } catch {
          // ignore
        }
        this.watchers.delete(dirPath);
      });
      this.watchers.set(dirPath, watcher);
    } catch {
      // Fall back silently to polling interval if OS refuses watch handle
    }
  }

  rescan() {
    const dirs = discoverSaveDirectories(this.customRoots);
    this.watchedDirs = dirs;

    for (const dir of dirs) {
      this.attachWatcher(dir);
      const historyDir = path.join(dir, 'history');
      if (fs.existsSync(historyDir)) {
        this.attachWatcher(historyDir);
      }
    }

    this.readAll();
  }

  readCachedJson(filePath) {
    try {
      if (!fs.existsSync(filePath)) {
        this.fileCache.delete(filePath);
        return null;
      }
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size === 0) return null;
      const cached = this.fileCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        return cached;
      }
      const parsed = readJsonSafely(filePath);
      if (!parsed) return null;
      const entry = { ...parsed, size: stat.size };
      this.fileCache.set(filePath, entry);
      return entry;
    } catch {
      return null;
    }
  }

  readAll() {
    let newestRun = null;
    let newestRunType = null;
    let newestTelemetry = null;
    const historyFiles = [];

    for (const dir of this.watchedDirs) {
      for (const candidate of [
        { name: 'current_run.save', type: 'singleplayer' },
        { name: 'current_run_mp.save', type: 'multiplayer' },
      ]) {
        const res = this.readCachedJson(path.join(dir, candidate.name));
        if (res && (!newestRun || res.mtimeMs > newestRun.mtimeMs)) {
          newestRun = res;
          newestRunType = candidate.type;
        }
      }

      // Companion mod telemetry may live in saves/ or its parent profile/
      for (const telemetryPath of [
        path.join(dir, 'spire_coach_live.json'),
        path.join(path.dirname(dir), 'spire_coach_live.json'),
      ]) {
        const tel = this.readCachedJson(telemetryPath);
        if (tel && (!newestTelemetry || tel.mtimeMs > newestTelemetry.mtimeMs)) {
          newestTelemetry = tel;
        }
      }

      const historyDir = path.join(dir, 'history');
      if (fs.existsSync(historyDir)) {
        for (const entry of safeReaddir(historyDir)) {
          if (!entry.isFile() || !entry.name.endsWith('.run')) continue;
          const fullPath = path.join(historyDir, entry.name);
          try {
            const stat = fs.statSync(fullPath);
            historyFiles.push({ fullPath, fileName: entry.name, mtimeMs: stat.mtimeMs });
          } catch {
            // ignore transient files
          }
        }
      }
    }

    historyFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const recentHistoryFiles = historyFiles.slice(0, this.maxHistoryFiles);

    const historyKey = recentHistoryFiles.map((h) => `${h.fileName}:${h.mtimeMs}`).join('|');
    const fingerprint = JSON.stringify({
      dirs: this.watchedDirs,
      run: newestRun ? [newestRun.path, newestRun.mtimeMs] : null,
      tel: newestTelemetry ? [newestTelemetry.path, newestTelemetry.mtimeMs] : null,
      hist: historyKey,
    });

    if (fingerprint === this.lastFingerprint) {
      return this.state;
    }

    // Only parse newly added or modified .run files; reuse cached objects for unchanged runs
    if (historyKey !== this.lastHistoryKey) {
      const nextHistory = [];
      const activePaths = new Set();

      for (const hf of recentHistoryFiles) {
        activePaths.add(hf.fullPath);
        const cached = this.historyCache.get(hf.fullPath);
        if (cached && cached.mtimeMs === hf.mtimeMs) {
          nextHistory.push(cached.record);
          continue;
        }
        const parsed = readJsonSafely(hf.fullPath);
        if (parsed?.data) {
          const record = {
            fileName: hf.fileName,
            mtimeMs: parsed.mtimeMs,
            data: parsed.data,
          };
          this.historyCache.set(hf.fullPath, { mtimeMs: hf.mtimeMs, record });
          nextHistory.push(record);
        }
      }

      // Evict deleted/old files from cache
      for (const cachedPath of this.historyCache.keys()) {
        if (!activePaths.has(cachedPath)) {
          this.historyCache.delete(cachedPath);
        }
      }

      this.cachedHistoryRuns = nextHistory;
      this.lastHistoryKey = historyKey;
    }

    this.lastFingerprint = fingerprint;
    this.state = {
      connected: true,
      watchedDirs: this.watchedDirs,
      activeSavePath: newestRun?.path || null,
      activeSaveType: newestRunType,
      currentRunRaw: newestRun?.data || null,
      currentRunMtimeMs: newestRun?.mtimeMs || 0,
      liveTelemetryPath: newestTelemetry?.path || null,
      liveTelemetryRaw: newestTelemetry?.data || null,
      liveTelemetryMtimeMs: newestTelemetry?.mtimeMs || 0,
      historyRuns: this.cachedHistoryRuns,
      lastUpdatedAt: new Date().toISOString(),
    };

    this.emit('update', this.state);
    return this.state;
  }
}
