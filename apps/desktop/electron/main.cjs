const path = require('node:path');
const os = require('node:os');
const { app, BrowserWindow, ipcMain } = require('electron');
const { LocalWorkshopStore } = require('./ipc/localStore.cjs');

let store;

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'Styles by Gathoni — Atelier Admin',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // Restrict navigation to known origins only
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('http://localhost:5174') && !url.startsWith('file://')) {
      event.preventDefault();
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(async () => {
  const dbPath = path.join(app.getPath('userData'), 'workshop-local.sqlite');
  store = new LocalWorkshopStore(dbPath);
  await store.init();

  ipcMain.handle('desktop:get-device-id', () => `${os.hostname()}-${os.platform()}`);
  ipcMain.handle('desktop:create-customer-offline', (_event, payload) => {
    if (!payload || typeof payload.name !== 'string' || typeof payload.phone !== 'string') {
      throw new Error('Invalid customer payload');
    }
    return store.createCustomerOffline(payload);
  });
  ipcMain.handle('desktop:list-local-customers', () => store.listLocalCustomers());
  ipcMain.handle('desktop:list-pending-outbox', () => store.listPendingOutbox());
  ipcMain.handle('desktop:mark-operations-synced', (_event, operationIds) => {
    if (!Array.isArray(operationIds)) throw new Error('operationIds must be an array');
    store.markOperationsSynced(operationIds);
    return { ok: true };
  });

  createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

