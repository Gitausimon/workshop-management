const path = require('node:path');
const os = require('node:os');
const { app, BrowserWindow, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const { LocalWorkshopStore } = require('./ipc/localStore.cjs');

let store;
let mainWindow;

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

  mainWindow = win;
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
  ipcMain.handle('desktop:update-customer-offline', (_event, payload) => {
    if (!payload || typeof payload.id !== 'string') throw new Error('Invalid customer update payload');
    return store.updateCustomerOffline(payload);
  });
  ipcMain.handle('desktop:create-order-offline', (_event, payload) => {
    if (!payload || typeof payload.customerId !== 'string' || !Array.isArray(payload.garments)) {
      throw new Error('Invalid order payload');
    }
    return store.createOrderOffline(payload);
  });
  ipcMain.handle('desktop:update-order-offline', (_event, payload) => {
    if (!payload || typeof payload.id !== 'string') throw new Error('Invalid order update payload');
    return store.updateOrderOffline(payload);
  });
  ipcMain.handle('desktop:create-task-offline', (_event, payload) => {
    if (!payload || typeof payload.garmentId !== 'string' || typeof payload.title !== 'string') {
      throw new Error('Invalid task payload');
    }
    return store.createTaskOffline(payload);
  });
  ipcMain.handle('desktop:update-task-offline', (_event, payload) => {
    if (!payload || typeof payload.id !== 'string') throw new Error('Invalid task update payload');
    return store.updateTaskOffline(payload);
  });
  ipcMain.handle('desktop:record-payment-offline', (_event, payload) => {
    if (!payload || typeof payload.orderId !== 'string' || typeof payload.amount !== 'number') {
      throw new Error('Invalid payment payload');
    }
    return store.recordPaymentOffline(payload);
  });
  ipcMain.handle('desktop:list-local-customers', () => store.listLocalCustomers());
  ipcMain.handle('desktop:list-local-orders', () => store.listLocalOrders());
  ipcMain.handle('desktop:list-local-tasks', () => store.listLocalTasks());
  ipcMain.handle('desktop:list-local-payments', (_event, orderId) => store.listLocalPayments(orderId));
  ipcMain.handle('desktop:list-pending-outbox', () => store.listPendingOutbox());
  ipcMain.handle('desktop:list-conflict-outbox', () => store.listConflictOutbox());
  ipcMain.handle('desktop:mark-operations-synced', (_event, operationIds) => {
    if (!Array.isArray(operationIds)) throw new Error('operationIds must be an array');
    store.markOperationsSynced(operationIds);
    return { ok: true };
  });
  ipcMain.handle('desktop:mark-operations-failed', (_event, items) => {
    if (!Array.isArray(items)) throw new Error('items must be an array');
    store.markOperationsFailed(items);
    return { ok: true };
  });
  ipcMain.handle('desktop:dismiss-outbox-operation', (_event, operationId) => {
    if (typeof operationId !== 'string') throw new Error('operationId must be a string');
    store.dismissOutboxOperation(operationId);
    return { ok: true };
  });
  ipcMain.handle('desktop:get-last-synced-at', () => store.getLastSyncedAt());
  ipcMain.handle('desktop:apply-remote-changes', (_event, payload) => {
    if (!payload || !payload.changes) throw new Error('Invalid sync changes payload');
    store.applyRemoteChanges(payload);
    return { ok: true };
  });
  ipcMain.handle('desktop:retry-outbox-operation', (_event, operationId) => {
    if (typeof operationId !== 'string') throw new Error('operationId must be a string');
    store.retryOutboxOperation(operationId);
    return { ok: true };
  });
  ipcMain.handle('desktop:mark-operations-attempted', (_event, operationIds, errorMessage) => {
    if (!Array.isArray(operationIds)) throw new Error('operationIds must be an array');
    store.markOperationsAttempted(operationIds, errorMessage);
    return { ok: true };
  });

  ipcMain.handle('desktop:install-update', () => {
    autoUpdater.quitAndInstall();
  });
  ipcMain.handle('desktop:check-for-updates', async () => {
    if (!app.isPackaged) {
      return { status: 'dev' };
    }
    try {
      const result = await autoUpdater.checkForUpdates();
      return { status: 'checked', version: result?.updateInfo?.version || null };
    } catch (err) {
      return { status: 'error', message: err instanceof Error ? err.message : 'Update check failed' };
    }
  });

  createMainWindow();

  if (app.isPackaged) {
    autoUpdater.on('update-available', (info) => {
      mainWindow?.webContents.send('desktop:update-available', info?.version || 'new');
    });
    autoUpdater.on('update-downloaded', (info) => {
      mainWindow?.webContents.send('desktop:update-downloaded', info?.version || 'new');
    });
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
