const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('workshopDesktop', {
  getDeviceId: () => ipcRenderer.invoke('desktop:get-device-id'),
  createCustomerOffline: (payload) => ipcRenderer.invoke('desktop:create-customer-offline', payload),
  updateCustomerOffline: (payload) => ipcRenderer.invoke('desktop:update-customer-offline', payload),
  createOrderOffline: (payload) => ipcRenderer.invoke('desktop:create-order-offline', payload),
  updateOrderOffline: (payload) => ipcRenderer.invoke('desktop:update-order-offline', payload),
  createTaskOffline: (payload) => ipcRenderer.invoke('desktop:create-task-offline', payload),
  updateTaskOffline: (payload) => ipcRenderer.invoke('desktop:update-task-offline', payload),
  recordPaymentOffline: (payload) => ipcRenderer.invoke('desktop:record-payment-offline', payload),
  listLocalCustomers: () => ipcRenderer.invoke('desktop:list-local-customers'),
  listLocalOrders: () => ipcRenderer.invoke('desktop:list-local-orders'),
  listLocalTasks: () => ipcRenderer.invoke('desktop:list-local-tasks'),
  listLocalPayments: (orderId) => ipcRenderer.invoke('desktop:list-local-payments', orderId),
  listPendingOutbox: () => ipcRenderer.invoke('desktop:list-pending-outbox'),
  listConflictOutbox: () => ipcRenderer.invoke('desktop:list-conflict-outbox'),
  markOperationsSynced: (operationIds) => ipcRenderer.invoke('desktop:mark-operations-synced', operationIds),
  markOperationsFailed: (items) => ipcRenderer.invoke('desktop:mark-operations-failed', items),
  dismissOutboxOperation: (operationId) => ipcRenderer.invoke('desktop:dismiss-outbox-operation', operationId),
  getLastSyncedAt: () => ipcRenderer.invoke('desktop:get-last-synced-at'),
  applyRemoteChanges: (payload) => ipcRenderer.invoke('desktop:apply-remote-changes', payload),
  retryOutboxOperation: (operationId) => ipcRenderer.invoke('desktop:retry-outbox-operation', operationId),
  markOperationsAttempted: (operationIds, errorMessage) => ipcRenderer.invoke('desktop:mark-operations-attempted', operationIds, errorMessage),
  installUpdate: () => ipcRenderer.invoke('desktop:install-update'),
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-for-updates'),
  onUpdateAvailable: (cb) => {
    ipcRenderer.on('desktop:update-available', (_event, version) => cb(version));
  },
  onUpdateDownloaded: (cb) => {
    ipcRenderer.on('desktop:update-downloaded', (_event, version) => cb(version));
  },
});
