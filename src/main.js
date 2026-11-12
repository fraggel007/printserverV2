const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  nativeImage
} = require('electron');
const { autoUpdater } = require('electron-updater');
const configStore = require('./configStore');
const PdfPrintServer = require('./pdfPrintServer');
const { resolvePdfToolPath } = require('./printToolLocator');
const { resolveOutlookPath } = require('./outlookLocator');
const { openOutlookDraft } = require('./outlookMail');

let tray = null;
let mainWindow = null;
let httpServer = null;
let statusMessage = 'Ready';
let isQuitting = false;
const activityLog = [];
const MAX_ACTIVITY_ITEMS = 50;
let activityCounter = 0;
let latestUpdateInfo = { status: 'idle', message: 'Updater bereit.' };
let updateConfigured = false;

function addActivity(entry) {
  activityCounter += 1;
  const item = {
    id: `${Date.now()}-${activityCounter}`,
    timestamp: entry.timestamp || new Date().toISOString(),
    level: entry.level || 'info',
    message: entry.message || '',
    meta: entry.meta || {}
  };

  activityLog.unshift(item);
  if (activityLog.length > MAX_ACTIVITY_ITEMS) {
    activityLog.pop();
  }

  if (mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('activity:new', item);
  }
}

function sendUpdateStatus(payload) {
  latestUpdateInfo = payload;
  if (mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('update:status', payload);
  }
}

function getTrayIcon() {
  const trayPath = path.join(__dirname, '..', 'assets', 'tray-icon.png');
  if (fs.existsSync(trayPath)) {
    return nativeImage.createFromPath(trayPath);
  }

  return nativeImage.createEmpty();
}

function createTray() {
  tray = new Tray(getTrayIcon());
  tray.setToolTip('PrintServerV2');
  tray.on('click', () => {
    createOrShowWindow();
  });

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Einstellungen oeffnen',
      click: () => createOrShowWindow()
    },
    {
      label: 'HTTP Dienst neu starten',
      click: () => restartHttpServer()
    },
    { type: 'separator' },
    {
      label: 'Beenden',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
}

