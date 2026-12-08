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
// 127.0.0.1, not "localhost": on some computers localhost resolves to IPv6 (::1) first and the check fails.
const origin = `http://127.0.0.1:${port}`;
const logFile = path.join(dataDir, 'awas-server.log');
const icon = path.join(appDir, 'awas.ico');
// First start on a slow office computer can be long (antivirus scans every newly installed file).
const START_TIMEOUT_S = 120;

/** 'awas' = the AWAS server answers; 'other' = something else holds the port; 'none' = nothing listens. */
function probe() {
  return new Promise((resolve) => {
    const req = http.get(`${origin}/api/health`, { timeout: 2000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve(res.statusCode === 200 && body.includes('"ok"') ? 'awas' : 'other'));
    });
    // A port that accepts the connection but never answers is held by something else (or a stuck server).
    req.on('timeout', () => { req.destroy(); resolve('other'); });
    req.on('error', () => resolve('none'));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writeLog(line) {
  try { fs.appendFileSync(logFile, `[AWAS ${new Date().toISOString()}] ${line}\r\n`); } catch { /* data folder not writable */ }
}

/** Last lines of the server log, for the error message. */
function logTail(lines = 16) {
  try {
    const text = fs.readFileSync(logFile, 'utf8').trim();
    return text ? text.split(/\r?\n/).slice(-lines).join('\n') : '(the log is empty)';
  } catch (e) {
    return `(could not read the log: ${e.code || e.message})`;
  }
}

/**
 * Starts the server (detached, so it outlives this window) and waits for it to answer.
 * Returns null when it is up, otherwise the reason it is not.
 */
async function startServer() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(logFile, '');
  } catch (e) {
    return `AWAS cannot write to its data folder:\n${dataDir}\n\n${e.code || ''} ${e.message}`;
  }
  if (app.isPackaged && !fs.existsSync(nodeExe)) {
    return `A program file is missing:\n${nodeExe}\n\nIt may have been removed by antivirus software. Reinstall AWAS.`;
  }
  writeLog(`Starting ${nodeExe} in ${appDir}`);
  let log;
  try {
    log = fs.openSync(logFile, 'a');
  } catch (e) {
    return `AWAS cannot write its log file:\n${logFile}\n\n${e.code || ''} ${e.message}`;
  }
  let ended = null;
  const child = spawn(nodeExe, ['--disable-warning=ExperimentalWarning', path.join('server', 'index.ts')], {
    cwd: appDir,
    env: { ...process.env, DATA_DIR: dataDir, PORT: port },
    stdio: ['ignore', log, log],
    detached: true,
    windowsHide: true,
  });
  child.on('error', (e) => {
    ended = `The AWAS server program could not be run (${e.code || e.message}).\nAntivirus software may be blocking:\n${nodeExe}`;
    writeLog(`Could not run the server: ${e.stack || e}`);
  });
  child.on('exit', (code, signal) => {
    ended = ended || 'The AWAS server stopped while starting.';
    writeLog(`The server stopped (exit code ${code}${signal ? `, ${signal}` : ''}).`);
  });
  child.unref();
  fs.closeSync(log);
  const deadline = Date.now() + START_TIMEOUT_S * 1000;
  while (Date.now() < deadline) {
    await sleep(500);
    if (ended) {
      // Another copy (for example the start-up helper) may have started the server at the same moment.
      if ((await probe()) === 'awas') return null;
      return ended;
    }
    if ((await probe()) === 'awas') return null;
  }
  writeLog(`No answer after ${START_TIMEOUT_S} s.`);
  return `The AWAS server did not answer within ${START_TIMEOUT_S} seconds.`;
}

/** A small "Starting AWAS…" window, so a slow first start does not look like nothing happened. */
function showSplash() {
  const splash = new BrowserWindow({
    width: 360, height: 140, frame: false, resizable: false, alwaysOnTop: true, center: true,
    show: true, skipTaskbar: false, title: 'AWAS', icon,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  const html = `<html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;
    font-family:Segoe UI,sans-serif;background:#1e3a5f;color:#fff;flex-direction:column;gap:8px">
    <div style="font-size:22px;font-weight:600">AWAS</div><div style="font-size:13px;opacity:.85">Starting, please wait…</div></body></html>`;
  splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  return splash;
}

const isOurs = (url) => url.startsWith(origin + '/') || url === origin || url.startsWith('about:blank') || url.startsWith('blob:');

let win = null;
let starting = true; // the splash may close before the main window opens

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
    let problem = null;
    let state = await probe();
    if (state === 'other') {
      // Give a server that is still starting (Windows start-up helper) a moment before blaming another program.
      for (let i = 0; i < 20 && state === 'other'; i++) { await sleep(1000); state = await probe(); }
      if (state === 'other') {
        problem = `Another program is using port ${port}, which AWAS needs.\n\n` +
          `Close that program (or restart the computer) and open AWAS again.`;
      }
    }
    if (state === 'none') {
      const splash = showSplash();
      problem = await startServer();
      if (!splash.isDestroyed()) splash.destroy();
    }
    if (problem) {
      dialog.showMessageBoxSync({
        type: 'error',
        title: 'AWAS',
        message: 'AWAS could not start.',
        detail: `${problem}\n\n--- Last lines of ${logFile} ---\n${logTail()}\n\n` +
          `Please send a photo of this message (or the log file above) to your AWAS support contact.`,
        buttons: ['OK'],
        noLink: true,
      });
      app.quit();
      return;
    }
    createWindow();
    starting = false;
  });

  app.on('window-all-closed', () => { if (!starting) app.quit(); });
}
