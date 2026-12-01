import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { LocalWorkshopStore } = require('../../electron/ipc/localStore.cjs');

describe('Desktop SQLite LocalWorkshopStore & Outbox', () => {
  it('writes customer and outbox operation atomically and marks synced', async () => {
    const store = new LocalWorkshopStore(':memory:');
    await store.init();

    const { customer, operationId } = store.createCustomerOffline({
      name: 'Wambui Offline',
      phone: '+254711000999',
      notes: 'Created while laptop offline',
    });

    expect(customer.id).toBeTruthy();
    expect(store.listLocalCustomers()).toHaveLength(1);

    const pending = store.listPendingOutbox();
    expect(pending).toHaveLength(1);
    expect(pending[0].operationId).toBe(operationId);
    expect(pending[0].entityType).toBe('customer');

    store.markOperationsSynced([operationId]);
    expect(store.listPendingOutbox()).toHaveLength(0);
  });
});