function setupAppMenu() {
  const template = [];

  if (process.platform === 'darwin') {
    template.push({ role: 'appMenu' });
  }

  template.push(
    { role: 'fileMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  );

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createOrShowWindow() {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 960,
    height: 740,
    resizable: false,
    show: false,
    title: 'PrintServer Einstellungen',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.webContents.once('did-finish-load', () => {
    if (latestUpdateInfo) {
      mainWindow.webContents.send('update:status', latestUpdateInfo);
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function updateStatus(newStatus) {
  statusMessage = newStatus;
  if (tray) {
    tray.setToolTip(`PrintServerV2\n${statusMessage}`);
  }

  if (mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('status:update', statusMessage);
  }
}

async function restartHttpServer() {
  if (httpServer) {
    await httpServer.stop().catch((error) => {
      console.error('Failed to stop HTTP server', error);
    });
  }

  const port = configStore.get('httpPort');
  httpServer = new PdfPrintServer({
    port,
    getProfile: (profileId) => configStore.getProfile(profileId),
    getPdfToolPath: () => resolvePdfToolPath(configStore.get('pdfToolPath')),
    getCorsOrigins: () => configStore.get('corsOrigins'),
    getOutlookPath: () => resolveOutlookPath(configStore.get('outlookPath')),
    onStatus: updateStatus,
    onActivity: addActivity
  });

  try {
    await httpServer.start();
  } catch (error) {
    console.error('HTTP server failed to start', error);
    updateStatus(`Fehler beim Start auf Port ${port}: ${error.message}`);
  }
}

function configureAutoUpdater() {
  if (!app.isPackaged) {
    updateConfigured = false;
    return false;
  }

  const feedUrl = (configStore.get('updateFeedUrl') || '').trim();
  if (!feedUrl) {
    updateConfigured = false;
    sendUpdateStatus({
      status: 'idle',
      message: 'Kein Update-Server konfiguriert.'
    });
    return false;
  }

  try {
    autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl });
    updateConfigured = true;
    sendUpdateStatus({
      status: 'ready',
      message: `Update-Server: ${feedUrl}`
    });
    return true;
  } catch (error) {
    updateConfigured = false;
    sendUpdateStatus({
      status: 'error',
      message: `Updater Fehler: ${error.message}`
    });
    return false;
  }
}

function initializeAutoUpdater() {
  if (!app.isPackaged) {
    sendUpdateStatus({
      status: 'disabled',
      message: 'Auto-Update nur in installierten Builds verfuegbar.'
    });
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ status: 'checking', message: 'Pruefe auf Updates...' });
  });
  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      status: 'available',
      message: `Update gefunden: ${info?.version || ''}`,
      info
    });
  });
  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({ status: 'idle', message: 'Keine neuere Version verfuegbar.' });
  });
  autoUpdater.on('download-progress', (progress) => {
    const percent = progress?.percent ? Math.round(progress.percent) : 0;
    sendUpdateStatus({
      status: 'downloading',
      message: `Lade Update (${percent}%)`,
      progress
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({
      status: 'downloaded',
      message: 'Update geladen. Neu starten zum Installieren.',
      info
    });
  });
  autoUpdater.on('error', (error) => {
    sendUpdateStatus({
      status: 'error',
      message: `Updater Fehler: ${error.message}`
    });
  });

  configureAutoUpdater();
}

function handleManualUpdateCheck() {
  if (!app.isPackaged) {
    sendUpdateStatus({
      status: 'disabled',
      message: 'Updater nur in installierten Builds verfuegbar.'
    });
    return { ok: false };
  }

  if (!updateConfigured && !configureAutoUpdater()) {
    return { ok: false };
  }

  return autoUpdater.checkForUpdates().catch((error) => {
    sendUpdateStatus({
      status: 'error',
      message: `Update-Check fehlgeschlagen: ${error.message}`
    });
    return { ok: false, error: error.message };
  });
}

function getAppVersion() {
  return app.getVersion();
}

function buildConfigResponse() {
  const activeProfile = configStore.getActiveProfile();
  return {
    profiles: configStore.getProfileSummaries(),
    activeProfileId: configStore.getActiveProfileId(),
    activeProfileName: activeProfile?.name || '',
    printerName: configStore.get('printerName'),
    httpPort: configStore.get('httpPort'),
    pdfToolPath: resolvePdfToolPath(configStore.get('pdfToolPath')),
    updateFeedUrl: configStore.get('updateFeedUrl'),
    corsOrigins: configStore.get('corsOrigins'),
    pdfRotation: configStore.get('pdfRotation'),
    emailClient: configStore.get('emailClient') || 'outlook',
    outlookPath: resolveOutlookPath(configStore.get('outlookPath')) || '',
    status: statusMessage,
    updateStatus: latestUpdateInfo,
    version: getAppVersion()
  };
}

function setupIpcHandlers() {
  ipcMain.handle('config:get', () => buildConfigResponse());

  ipcMain.handle('activity:get', () => activityLog);

  ipcMain.handle('printers:list', (event) => {
    const webContents = event.sender;
    if (webContents?.getPrintersAsync) {
      return webContents.getPrintersAsync();
    }
    return [];
  });

  ipcMain.handle('config:save', async (_event, payload = {}) => {
    const previousPort = configStore.get('httpPort');
    let portChanged = false;

    if (typeof payload?.httpPort !== 'undefined') {
      const value =
        typeof payload.httpPort === 'number'
          ? payload.httpPort
          : Number.parseInt(payload.httpPort, 10);
      if (!Number.isNaN(value)) {
        const normalized = Math.min(65535, Math.max(1024, value));
        if (normalized !== previousPort) {
          configStore.set('httpPort', normalized);
          portChanged = true;
        }
      }
    }

    if (typeof payload?.pdfToolPath === 'string') {
      configStore.set('pdfToolPath', payload.pdfToolPath);
    }

    if (typeof payload?.updateFeedUrl === 'string') {
      configStore.set('updateFeedUrl', payload.updateFeedUrl.trim());
    }

    if (typeof payload?.emailClient === 'string') {
      configStore.set('emailClient', 'outlook');
    }

    if (typeof payload?.outlookPath === 'string') {
      configStore.set('outlookPath', payload.outlookPath);
    }

    if (payload?.corsOrigins) {
      configStore.set('corsOrigins', payload.corsOrigins);
    }

    if (portChanged) {
      await restartHttpServer();
    }
    configureAutoUpdater();
    return buildConfigResponse();
  });

  ipcMain.handle('profile:save', async (_event, payload = {}) => {
    const targetProfileId = payload.profileId || configStore.getActiveProfileId();
    if (!targetProfileId) {
      throw new Error('Kein Profil ausgewaehlt.');
    }

    const updates = {};
    if (typeof payload?.printerName === 'string') {
      updates.printerName = payload.printerName;
    }

    if (typeof payload?.pdfRotation === 'boolean') {
      updates.pdfRotation = payload.pdfRotation;
    }

    if (Object.keys(updates).length > 0) {
      configStore.updateProfileSettings(targetProfileId, updates);
    }

    return buildConfigResponse();
  });

  ipcMain.handle('profile:delete', async (_event, profileId) => {
    if (!profileId) {
      throw new Error('Profil-ID erforderlich.');
    }
    configStore.deleteProfile(profileId);
    return buildConfigResponse();
  });

  ipcMain.handle('profiles:setActive', async (_event, profileId) => {
    if (!profileId) {
      return buildConfigResponse();
    }
    if (profileId !== configStore.getActiveProfileId()) {
      configStore.setActiveProfileId(profileId);
    }
    return buildConfigResponse();
  });

  ipcMain.handle('profiles:create', async (_event, payload = {}) => {
    configStore.createProfile({
      name: payload.name,
      baseProfileId: payload.baseProfileId,
      settings: payload.settings
    });
    return buildConfigResponse();
  });

  ipcMain.handle('outlook:select', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Outlook auswaehlen',
      filters: [{ name: 'Outlook', extensions: ['exe'] }],
      properties: ['openFile']
    });

    if (result.canceled || !result.filePaths.length) {
      return { path: null };
    }

    const selected = result.filePaths[0];
    if (path.basename(selected).toLowerCase() !== 'outlook.exe') {
      return { path: null, error: 'Bitte OUTLOOK.EXE auswaehlen.' };
    }

    configStore.set('outlookPath', selected);
    configStore.set('emailClient', 'outlook');
    return { path: selected };
  });

  ipcMain.handle('mail:test', async () => {
    const outlookPath = resolveOutlookPath(configStore.get('outlookPath'));
    try {
      await openOutlookDraft({
        outlookPath,
        to: 'test@example.com',
        cc: 'cc@example.com',
        bcc: 'bcc@example.com',
        subject: 'PrintServerV2 Test',
        body: 'Dies ist ein Testaufruf aus PrintServerV2.\r\nAn, CC, BCC und der Anhang sind Testdaten.',
        html: '<p>Dies ist ein <b>Testaufruf</b> aus PrintServerV2.</p><p>An, CC, BCC und der Anhang sind Testdaten.</p>',
        attachments: [
          {
            filename: 'printserver-test.txt',
            buffer: Buffer.from('Testanhang aus PrintServerV2.\r\n', 'utf8')
          }
        ]
      });
      addActivity({
        level: 'success',
        message: 'E-Mail-Test: Outlook-Entwurf geoeffnet'
      });
      return { ok: true };
    } catch (error) {
      addActivity({
        level: 'error',
        message: `E-Mail-Test fehlgeschlagen: ${error.message}`
      });
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('pdftool:select', async () => {
    const result = await dialog.showOpenDialog({
      title: 'PDFtoPrinter auswaehlen',
      filters: [{ name: 'PDFtoPrinter', extensions: ['exe'] }],
      properties: ['openFile']
    });

    if (result.canceled || !result.filePaths.length) {
      return null;
    }

    const selected = result.filePaths[0];
    configStore.set('pdfToolPath', selected);
    return selected;
  });

  ipcMain.handle('update:check', () => handleManualUpdateCheck());

  ipcMain.handle('update:install', () => {
    if (app.isPackaged) {
      autoUpdater.quitAndInstall();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    createOrShowWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.printserverv2.desktop');
    setupIpcHandlers();
    createTray();
    setupAppMenu();
    await restartHttpServer();
    initializeAutoUpdater();
  });

  app.on('window-all-closed', (event) => {
    event.preventDefault();
  });
}
