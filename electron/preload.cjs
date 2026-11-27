const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bellbeam', {
  open: () => ipcRenderer.invoke('file:open'),
  save: (bytes, name, path, filters) => ipcRenderer.invoke('file:save', { bytes, name, path, filters }),
  claude: params => ipcRenderer.invoke('claude:create', params),
  setKey: key => ipcRenderer.invoke('claude:setKey', key),
  hasKey: () => ipcRenderer.invoke('claude:hasKey'),
  onMenu: fn => ipcRenderer.on('menu', (_e, cmd) => fn(cmd)),
  onOpenFile: fn => ipcRenderer.on('open-file', (_e, f) => fn(f)),
});
