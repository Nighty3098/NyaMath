const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nyaElectron', {
  platform: process.platform,
  localMcpUrl: () => ipcRenderer.invoke('mcp:local-url'),
  setNativeMenu: (template) => ipcRenderer.send('native-menu:set-template', template),
  onNativeMenuAction: (callback) => {
    const listener = (_event, id) => callback(id);
    ipcRenderer.on('native-menu:action', listener);
    return () => ipcRenderer.removeListener('native-menu:action', listener);
  },
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    launch: (filePath) => ipcRenderer.invoke('updater:launch', filePath),
    onDownloadProgress: (callback) => {
      const listener = (_event, percent) => callback(percent);
      ipcRenderer.on('updater:download-progress', listener);
      return () => ipcRenderer.removeListener('updater:download-progress', listener);
    },
  },
  windowControls: {
    getMaximized: () => ipcRenderer.invoke('window-controls:get-state'),
    minimize: () => ipcRenderer.send('window-controls:minimize'),
    toggleMaximize: () => ipcRenderer.send('window-controls:toggle-maximize'),
    close: () => ipcRenderer.send('window-controls:close'),
    onMaximizedChange: (callback) => {
      const listener = (_event, maximized) => callback(maximized);
      ipcRenderer.on('window-controls:state', listener);
      return () => ipcRenderer.removeListener('window-controls:state', listener);
    },
  },
});
