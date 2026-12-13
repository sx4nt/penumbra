const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shell', {
  quit: () => ipcRenderer.send('quit'),
  setFullscreen: (on) => ipcRenderer.send('set-fullscreen', on),
  isFullscreen: () => ipcRenderer.invoke('is-fullscreen'),
  onFullscreen: (fn) => ipcRenderer.on('fullscreen', (_e, on) => fn(on)),
  systemLanguage: () => ipcRenderer.invoke('system-language'),
  updates: {
    state: () => ipcRenderer.invoke('update-state'),
    check: () => ipcRenderer.send('update-check'),
    download: () => ipcRenderer.send('update-download'),
    install: () => ipcRenderer.send('update-install'),
    on: (fn) => ipcRenderer.on('update', (_e, state) => fn(state)),
  },
  lan: {
    host: (advert) => ipcRenderer.invoke('lan-host', advert),
    join: (address) => ipcRenderer.invoke('lan-join', address),
    find: (on) => ipcRenderer.send('lan-find', on),
    advertise: (advert) => ipcRenderer.send('lan-advertise', advert),
    send: (id, message) => ipcRenderer.send('lan-send', id, message),
    drop: (id) => ipcRenderer.send('lan-drop', id),
    stop: () => ipcRenderer.send('lan-stop'),
    awake: (on) => ipcRenderer.send('lan-awake', on),
    on: (fn) => ipcRenderer.on('lan', (_e, type, data) => fn(type, data)),
  },
});
