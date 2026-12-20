/**
 * Frameless, Transparent, Always-On-Top Electron Overlay for Spire Coach.
 *
 * Defaults to a slim, non-blocking Compact HUD docked in the top-right corner
 * so it never covers your hand, enemies, or card rewards.
 *
 * Global Hotkeys:
 *  - Ctrl/Cmd+Shift+O : Show / Hide overlay
 *  - Ctrl/Cmd+Shift+L : Toggle click-through lock via setIgnoreMouseEvents(true, { forward: true })
 *  - Ctrl/Cmd+Shift+S : Scan Slay the Spire 2 screen with local Ollama vision model
 */
import { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isNativeOcrSupported,
  runNativeOcrOnBase64,
  shutdownOcrWorker,
  warmupNativeOcr,
} from '../server/ocrEngine.mjs';
import {
  analyzeScreenWithOllama,
  askOllamaCoach,
  askSts2Decision,
  createCustomSts2Model,
  detectAllLocalRuntimes,
  getProviderStatus,
  startOllamaServer,
  warmupOllamaModel,
} from '../server/ollamaClient.mjs';
import { SaveWatcher } from '../server/saveWatcher.mjs';
import { startBridgeServer } from '../server/bridge.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

let mainWindow = null;
let saveWatcher = null;
let bridgeHandle = null;
let isClickThrough = false;
let overlayMode = 'compact'; // 'mini' | 'compact' | 'expanded'
let dockSide = 'right'; // 'left' | 'right'
let currentOpacity = 0.88;

const MODE_SIZES = {
  mini: { width: 324, height: 48 },
  compact: { width: 344, height: 416 },
  expanded: { width: 1060, height: 700 },
};

function positionWindowForMode(mode = overlayMode, side = dockSide) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const display = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = display.workAreaSize;
  const target = MODE_SIZES[mode] || MODE_SIZES.compact;
  const w = Math.min(target.width, screenWidth - 24);
  const h = Math.min(target.height, screenHeight - 24);
  const margin = 14;
  const x = side === 'left' ? margin : Math.max(margin, screenWidth - w - margin);
  const y = margin;

  mainWindow.setBounds({ x, y, width: w, height: h }, true);
}

function syncOverlayState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('overlay:state', {
    clickThrough: isClickThrough,
    opacity: currentOpacity,
    compact: overlayMode !== 'expanded',
    mode: overlayMode,
    dock: dockSide,
    visible: mainWindow.isVisible(),
  });
}

function setClickThrough(locked) {
  isClickThrough = Boolean(locked);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setIgnoreMouseEvents(isClickThrough, { forward: true });
    syncOverlayState();
  }
}

function toggleVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.showInactive();
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  syncOverlayState();
}

function setOverlayMode(nextMode) {
  const valid = nextMode === 'mini' || nextMode === 'compact' || nextMode === 'expanded'
    ? nextMode
    : 'compact';
  overlayMode = valid;
  positionWindowForMode(overlayMode, dockSide);
  syncOverlayState();
  return overlayMode;
}

function setDockSide(nextSide) {
  dockSide = nextSide === 'left' ? 'left' : 'right';
  positionWindowForMode(overlayMode, dockSide);
  syncOverlayState();
  return dockSide;
}

function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = display.workAreaSize;
  const initial = MODE_SIZES[overlayMode];
  const winWidth = Math.min(initial.width, screenWidth - 24);
  const winHeight = Math.min(initial.height, screenHeight - 24);

  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    x: Math.max(14, screenWidth - winWidth - 14),
    y: 14,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: true,
    hasShadow: false,
    paintWhenInitiallyHidden: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: true,
      spellcheck: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setOpacity(currentOpacity);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(`${devUrl}?overlay=1`);
  } else {
    mainWindow.loadFile(path.join(ROOT, 'dist', 'index.html'), {
      query: { overlay: '1' },
    });
  }

  mainWindow.webContents.on('did-finish-load', () => {
    syncOverlayState();
    if (saveWatcher) {
      mainWindow.webContents.send('saves:update', saveWatcher.getState());
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function captureGameScreenshot(preferCompactSize = true) {
  const thumbSize = preferCompactSize
    ? { width: 1024, height: 576 }
    : { width: 1280, height: 720 };

  // First try capturing the Slay the Spire 2 game window directly so the overlay never obscures it
  const windowSources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: thumbSize,
  });

  const sts2Window = windowSources.find(
    (s) =>
      /slay\s*the\s*spire/i.test(s.name || '') &&
      !/spire\s*coach/i.test(s.name || '') &&
      !s.thumbnail.isEmpty(),
  );

  if (sts2Window) {
    const jpeg = sts2Window.thumbnail.toJPEG(78);
    return {
      sourceName: sts2Window.name,
      captureType: 'window',
      imageBase64: jpeg.toString('base64'),
    };
  }

  // Fallback to primary display screen; briefly make overlay invisible so it doesn't capture itself
  const wasVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  if (wasVisible && mainWindow) {
    mainWindow.setOpacity(0);
    await new Promise((r) => setTimeout(r, 60));
  }

  try {
    const screenSources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: thumbSize,
    });
    const primary = screenSources[0];
    if (!primary || primary.thumbnail.isEmpty()) {
      throw new Error('Could not capture screen image');
    }
    const jpeg = primary.thumbnail.toJPEG(78);
    return {
      sourceName: primary.name || 'Primary Display',
      captureType: 'screen',
      imageBase64: jpeg.toString('base64'),
    };
  } finally {
    if (wasVisible && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setOpacity(currentOpacity);
    }
  }
}

function registerShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+O', () => {
    toggleVisibility();
  });

  globalShortcut.register('CommandOrControl+Shift+L', () => {
    setClickThrough(!isClickThrough);
  });

  globalShortcut.register('CommandOrControl+Shift+S', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) {
        mainWindow.showInactive();
      }
      mainWindow.webContents.send('ollama:hotkey-scan');
    }
  });
}

function registerIpc() {
  ipcMain.handle('overlay:get-state', () => ({
    clickThrough: isClickThrough,
    opacity: currentOpacity,
    compact: overlayMode !== 'expanded',
    mode: overlayMode,
    dock: dockSide,
    visible: mainWindow ? mainWindow.isVisible() : false,
  }));

  ipcMain.handle('overlay:set-opacity', (_event, value) => {
    const clamped = Math.max(0.25, Math.min(1, Number(value) || 0.88));
    currentOpacity = clamped;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setOpacity(clamped);
    }
    syncOverlayState();
    return clamped;
  });

  ipcMain.handle('overlay:set-click-through', (_event, locked) => {
    setClickThrough(locked);
    return isClickThrough;
  });

  ipcMain.handle('overlay:set-compact', (_event, compact) => {
    setOverlayMode(compact ? 'compact' : 'expanded');
    return overlayMode !== 'expanded';
  });

  ipcMain.handle('overlay:set-mode', (_event, mode) => setOverlayMode(mode));

  ipcMain.handle('overlay:set-dock', (_event, side) => setDockSide(side));

  ipcMain.handle('overlay:toggle-visibility', () => {
    toggleVisibility();
    return mainWindow ? mainWindow.isVisible() : false;
  });

  ipcMain.handle('overlay:close', () => {
    app.quit();
  });

  ipcMain.handle('saves:get-state', () => (saveWatcher ? saveWatcher.getState() : null));

  ipcMain.handle('saves:rescan', () => {
    if (!saveWatcher) return null;
    saveWatcher.rescan();
    return saveWatcher.getState();
  });

  ipcMain.handle('ollama:status', async (_event, payload) => {
    if (typeof payload === 'string' || !payload) {
      return getProviderStatus('ollama', payload);
    }
    return getProviderStatus(payload.provider || 'ollama', payload.baseUrl);
  });

  ipcMain.handle('ai:detect-runtimes', async (_event, customUrls) => {
    return detectAllLocalRuntimes(customUrls || {});
  });

  ipcMain.handle('ollama:start', async (_event, baseUrl) => {
    return startOllamaServer(baseUrl);
  });

  ipcMain.handle('ocr:scan-screen', async () => {
    const capture = await captureGameScreenshot();
    const ocr = await runNativeOcrOnBase64(capture.imageBase64);
    return {
      ...ocr,
      sourceName: capture.sourceName,
      captureType: capture.captureType,
    };
  });

  ipcMain.handle('ocr:scan-image', async (_event, imageBase64) => {
    return runNativeOcrOnBase64(imageBase64);
  });

  ipcMain.handle('ollama:scan-screen', async (_event, payload = {}) => {
    const capture = await captureGameScreenshot();
    if (payload.mode === 'fast-ocr' && isNativeOcrSupported()) {
      const ocr = await runNativeOcrOnBase64(capture.imageBase64);
      return {
        mode: 'fast-ocr',
        ...ocr,
        sourceName: capture.sourceName,
        captureType: capture.captureType,
      };
    }

    const analysis = await analyzeScreenWithOllama({
      imageBase64: capture.imageBase64,
      provider: payload.provider || 'ollama',
      model: payload.model,
      runContext: payload.runContext,
      baseUrl: payload.baseUrl,
    });
    return {
      mode: 'vlm',
      ...analysis,
      sourceName: capture.sourceName,
      captureType: capture.captureType,
    };
  });

  ipcMain.handle('ollama:ask', async (_event, payload = {}) => {
    return askOllamaCoach(payload);
  });

  ipcMain.handle('ollama:create-sts2-model', async (_event, payload = {}) => {
    return createCustomSts2Model(payload);
  });

  ipcMain.handle('ollama:decision', async (_event, payload = {}) => {
    return askSts2Decision(payload);
  });
}

app.whenReady().then(() => {
  saveWatcher = new SaveWatcher();
  saveWatcher.start();

  if (process.env.SPIRE_COACH_DISABLE_BRIDGE !== '1') {
    try {
      bridgeHandle = startBridgeServer({ watcher: saveWatcher });
    } catch {
      // Port may already be in use; IPC still works
    }
  }

  saveWatcher.on('update', (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('saves:update', state);
    }
  });

  registerIpc();
  createOverlayWindow();
  registerShortcuts();

  // Warm up persistent Windows OCR worker + active custom STS2 Ollama model quietly after UI renders
  if (isNativeOcrSupported()) {
    const warmupTimer = setTimeout(() => {
      warmupNativeOcr().catch(() => {});
    }, 1200);
    if (warmupTimer.unref) warmupTimer.unref();
  }
  const ollamaWarmupTimer = setTimeout(() => {
    warmupOllamaModel().catch(() => {});
  }, 2600);
  if (ollamaWarmupTimer.unref) ollamaWarmupTimer.unref();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createOverlayWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  shutdownOcrWorker();
  if (bridgeHandle) {
    bridgeHandle.close().catch(() => {});
  }
  if (saveWatcher) {
    saveWatcher.stop();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
