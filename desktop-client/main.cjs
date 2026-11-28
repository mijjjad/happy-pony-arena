const { app, BrowserWindow, ipcMain, Menu, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');
const {
  FALLBACK_SERVER,
  absoluteUrl,
  normalizeServerUrl,
  pickUpdate
} = require('./lib/util.cjs');

const APP_NAME = 'Happy Pony Arena';

function readDefaultServerUrl() {
  if (process.env.HAPPY_PONY_SITE_URL) return process.env.HAPPY_PONY_SITE_URL;
  try {
    const packagedDefault = fs.readFileSync(path.join(__dirname, 'default-server.txt'), 'utf8').trim();
    if (packagedDefault) return packagedDefault;
  } catch {}
  return FALLBACK_SERVER;
}

const DEFAULT_SERVER_URL = readDefaultServerUrl();

app.setName(APP_NAME);
app.setAppUserModelId('com.happypony.arena.client');

let mainWindow = null;
let settingsWindow = null;
let showingError = false;

function settingsPath() {
  return path.join(app.getPath('userData'), 'client-settings.json');
}

function settingsFileExists() {
  try {
    fs.accessSync(settingsPath(), fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function readSettings() {
  const fallback = { serverUrl: normalizeServerUrl(DEFAULT_SERVER_URL), dismissedUpdate: null };
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    return {
      ...fallback,
      serverUrl: normalizeServerUrl(raw.serverUrl || DEFAULT_SERVER_URL),
      // 用户点过「跳过这一版」就记住，别每次开都弹。
      dismissedUpdate: typeof raw.dismissedUpdate === 'string' ? raw.dismissedUpdate : null
    };
  } catch {
    return fallback;
  }
}

/** 局部更新：一次只改一个字段，其余（比如跳过记录）不能丢。 */
function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function showConnectionError(serverUrl, detail) {
  if (!mainWindow || mainWindow.isDestroyed() || showingError) return;
  showingError = true;
  mainWindow
    .loadFile(path.join(__dirname, 'error.html'), {
      query: {
        server: serverUrl || 'unknown',
        error: detail || 'The server did not respond.'
      }
    })
    .catch(() => {});
}

function loadServer(serverUrl) {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve(false);
  showingError = false;
  return mainWindow
    .loadURL(serverUrl)
    .then(() => true)
    .catch((error) => {
      showConnectionError(serverUrl, error.message);
      return false;
    });
}

/* ------------------------------------------------------------------ *
 * 版本提示
 *
 * 这个安装包不会自我更新：装上了就是那一版。所以唯一能做的是连上站之后
 * 问一次 /api/client/release，比自己新就当场告诉用户去哪里下，别让人
 * 拿着半年前的壳子一直用到某个页面突然不兼容。
 *
 * 后台检查要安静：站连不上、接口没发布、用户已经点过「跳过这一版」，都不弹窗。
 * ------------------------------------------------------------------ */

function fetchJson(url, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let request = null;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try {
        request?.destroy();
      } catch {}
      fn(value);
    };

    try {
      const parsed = new URL(url);
      const lib = parsed.protocol === 'http:' ? http : https;
      request = lib.get(
        parsed,
        { headers: { accept: 'application/json' }, timeout: timeoutMs },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            finish(reject, new Error(`HTTP ${res.statusCode}`));
            return;
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
            if (body.length > 200000) finish(reject, new Error('Response too large'));
          });
          res.on('end', () => {
            try {
              finish(resolve, JSON.parse(body));
            } catch {
              finish(reject, new Error('The server did not return JSON.'));
            }
          });
        }
      );
      request.on('timeout', () => finish(reject, new Error('Timed out.')));
      request.on('error', (error) => finish(reject, error));
    } catch (error) {
      finish(reject, error);
    }
  });
}

async function checkForUpdates({ manual = false } = {}) {
  const { serverUrl, dismissedUpdate } = readSettings();

  let release;
  try {
    release = await fetchJson(`${serverUrl}/api/client/release`);
  } catch (error) {
    if (manual) {
      dialog.showMessageBox(mainWindow || undefined, {
        type: 'warning',
        title: 'Check for updates',
        message: 'Could not reach the arena.',
        detail: `${serverUrl}\n\n${error.message}`
      });
    }
    return { ok: false, error: error.message };
  }

  // 手动检查时不看「跳过」记录：用户主动问了，就该得到答案。
  const update = pickUpdate(release, app.getVersion(), manual ? null : dismissedUpdate);
  if (!update) {
    if (manual) {
      dialog.showMessageBox(mainWindow || undefined, {
        type: 'info',
        title: 'Check for updates',
        message: 'You are on the newest version.',
        detail: `Client ${app.getVersion()}`
      });
    }
    return { ok: true, update: null };
  }

  const downloadUrl = absoluteUrl(serverUrl, update.url);
  const size = update.bytes ? ` about ${Math.round(update.bytes / 1048576)} MB` : '';
  const { response } = await dialog.showMessageBox(mainWindow || undefined, {
    type: 'info',
    title: 'Update available',
    message: `Happy Pony Arena ${update.version} is available`,
    detail: `You have ${app.getVersion()}. The new installer is${size || ' ready'} to download.`,
    buttons: ['Download', 'Later', 'Skip this version'],
    defaultId: 0,
    cancelId: 1
  });

  if (response === 0) await shell.openExternal(downloadUrl);
  if (response === 2) writeSettings({ dismissedUpdate: update.version });
  return { ok: true, update };
}

