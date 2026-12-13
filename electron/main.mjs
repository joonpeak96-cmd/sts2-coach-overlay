/**
 * Frameless, Transparent, Always-On-Top Electron Overlay for Spire Coach.
 *
 * Global Hotkeys:
 *  - Ctrl/Cmd+Shift+O : Show / Hide overlay
 *  - Ctrl/Cmd+Shift+L : Toggle click-through lock via setIgnoreMouseEvents(true, { forward: true })
 */
import { app, BrowserWindow, globalShortcut, ipcMain, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SaveWatcher } from '../server/saveWatcher.mjs';
import { startBridgeServer } from '../server/bridge.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

let mainWindow = null;
let saveWatcher = null;
let bridgeHandle = null;
let isClickThrough = false;
let isCompact = false;
let currentOpacity = 0.96;

const EXPANDED_SIZE = { width: 1120, height: 780 };
const COMPACT_SIZE = { width: 420, height: 245 };

function syncOverlayState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('overlay:state', {
    clickThrough: isClickThrough,
    opacity: currentOpacity,
    compact: isCompact,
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

function setCompactMode(compact) {
  isCompact = Boolean(compact);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const target = isCompact ? COMPACT_SIZE : EXPANDED_SIZE;
  mainWindow.setSize(target.width, target.height, true);
  syncOverlayState();
}

function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = display.workAreaSize;
  const winWidth = Math.min(EXPANDED_SIZE.width, screenWidth - 40);
  const winHeight = Math.min(EXPANDED_SIZE.height, screenHeight - 40);

  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    x: Math.max(20, screenWidth - winWidth - 20),
    y: 20,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: true,
    hasShadow: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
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

function registerShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+O', () => {
    toggleVisibility();
  });

  globalShortcut.register('CommandOrControl+Shift+L', () => {
    setClickThrough(!isClickThrough);
  });
}

function registerIpc() {
  ipcMain.handle('overlay:get-state', () => ({
    clickThrough: isClickThrough,
    opacity: currentOpacity,
    compact: isCompact,
    visible: mainWindow ? mainWindow.isVisible() : false,
  }));

  ipcMain.handle('overlay:set-opacity', (_event, value) => {
    const clamped = Math.max(0.3, Math.min(1, Number(value) || 0.95));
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
    setCompactMode(compact);
    return isCompact;
  });

  ipcMain.handle('overlay:toggle-visibility', () => {
    toggleVisibility();
    return mainWindow ? mainWindow.isVisible() : false;
  });

  ipcMain.handle('saves:get-state', () => (saveWatcher ? saveWatcher.getState() : null));

  ipcMain.handle('saves:rescan', () => {
    if (!saveWatcher) return null;
    saveWatcher.rescan();
    return saveWatcher.getState();
  });
}

app.whenReady().then(() => {
  saveWatcher = new SaveWatcher();
  saveWatcher.start();

  // Also expose read-only HTTP bridge for optional second-monitor web access
  if (process.env.SPIRE_COACH_DISABLE_BRIDGE !== '1') {
    try {
      bridgeHandle = startBridgeServer({ watcher: saveWatcher });
    } catch {
      // Port may already be in use by a standalone bridge instance; IPC still works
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

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createOverlayWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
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
