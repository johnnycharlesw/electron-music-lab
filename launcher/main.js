const { app, BrowserWindow, dialog, ipcMain, Menu } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { musicDirectory } = require('./save-location');

const {
  TOOLS,
  findTool,
  getToolStatus,
  toRendererTool,
} = require('./tools');

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (require('electron-squirrel-startup')) {
  app.quit();
}

let launcherWindow = null;
let toolWindow = null;
const toolProcesses = new Map();

/**
 * Packaged builds keep tool folders beside app.asar in `resources`. During
 * `electron-forge start`, app.getAppPath() is the source tree instead.
 */
function toolRootPath() {
  return app.isPackaged && process.resourcesPath
    ? process.resourcesPath
    : app.getAppPath();
}

/** The same source image brands every window and the packaged executable. */
function appIconPath() {
  return app.isPackaged && process.resourcesPath
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(app.getAppPath(), 'launcher', 'icon.png');
}

if (typeof app.setAboutPanelOptions === 'function') {
  app.setAboutPanelOptions({
    applicationName: 'Puppucino',
    applicationVersion: app.getVersion(),
    applicationIcon: appIconPath(),
    iconPath: appIconPath(),
  });
}

/** A child process is started with `--tool <id>` to run one tool app. */
function requestedToolId() {
  const flagIndex = process.argv.indexOf('--tool');
  if (flagIndex !== -1) {
    return process.argv[flagIndex + 1] || null;
  }

  const inlineFlag = process.argv.find((arg) => arg.startsWith('--tool='));
  return inlineFlag ? inlineFlag.slice('--tool='.length) : null;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function htmlToDataUrl(html) {
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function page(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
</head>
<body>
  <main>
    <p>Puppucino</p>
    ${body}
    <button type="button" onclick="window.close()">Close</button>
  </main>
</body>
</html>`;
}

function setupPage(tool, missing) {
  const body = `
    <h1>${escapeHtml(tool.title)} needs to be built</h1>
    <p>The launcher found the tool folder, but these files are missing:</p>
    <pre>${escapeHtml(missing.join('\n'))}</pre>
    ${tool.buildHint ? `<p>From the project root, run:</p><pre>${escapeHtml(tool.buildHint)}</pre>` : '<p>There is no build step configured for this tool.</p>'}
    ${tool.note ? `<p>Note: ${escapeHtml(tool.note)}</p>` : ''}
  `;
  return page(`${tool.title} — Setup needed`, body);
}

function unknownToolPage(id) {
  return page(
    'Unknown tool',
    `<h1>Unknown tool</h1><p>The launcher asked for <code>${escapeHtml(id)}</code>, which is not in the tool registry.</p>`,
  );
}

function createLauncherWindow() {
  if (launcherWindow && !launcherWindow.isDestroyed()) {
    launcherWindow.focus();
    return;
  }

  launcherWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    title: 'Puppucino',
    icon: appIconPath(),
    webPreferences: {
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
      contextIsolation: true,
      nodeIntegration: false,
      // Webpack's dev-server HMR client needs Node built-ins that are not
      // available in a sandboxed preload during `electron-forge start`.
      sandbox: false,
    },
  });

  launcherWindow.loadURL(MAIN_WINDOW_WEBPACK_ENTRY);
  launcherWindow.on('closed', () => {
    launcherWindow = null;
  });
}

function createToolWindow(tool) {
  const title = tool ? tool.title : 'Tool';
  toolWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    title,
    icon: appIconPath(),
    webPreferences: {
      // Reuse the launcher's preload so tools can request a native Save As
      // dialog without ever getting Node access in their renderer.
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
      contextIsolation: true,
      nodeIntegration: false,
      // Forge's dev-server preload needs Node built-ins that a sandboxed
      // preload cannot load; the launcher window uses the same setting.
      sandbox: false,
    },
  });

  toolWindow.on('closed', () => {
    toolWindow = null;
  });

  if (!tool) {
    toolWindow.loadURL(htmlToDataUrl(unknownToolPage(requestedToolId() || 'unknown')));
    return;
  }

  const rootPath = toolRootPath();
  const { ready, missing } = getToolStatus(tool, rootPath, fs);
  if (!ready) {
    toolWindow.loadURL(htmlToDataUrl(setupPage(tool, missing)));
    return;
  }

  const entry = path.join(rootPath, tool.folder, tool.entry);
  toolWindow.loadFile(entry);
}

function sendToolCommand(command) {
  const target = toolWindow && !toolWindow.isDestroyed()
    ? toolWindow : BrowserWindow.getFocusedWindow();
  if (!target || target.isDestroyed()) {
    return;
  }
  target.webContents.send('songmaker:command', command);
}

/** Song Maker keeps its toolbar clear by exposing song actions in the File menu. */
function setSongMakerMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        { label: 'Import MIDI\u2026', accelerator: 'CmdOrCtrl+O',
          click: () => sendToolCommand('import') },
        { label: 'Save', accelerator: 'CmdOrCtrl+S',
          click: () => sendToolCommand('save-default') },
        { label: 'Export MIDI\u2026', accelerator: 'CmdOrCtrl+Shift+M',
          click: () => sendToolCommand('export-midi') },
        { label: 'Export WAV\u2026', accelerator: 'CmdOrCtrl+Shift+W',
          click: () => sendToolCommand('export-wav') },
        { type: 'separator' },
        { role: 'close' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { type: 'separator' }, { role: 'close' }],
    },
    { role: 'help' },
  ]));
}

function launchTool(id) {
  const tool = findTool(id);
  if (!tool) {
    return { ok: false, error: 'Unknown tool.' };
  }

  const running = toolProcesses.get(id);
  if (running && running.exitCode === null && !running.killed) {
    return { ok: true, reused: true };
  }

  // Same Electron binary, different app instance. The child re-runs this main
  // process with --tool so it owns exactly one tool window.
  const child = spawn(process.execPath, [app.getAppPath(), '--tool', id], {
    env: { ...process.env },
    windowsHide: false,
  });

  toolProcesses.set(id, child);
  child.once('exit', () => {
    if (toolProcesses.get(id) === child) {
      toolProcesses.delete(id);
    }
  });
  child.once('error', (error) => {
    if (toolProcesses.get(id) === child) {
      toolProcesses.delete(id);
    }
    console.error(`Failed to launch ${tool.title}:`, error);
  });

  return { ok: true };
}

ipcMain.handle('tools:list', () => {
  const rootPath = toolRootPath();
  return {
    appVersion: app.getVersion(),
    tools: TOOLS.map((tool) => toRendererTool(tool, rootPath, fs)),
  };
});

ipcMain.handle('tools:open', (_event, id) => launchTool(id));

/**
 * Read a file chosen through a native Open dialog and hand its bytes back to a
 * tool renderer as base64. The renderer never gets filesystem access.
 */
ipcMain.handle('files:open', async (event, options) => {
  if (!options || typeof options !== 'object') {
    return { canceled: true, error: 'Invalid open request.' };
  }

  const filters = Array.isArray(options.filters) ? options.filters
    .filter((filter) => filter && typeof filter.name === 'string'
      && Array.isArray(filter.extensions))
    .map((filter) => ({
      name: filter.name.slice(0, 100),
      extensions: filter.extensions
        .filter((extension) => typeof extension === 'string'
          && /^[a-z0-9]+$/i.test(extension))
        .slice(0, 20),
    }))
    .filter((filter) => filter.extensions.length > 0)
    : [];

  const multiple = options.multiple === true;
  const dialogOptions = {
    title: typeof options.title === 'string' ? options.title.slice(0, 200) : 'Open File',
    buttonLabel: 'Open',
    filters,
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
  };

  try {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showOpenDialog(parent, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || !result.filePaths || !result.filePaths.length) {
      return { canceled: true };
    }

    const paths = multiple ? result.filePaths : result.filePaths.slice(0, 1);
    const files = [];
    let totalSize = 0;
    for (const filePath of paths) {
      const stats = await fs.promises.stat(filePath);
      totalSize += stats.size;
      if (stats.size > 20 * 1024 * 1024 || totalSize > 80 * 1024 * 1024) {
        return { canceled: true, error: 'The selected files are too large to open.' };
      }
      const data = await fs.promises.readFile(filePath);
      files.push({
        filePath,
        name: path.basename(filePath),
        data: data.toString('base64'),
      });
    }

    if (multiple) {
      return { canceled: false, files };
    }
    return Object.assign({ canceled: false }, files[0]);
  } catch (error) {
    console.error('Failed to open file:', error);
    return { canceled: true, error: error && error.message ? error.message : String(error) };
  }
});

/**
 * Save base64-encoded bytes from a tool renderer through a native Save As
 * dialog. Renderers only hand over bytes and a filename hint; the filesystem
 * stays in the main process.
 */
ipcMain.handle('files:save', async (event, options) => {
  if (!options || typeof options !== 'object') {
    return { canceled: true, error: 'Invalid save request.' };
  }

  const data = options.data;
  if (typeof data !== 'string' || !data.length) {
    return { canceled: true, error: 'No file data was provided.' };
  }
  // Guard against malformed or unreasonably large payloads from a renderer.
  if (data.length > 200 * 1024 * 1024) {
    return { canceled: true, error: 'The file is too large to save.' };
  }
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(data)) {
    return { canceled: true, error: 'The file data is not valid base64.' };
  }

  // Renderers may suggest a filename, but the main process chooses the folder
  // so a tool cannot steer the dialog to an arbitrary absolute path.
  const fileName = typeof options.defaultPath === 'string'
    ? path.basename(options.defaultPath) : '';
  const filters = Array.isArray(options.filters) ? options.filters : [];

  let defaultPath = fileName;
  if (options.defaultDirectory === 'music') {
    const directory = musicDirectory();
    defaultPath = fileName ? path.join(directory, fileName) : directory;
  }

  const dialogOptions = {
    title: 'Save Song',
    buttonLabel: 'Save',
    filters,
  };
  if (defaultPath) {
    dialogOptions.defaultPath = defaultPath;
  }

  try {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, dialogOptions)
      : await dialog.showSaveDialog(dialogOptions);

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    await fs.promises.writeFile(result.filePath, Buffer.from(data, 'base64'));
    return { canceled: false, filePath: result.filePath };
  } catch (error) {
    console.error('Failed to save file:', error);
    return { canceled: true, error: error && error.message ? error.message : String(error) };
  }
});

const toolId = requestedToolId();

app.whenReady().then(() => {
  if (toolId) {
    createToolWindow(findTool(toolId));
    if (toolId === 'songmaker') {
      setSongMakerMenu();
    }
  } else {
    createLauncherWindow();
  }

  app.on('activate', () => {
    if (toolId) {
      if (BrowserWindow.getAllWindows().length === 0) {
        createToolWindow(findTool(toolId));
      }
    } else if (launcherWindow === null || launcherWindow.isDestroyed()) {
      createLauncherWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