function createMainWindow() {
  const settings = readSettings();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    title: APP_NAME,
    backgroundColor: '#11121b',
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    try {
      if (new URL(url).origin !== new URL(readSettings().serverUrl).origin) {
        event.preventDefault();
        shell.openExternal(url);
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on('did-fail-load', (event, code, description, validatedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3 || showingError) return;
    showConnectionError(validatedUrl || settings.serverUrl, description);
  });

  loadServer(settings.serverUrl).then(async (ok) => {
    if (ok) return;
    // 已经有设置文件的人只是临时连不上，不打扰。
    if (settingsFileExists()) return;
    // 第一次安装 + 默认地址不通。免费托管最常见的失败原因是服务器正从
    // 休眠里启动，要 20~40 秒。先别急着让用户填地址，给三次重试。
    for (const waitMs of [15000, 20000, 20000]) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (await loadServer(settings.serverUrl)) return;
    }
    openSettingsWindow();
  });
}

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 580,
    height: 430,
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: 'Connection settings',
    backgroundColor: '#11121b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function buildMenu() {
  const template = [
    {
      label: 'Client',
      submenu: [
        { label: 'Connection settings', accelerator: 'CmdOrCtrl+,', click: () => openSettingsWindow() },
        { type: 'separator' },
        { role: 'quit' }
      ]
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
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Open in browser', click: () => shell.openExternal(readSettings().serverUrl) },
        { label: 'Check for updates…', click: () => void checkForUpdates({ manual: true }) },
        {
          label: 'About',
          click: () =>
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: APP_NAME,
              message: APP_NAME,
              detail:
                `Version ${app.getVersion()}\n\n` +
                'Independent, fan-run project. Not affiliated with the game publisher or rights holders.\n\n' +
                'This client reads your own match results from the Windows registry (read-only) ' +
                'so the arena can score your official Tournament games. It does not read game memory, ' +
                'inject code, modify game files, or run its own matchmaking.'
            })
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('settings:get', () => ({
  ...readSettings(),
  version: app.getVersion()
}));

ipcMain.handle('settings:save', async (event, rawUrl) => {
  const serverUrl = normalizeServerUrl(rawUrl);
  writeSettings({ serverUrl });
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
  await loadServer(serverUrl);
  return { ok: true, serverUrl };
});

ipcMain.handle('settings:close', () => {
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
});

ipcMain.handle('settings:open', () => {
  openSettingsWindow();
  return { ok: true };
});

ipcMain.handle('app:retry', async () => {
  const { serverUrl } = readSettings();
  const ok = await loadServer(serverUrl);
  return { ok, serverUrl };
});

ipcMain.handle('app:open-external', async (event, url) => {
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      await shell.openExternal(parsed.toString());
      return { ok: true };
    }
    return { ok: false, error: 'Only http:// and https:// links are supported.' };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('app:version', () => app.getVersion());

ipcMain.handle('app:check-updates', () => checkForUpdates({ manual: true }));

/* ------------------------------------------------------------------ *
 * 本地战绩读取模块
 *
 * 玩家不需要额外下载任何东西：读注册表的代码就在本软件里。
 * 点「开始计算」→ 这里跑一次只读脚本 → 把本人战绩交给页面 → 页面上报服务端。
 *
 * 安全边界：
 *   - 只读注册表，不读游戏进程内存、不注入、不改游戏文件。
 *   - 脚本只输出本人那一行，同场其他玩家的 UID / 昵称在本地就被丢弃。
 *   - IPC 做来源校验：只有当前配置的服务器站点能调用，
 *     防止用户把客户端指到恶意站点后被窃取本机战绩。
 * ------------------------------------------------------------------ */

function callerIsTrusted(event) {
  try {
    const frameUrl = event.senderFrame?.url || '';
    if (!frameUrl) return false;
    if (frameUrl.startsWith('file://')) return true;
    return new URL(frameUrl).origin === new URL(readSettings().serverUrl).origin;
  } catch {
    return false;
  }
}

// PowerShell 无法读取 asar 归档内的文件，脚本必须落在真实文件系统上。
// Packaging puts it in extraResources (resources\read-registry.ps1). The asar
// fallback and the plain source path keep dev mode and older builds working.
function readerScriptPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'read-registry.ps1') : null,
    path.join(__dirname, 'read-registry.ps1').replace(
      `${path.sep}app.asar${path.sep}`,
      `${path.sep}app.asar.unpacked${path.sep}`
    ),
    path.join(__dirname, 'read-registry.ps1'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function readLocalResults(limit = 0) {
  return new Promise((resolve) => {
    const script = readerScriptPath();
    if (!fs.existsSync(script)) {
      resolve({ ok: false, error: 'The local reader is missing. Please reinstall the client.' });
      return;
    }
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script];
    if (limit > 0) args.push('-Limit', String(limit));

    execFile(
      'powershell.exe',
      args,
      { windowsHide: true, timeout: 25000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          resolve({ ok: false, error: `Could not read local results: ${error.message}` });
          return;
        }
        try {
          resolve(JSON.parse(String(stdout).trim()));
        } catch {
          resolve({ ok: false, error: 'The local reader returned unreadable output.' });
        }
      }
    );
  });
}

ipcMain.handle('tourney:read', async (event, limit) => {
  if (!callerIsTrusted(event)) return { ok: false, error: 'Untrusted origin. Read refused.' };
  if (process.platform !== 'win32') return { ok: false, error: 'Local reading currently supports Windows only.' };
  return readLocalResults(Number(limit) || 0);
});

ipcMain.handle('tourney:available', (event) => {
  if (!callerIsTrusted(event)) return { available: false };
  return {
    available: process.platform === 'win32' && fs.existsSync(readerScriptPath()),
    platform: process.platform
  };
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    buildMenu();
    createMainWindow();

    // 让页面先加载完再问，别和首屏的请求抢带宽。
    setTimeout(() => void checkForUpdates().catch(() => {}), 6000);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
