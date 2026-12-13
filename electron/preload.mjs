import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('spireCoach', {
  isElectron: true,
  getOverlayState: () => ipcRenderer.invoke('overlay:get-state'),
  setOpacity: (value) => ipcRenderer.invoke('overlay:set-opacity', value),
  setClickThrough: (locked) => ipcRenderer.invoke('overlay:set-click-through', locked),
  setCompact: (compact) => ipcRenderer.invoke('overlay:set-compact', compact),
  toggleVisibility: () => ipcRenderer.invoke('overlay:toggle-visibility'),
  getSaveState: () => ipcRenderer.invoke('saves:get-state'),
  rescanSaves: () => ipcRenderer.invoke('saves:rescan'),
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
});
