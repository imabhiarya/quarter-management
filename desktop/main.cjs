// AWAS desktop window (Electron).
// Starts the AWAS server in the background if it is not already running, then shows the app in its own window.
// The server is the bundled node\node.exe running server\index.ts; it keeps running after the window closes,
// so other computers in the office can still use AWAS ("Stop AWAS Server" in the Start menu stops it).
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

// Installed: AWAS.exe sits in the install folder next to server\, dist\ and node\.
// Development (npm run desktop): the project folder and the Node.js on PATH.
const appDir = app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..');
const nodeExe = app.isPackaged ? path.join(appDir, 'node', 'node.exe') : 'node';
const dataDir = process.env.AWAS_DATA_DIR || (app.isPackaged
  ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'AWAS', 'data')
  : path.join(appDir, 'data'));
const port = process.env.AWAS_PORT || '3001';
const origin = `http://localhost:${port}`;
const logFile = path.join(dataDir, 'awas-server.log');
const icon = path.join(appDir, 'awas.ico');

function isUp() {
  return new Promise((resolve) => {
    const req = http.get(`${origin}/api/health`, { timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Starts the server (detached, so it outlives this window) and waits up to 30 s for it to answer. */
async function startServer() {
  fs.mkdirSync(dataDir, { recursive: true });
  const log = fs.openSync(logFile, 'w');
  let exited = false;
  const child = spawn(nodeExe, ['--disable-warning=ExperimentalWarning', path.join('server', 'index.ts')], {
    cwd: appDir,
    env: { ...process.env, DATA_DIR: dataDir, PORT: port },
    stdio: ['ignore', log, log],
    detached: true,
    windowsHide: true,
  });
  child.on('error', () => { exited = true; });
  child.on('exit', () => { exited = true; });
  child.unref();
  fs.closeSync(log);
  for (let i = 0; i < 60 && !exited; i++) {
    await sleep(500);
    if (await isUp()) return true;
  }
  return false;
}

const isOurs = (url) => url.startsWith(origin + '/') || url === origin || url.startsWith('about:blank') || url.startsWith('blob:');

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: 'AWAS',
    icon,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadURL(origin + '/');
  win.on('closed', () => { win = null; });
}

// Pop-ups the app opens itself (print previews, documents) stay in AWAS windows;
// links to other sites (Gmail, WhatsApp) open in the normal browser.
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { icon, autoHideMenuBar: true, title: 'AWAS' } };
    }
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (e, url) => {
    if (!isOurs(url)) {
      e.preventDefault();
      if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    }
  });
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    if (!(await isUp()) && !(await startServer())) {
      dialog.showErrorBox(
        'AWAS',
        `AWAS could not start.\n\nDetails are in:\n${logFile}\n\nIf another program uses port ${port}, close it and try again.`,
      );
      app.quit();
      return;
    }
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
