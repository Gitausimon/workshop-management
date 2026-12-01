const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('workshopDesktop', {
  getDeviceId: () => ipcRenderer.invoke('desktop:get-device-id'),
  createCustomerOffline: (payload) => ipcRenderer.invoke('desktop:create-customer-offline', payload),
  listLocalCustomers: () => ipcRenderer.invoke('desktop:list-local-customers'),
  listPendingOutbox: () => ipcRenderer.invoke('desktop:list-pending-outbox'),
  markOperationsSynced: (operationIds) => ipcRenderer.invoke('desktop:mark-operations-synced', operationIds),
});

