import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('spireCoach', {
  isElectron: true,
  getOverlayState: () => ipcRenderer.invoke('overlay:get-state'),
  setOpacity: (value) => ipcRenderer.invoke('overlay:set-opacity', value),
  setClickThrough: (locked) => ipcRenderer.invoke('overlay:set-click-through', locked),
  setCompact: (compact) => ipcRenderer.invoke('overlay:set-compact', compact),
  setMode: (mode) => ipcRenderer.invoke('overlay:set-mode', mode),
  setDock: (side) => ipcRenderer.invoke('overlay:set-dock', side),
  toggleVisibility: () => ipcRenderer.invoke('overlay:toggle-visibility'),
  closeWindow: () => ipcRenderer.invoke('overlay:close'),
  getSaveState: () => ipcRenderer.invoke('saves:get-state'),
  rescanSaves: () => ipcRenderer.invoke('saves:rescan'),
  getOllamaStatus: (payload) => ipcRenderer.invoke('ollama:status', payload),
  detectLocalRuntimes: (customUrls) => ipcRenderer.invoke('ai:detect-runtimes', customUrls),
  startOllama: (baseUrl) => ipcRenderer.invoke('ollama:start', baseUrl),
  scanScreenWithOcr: () => ipcRenderer.invoke('ocr:scan-screen'),
  scanImageWithOcr: (imageBase64) => ipcRenderer.invoke('ocr:scan-image', imageBase64),
  scanScreenWithOllama: (payload) => ipcRenderer.invoke('ollama:scan-screen', payload),
  askOllamaCoach: (payload) => ipcRenderer.invoke('ollama:ask', payload),
  createCustomSts2Model: (payload) => ipcRenderer.invoke('ollama:create-sts2-model', payload),
  askSts2Decision: (payload) => ipcRenderer.invoke('ollama:decision', payload),
  onOverlayState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('overlay:state', listener);
    return () => ipcRenderer.removeListener('overlay:state', listener);
  },
  onSaveUpdate: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('saves:update', listener);
    return () => ipcRenderer.removeListener('saves:update', listener);
  },
  onOllamaHotkeyScan: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('ollama:hotkey-scan', listener);
    return () => ipcRenderer.removeListener('ollama:hotkey-scan', listener);
  },
});
