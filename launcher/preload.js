const { contextBridge, ipcRenderer } = require('electron');

// Only expose the narrow set of APIs the launcher UI needs. Tools run in their
// own processes and never receive a preload script from us.
contextBridge.exposeInMainWorld('musicLab', Object.freeze({
  listTools: () => ipcRenderer.invoke('tools:list'),
  openTool: (id) => ipcRenderer.invoke('tools:open', id),
}));

// Tools use the same preload so they can ask the main process for native file
// dialogs without getting Node access in the renderer. Menu commands are
// forwarded here too; only known Song Maker commands reach the page.
const SONG_MAKER_COMMANDS = ['import', 'save-default', 'export-midi', 'export-wav'];
contextBridge.exposeInMainWorld('musicLabTools', Object.freeze({
  openFile: (options) => ipcRenderer.invoke('files:open', options),
  saveFile: (options) => ipcRenderer.invoke('files:save', options),
  onCommand: (handler) => {
    if (typeof handler !== 'function') {
      return;
    }
    ipcRenderer.on('songmaker:command', (_event, command) => {
      if (SONG_MAKER_COMMANDS.indexOf(command) !== -1) {
        handler(command);
      }
    });
  },
}));
